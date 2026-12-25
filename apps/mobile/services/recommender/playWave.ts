import axios from "axios";
import { queryClient } from "@/config/queryClient";
import { getPlaybackSnapshot } from "@/hooks/player/playbackSnapshot";
import { getSong } from "@/services/backend/browsing";
import { backgroundSleep } from "@/services/backgroundTimer";
import { getIsEffectivelyOnline } from "@/services/network";
import { isNotFoundError } from "@/services/notFound";
import type { Child, PlaylistWithSongs } from "@/services/openSubsonic/types";
import {
  notifyQueueFeedSettled,
  registerQueueFeed,
} from "@/services/playback/queueFeed";
import { playTracks, togglePlayPause } from "@/services/player";
import { extendWave, fetchWave, orderWave } from "@/services/recommender";
import {
  PORTION_SIZE,
  RECOMMENDER_FEEDS,
  TOP_UP_BELOW,
} from "@/services/recommender/feeds";
import type {
  Portion,
  PortionItem,
  WaveAbout,
} from "@/services/recommender/types";
import {
  findWavePlaylist,
  orderedWaveSongs,
  readWavePlaylist,
  splitWave,
  WAVE_NAME,
  type WaveSplit,
} from "@/services/recommender/wavePlaylist";
import { currentAuthScope } from "@/stores/auth";
import { withoutHidden, withoutUnrecommended } from "@/stores/hiddenTracks";
import usePlaybackNotice from "@/stores/playbackNotice";
import useQueue, {
  manualLaneEnd,
  type QueueSource,
  type QueueTrack,
} from "@/stores/queue";
import {
  type RequestProgress,
  type RequestWave,
  useRecommenderBase,
  type WaveKind,
} from "@/stores/recommender";
import { childToTrack } from "@/utils/childToTrack";
import { logError } from "@/utils/log";

const POLL_MS = 4_000;
const SLOW_POLL_AFTER_MS = 5 * 60_000;
const SLOW_POLL_MS = 15_000;
const GIVE_UP_AFTER_MS = 60 * 60_000;
const MAX_FAILED_POLLS = 20;
// Music that starts by itself long after the tap would only startle.
const ASK_AGAIN_MS = 60_000;
const START_WITHIN_MS = 10 * 60_000;
// Long enough to read the tracks of a wave that is downloaded already.
const REPLACE_WITHIN_MS = 15_000;

// A wave on its way: ordered, but with nothing to play yet, or (a requested one)
// playing while the rest of it is still being downloaded.
type Job = {
  kind: WaveKind;
  scope: string;
  orderedAt: number;
  // The queue the wave was asked for from. Another one chosen meanwhile wins.
  from: QueueSource;
  // Nothing was playing, so the wave starts on its own.
  startWhenReady: boolean;
  // Tracks that are there by then replace whatever is playing.
  replaceUntil: number;
  // Set once the wave is what the queue plays from.
  source: QueueSource;
};

let job: Job | null = null;
// A track of the requested wave has started since more was last ordered for it.
let trackStarted = false;

const raise = usePlaybackNotice.getState().raise;

const playingSource = () => {
  const { source, currentIndex } = useQueue.getState();
  return currentIndex == null ? null : source;
};

const sameSource = (a: QueueSource, b: QueueSource) =>
  a === b || (a?.type === b?.type && a?.id === b?.id && a?.name === b?.name);

const isWanted = (candidate: Job) =>
  job === candidate && candidate.scope === currentAuthScope();

const listenable = (songs: Child[]): QueueTrack[] =>
  withoutUnrecommended(withoutHidden(songs)).map(childToTrack);

function beginJob(kind: WaveKind): Job {
  const { source, getCurrent } = useQueue.getState();
  const current = getCurrent();
  job = {
    kind,
    scope: currentAuthScope(),
    orderedAt: Date.now(),
    from: source,
    // A live radio never gets to its end.
    startWhenReady:
      !current || !!current.isRadio || !getPlaybackSnapshot().playing,
    replaceUntil: 0,
    source: null,
  };
  useRecommenderBase.getState().setPreparing(kind);
  return job;
}

function endJob(ended: Job) {
  if (job !== ended) return;
  job = null;
  useRecommenderBase.getState().setPreparing(null);
  notifyQueueFeedSettled();
}

type Tracks = { heard: QueueTrack[]; fresh: QueueTrack[] };

const startNow = ({ heard, fresh }: Tracks, source: QueueSource) =>
  playTracks([...heard, ...fresh], heard.length, { source, shuffle: false });

// Starts the wave, or puts it right behind the track that is playing and what
// was queued by hand. False when the listener has moved on in the meantime.
function bringIn(active: Job, tracks: Tracks, source: QueueSource): boolean {
  const state = useQueue.getState();
  if (!sameSource(state.source, active.from)) return false;
  const current = state.getCurrent();
  const playing = getPlaybackSnapshot().playing;
  if (!current || current.isRadio || (active.startWhenReady && !playing)) {
    if (Date.now() - active.orderedAt > START_WITHIN_MS) return false;
    return startNow(tracks, source);
  }
  if (Date.now() < active.replaceUntil) return startNow(tracks, source);
  const { queue, currentIndex } = state;
  const laneEnd = manualLaneEnd(queue, currentIndex);
  // The tracks heard before go behind the listener, as they do when the wave
  // is started from its playlist. Left out, they would count as new ones and
  // be queued again by the next refresh.
  const keptIds = new Set(queue.slice(0, laneEnd).map(({ id }) => id));
  const heard = tracks.heard.filter(({ id }) => !keptIds.has(id));
  const fresh = tracks.fresh.filter(({ id }) => !keptIds.has(id));
  if (fresh.length === 0) return false;
  state.setQueue(
    [...heard, ...queue.slice(0, laneEnd), ...fresh],
    heard.length + (currentIndex ?? 0),
    source,
  );
  return true;
}

function tracksAhead(): number {
  const { queue, currentIndex } = useQueue.getState();
  return currentIndex == null ? 0 : queue.length - 1 - currentIndex;
}

// A complete wave that still grows is waited for only while it is about to run
// out. Otherwise the next track start looks at it again.
const needsMore = (active: Job) =>
  active.source
    ? tracksAhead() < TOP_UP_BELOW
    : Date.now() - active.orderedAt < START_WITHIN_MS;

const pollPause = (startedAt: number, slow: boolean) =>
  backgroundSleep(
    slow || Date.now() - startedAt > SLOW_POLL_AFTER_MS
      ? SLOW_POLL_MS
      : POLL_MS,
  );

// Reads the portion until `handle` says the work is done, the service has
// nothing more to give, or the wave is no longer wanted.
async function watchPortion(
  active: Job,
  portionId: string,
  // "ordered": more is on its way, though the portion just read looks complete.
  handle: (portion: Portion) => Promise<"continue" | "ordered" | "done">,
): Promise<"done" | "exhausted" | "stopped"> {
  const startedAt = Date.now();
  let failedPolls = 0;
  while (isWanted(active)) {
    let ordered = false;
    let waitsForGrowth = false;
    let portion: Portion | null = null;
    try {
      portion = await fetchWave(portionId);
      failedPolls = 0;
    } catch (error) {
      const status = axios.isAxiosError(error)
        ? error.response?.status
        : undefined;
      if (status === 404) return "exhausted";
      failedPolls += 1;
      if (status === 401 || failedPolls >= MAX_FAILED_POLLS) return "exhausted";
    }
    if (!isWanted(active)) break;
    if (portion) {
      try {
        const result = await handle(portion);
        if (result === "done") return "done";
        ordered = result === "ordered";
      } catch (error) {
        logError("[recommender] reading the wave failed:", error);
      }
      if (!isWanted(active)) break;
      const indexing = portion.items.some(({ state }) => state === "indexing");
      waitsForGrowth = portion.done && !!portion.growing && needsMore(active);
      if (
        !ordered &&
        ((portion.done && !waitsForGrowth) ||
          (portion.paused && !portion.picking && !indexing))
      ) {
        return "exhausted";
      }
    }
    if (Date.now() - startedAt > GIVE_UP_AFTER_MS) return "exhausted";
    await pollPause(startedAt, failedPolls > 0 || waitsForGrowth);
  }
  return "stopped";
}

const waveSource = (playlist: PlaylistWithSongs): QueueSource => ({
  type: "playlist",
  id: playlist.id,
  name: playlist.name,
  coverArt: playlist.coverArt,
});

const toTracks = ({ heard, fresh }: WaveSplit): Tracks => ({
  heard: listenable(heard),
  fresh: listenable(fresh),
});

async function prepareMyWave(active: Job) {
  try {
    const { id } = await RECOMMENDER_FEEDS.wave.order();
    let readAt = 0;
    let filesSeen = -1;
    const outcome = await watchPortion(active, id, async (portion) => {
      const files = portion.items.filter(
        ({ state }) =>
          state === "indexing" || state === "ready" || state === "failed",
      ).length;
      if (files === 0) return "continue";
      if (
        files === filesSeen &&
        !portion.done &&
        Date.now() - readAt < SLOW_POLL_MS
      ) {
        return "continue";
      }
      filesSeen = files;
      readAt = Date.now();
      const playlist = await readWavePlaylist();
      if (!playlist || !isWanted(active)) return "continue";
      const tracks = toTracks(splitWave(orderedWaveSongs(playlist)));
      if (tracks.fresh.length === 0) return "continue";
      const { linkedPlaylists, openPortion } = useRecommenderBase.getState();
      if (linkedPlaylists[playlist.id]) openPortion(playlist.id, id);
      bringIn(active, tracks, waveSource(playlist));
      return "done";
    });
    if (outcome === "exhausted" && isWanted(active)) {
      raise("WAVE_NOTHING_FOUND");
    }
  } catch (error) {
    logError("[recommender] wave order failed:", error);
    if (isWanted(active)) raise("WAVE_FAILED");
  } finally {
    endJob(active);
    void queryClient.invalidateQueries({ queryKey: ["playlists"] });
  }
}

export const isMyWaveSource = (source: QueueSource, playlistId?: string) =>
  source?.type === "playlist" &&
  !!source.id &&
  (source.id === playlistId || source.name === WAVE_NAME);

// Pauses or resumes the wave when it is what the player holds. One paused on
// its last track is left to be started over with what has arrived since.
function toggled(isCurrent: boolean): boolean {
  if (!isCurrent) return false;
  if (!getPlaybackSnapshot().playing && tracksAhead() === 0) return false;
  togglePlayPause();
  return true;
}

function readySetup(): boolean {
  const { isConnected } = useRecommenderBase.getState();
  if (isConnected) return true;
  raise("WAVE_NOT_CONNECTED");
  return false;
}

async function cachedWavePlaylist(): Promise<PlaylistWithSongs | null> {
  const { linkedPlaylists } = useRecommenderBase.getState();
  const cached = Object.keys(linkedPlaylists).flatMap((id) => {
    const data = queryClient.getQueryData<{ playlist?: PlaylistWithSongs }>([
      "playlist",
      id,
    ]);
    return data?.playlist ? [data.playlist] : [];
  });
  const wave = findWavePlaylist(cached, linkedPlaylists);
  return cached.find(({ id }) => id === wave?.id) ?? null;
}

let opening: Promise<boolean> | null = null;

async function openMyWave(): Promise<boolean> {
  let playlist: PlaylistWithSongs | null;
  try {
    playlist = getIsEffectivelyOnline()
      ? await readWavePlaylist()
      : await cachedWavePlaylist();
  } catch (error) {
    logError("[recommender] reading the wave playlist failed:", error);
    playlist = await cachedWavePlaylist();
  }
  if (playlist) {
    const tracks = toTracks(splitWave(orderedWaveSongs(playlist)));
    if (tracks.fresh.length > 0) {
      // A wave that was being waited for has just been overtaken.
      if (job) endJob(job);
      if (startNow(tracks, waveSource(playlist))) return true;
      raise("WAVE_FAILED");
      return false;
    }
  }
  if (!getIsEffectivelyOnline()) {
    raise("WAVE_FAILED");
    return false;
  }
  if (job?.kind !== "wave") void prepareMyWave(beginJob("wave"));
  raise("WAVE_PREPARING");
  return true;
}

// One press for the wave, wherever it is pressed: plays on from the first track
// not heard yet, pauses and resumes it, or orders new tracks when none is left.
export async function playMyWave({
  toggle = true,
}: {
  toggle?: boolean;
} = {}): Promise<boolean> {
  if (toggle && toggled(isMyWaveSource(playingSource()))) return true;
  if (!readySetup()) return false;
  opening ??= openMyWave().finally(() => {
    opening = null;
  });
  return opening;
}

// A launcher shortcut can arrive before the stores have their saved state back.
export function playMyWaveWhenReady() {
  useQueue.persist.onFinishHydration(() => {
    const start = () => void playMyWave({ toggle: false });
    if (useRecommenderBase.persist.hasHydrated()) {
      start();
      return;
    }
    const stop = useRecommenderBase.persist.onFinishHydration(() => {
      stop();
      start();
    });
  });
}

export const requestSource = (wave: RequestWave): QueueSource => ({
  type: "wave",
  id: wave.portionId,
  name: wave.label,
});

export const isRequestWaveSource = (source: QueueSource, wave: RequestWave) =>
  source?.type === "wave" && source.id === wave.portionId;

async function songsOf(
  items: PortionItem[],
  handled: Set<number>,
): Promise<Child[]> {
  const songs: Child[] = [];
  for (const item of items) {
    if (item.state !== "ready" || !item.navidrome_id) continue;
    if (handled.has(item.position)) continue;
    try {
      const { song } = await getSong(item.navidrome_id);
      if (song) songs.push(song);
      handled.add(item.position);
    } catch (error) {
      if (isNotFoundError(error)) handled.add(item.position);
      else logError("[recommender] track lookup failed:", error);
    }
  }
  return songs;
}

// Plays the tracks of a requested wave as they arrive. The service makes a new
// playlist of the same name for each request, so the portion is what is read.
async function followRequest(
  active: Job,
  wave: RequestWave,
  handled = new Set<number>(),
) {
  let lastPortion: Portion | null = null;
  const remember = (progress: Partial<RequestProgress>) => {
    const { requestWave, setRequestProgress } = useRecommenderBase.getState();
    if (requestWave?.portionId === wave.portionId) setRequestProgress(progress);
  };
  const source = requestSource(wave);
  let askAgainAt = 0;
  // The service tops the wave up by what has been listened to. A track started
  // near its end leaves unheard ones behind, which it takes for a stock.
  const orderMore = async (p: Portion): Promise<"continue" | "ordered"> => {
    if (!trackStarted || p.picking || Date.now() < askAgainAt) {
      return "continue";
    }
    if (!active.source || tracksAhead() >= TOP_UP_BELOW) return "continue";
    askAgainAt = Date.now() + ASK_AGAIN_MS;
    try {
      const { started } = await extendWave(wave.portionId, wave.about);
      if (!started) return "continue";
      trackStarted = false;
      return "ordered";
    } catch (error) {
      logError("[recommender] ordering more of the wave failed:", error);
      return "continue";
    }
  };
  try {
    const outcome = await watchPortion(active, wave.portionId, async (p) => {
      lastPortion = p;
      remember({ growing: !!p.growing });
      const movedOn = () =>
        !!active.source &&
        !sameSource(useQueue.getState().source, active.source);
      if (movedOn()) return "done";
      const songs = await songsOf(p.items, handled);
      if (!isWanted(active)) return "continue";
      // One of its tracks was started from the wave's own screen.
      if (!active.source && sameSource(playingSource(), source)) {
        active.source = source;
        useRecommenderBase.getState().setPreparing(null);
      }
      if (songs.length === 0) return orderMore(p);
      if (active.source) {
        if (movedOn()) return "done";
        const queued = new Set(useQueue.getState().queue.map(({ id }) => id));
        const added = listenable(songs).filter(({ id }) => !queued.has(id));
        if (added.length > 0) useQueue.getState().enqueueEnd(added);
        remember({ queued: [...handled] });
        notifyQueueFeedSettled();
        return orderMore(p);
      }
      const tracks = toTracks(splitWave(songs));
      if (tracks.fresh.length === 0) {
        if (!p.done) return "continue";
        tracks.fresh = tracks.heard;
        tracks.heard = [];
      }
      if (tracks.fresh.length === 0) return "continue";
      if (!bringIn(active, tracks, source)) return "done";
      active.source = source;
      remember({ queued: [...handled] });
      useRecommenderBase.getState().setPreparing(null);
      notifyQueueFeedSettled();
      return orderMore(p);
    });
    if (outcome === "exhausted" && isWanted(active)) {
      if (!active.source) raise("WAVE_NOTHING_FOUND");
      // The service stopped answering, so nothing is to be expected from it.
      if (!(lastPortion as Portion | null)?.done) remember({ growing: false });
    }
  } finally {
    endJob(active);
  }
}

// Orders a wave around a track, an artist or the favorites. What is playing
// goes on; the wave follows it once its first tracks are downloaded.
export async function startRequestWave(
  about: WaveAbout,
  label: string,
): Promise<boolean> {
  if (!readySetup()) return false;
  const active = beginJob("request");
  // Shown right away, so there is a screen to watch it fill up on.
  const { setRequestWave } = useRecommenderBase.getState();
  const wave: RequestWave = { portionId: "", kind: about.kind, label, about };
  setRequestWave(wave);
  try {
    const { id } = await orderWave({
      limit: PORTION_SIZE,
      level: "known",
      source: "all",
      about,
    });
    if (!isWanted(active)) return false;
    const ordered = { ...wave, portionId: id };
    setRequestWave(ordered);
    void followRequest(active, ordered);
    return true;
  } catch (error) {
    logError("[recommender] requested wave failed:", error);
    if (isWanted(active)) raise("WAVE_FAILED");
    endJob(active);
    return false;
  }
}

// Goes back to the last requested wave.
export function playRequestWave(wave: RequestWave) {
  if (toggled(isRequestWaveSource(playingSource(), wave))) return;
  if (!readySetup() || !wave.portionId) return;
  if (job?.kind === "request" && !job.source) return;
  const active = beginJob("request");
  active.replaceUntil = Date.now() + REPLACE_WITHIN_MS;
  void followRequest(active, wave);
}

// Keeps a wave growing whose track was started from its screen.
export function keepRequestWaveGoing(wave: RequestWave) {
  if (!wave.portionId || job?.kind === "request") return;
  void followRequest(beginJob("request"), wave);
}

// The service goes on adding to a requested wave while it is listened to. Run at
// every track start, also of a queue that was restored at launch.
export function followPlayingRequestWave() {
  const { requestWave, requestProgress, isConnected } =
    useRecommenderBase.getState();
  if (!requestWave?.portionId || !isConnected || !getIsEffectivelyOnline()) {
    return;
  }
  const source = playingSource();
  if (!isRequestWaveSource(source, requestWave)) return;
  trackStarted = true;
  if (job && isWanted(job)) return;
  job = {
    kind: "request",
    scope: currentAuthScope(),
    orderedAt: Date.now(),
    from: source,
    startWhenReady: false,
    replaceUntil: 0,
    source,
  };
  void followRequest(job, requestWave, new Set(requestProgress.queued));
}

function playsGrowingWave(): boolean {
  const { requestWave, requestProgress, isConnected } =
    useRecommenderBase.getState();
  return (
    isConnected &&
    !!requestWave &&
    requestProgress.growing &&
    isRequestWaveSource(playingSource(), requestWave)
  );
}

registerQueueFeed({
  ownsQueue: () => feedsCurrentQueue() || playsGrowingWave(),
  isExpectingTracks: () => feedsCurrentQueue(),
});

function feedsCurrentQueue(): boolean {
  if (!job || !isWanted(job)) return false;
  return sameSource(useQueue.getState().source, job.source ?? job.from);
}
