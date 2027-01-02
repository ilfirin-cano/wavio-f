import axios from "axios";
import { queryClient } from "@/config/queryClient";
import { getPlaybackSnapshot } from "@/hooks/player/playbackSnapshot";
import { getSong } from "@/services/backend/browsing";
import { getPlaylists } from "@/services/backend/playlists";
import { backgroundSleep } from "@/services/backgroundTimer";
import { getIsEffectivelyOnline } from "@/services/network";
import { isNotFoundError } from "@/services/notFound";
import type {
  Child,
  Playlist,
  PlaylistWithSongs,
} from "@/services/openSubsonic/types";
import {
  notifyQueueFeedSettled,
  registerQueueFeed,
} from "@/services/playback/queueFeed";
import { playTracks, togglePlayPause } from "@/services/player";
import { extendWave, fetchWave, orderWave } from "@/services/recommender";
import { byArrival } from "@/services/recommender/arrivalOrder";
import {
  PORTION_SIZE,
  RECOMMENDER_FEEDS,
  TOP_UP_BELOW,
} from "@/services/recommender/feeds";
import {
  addedAtOf,
  MY_WAVE_QUERY_KEY,
  readAddedAt,
} from "@/services/recommender/myWave";
import {
  isRefusal,
  newRequestId,
  placeOrder,
} from "@/services/recommender/ordering";
import { isOwnServiceSource } from "@/services/recommender/ownPlaylist";
import {
  asRequestWave,
  readSavedWave,
  refreshSavedWaves,
} from "@/services/recommender/savedWaves";
import {
  FAILED_POLLS_AT_END,
  noteOrderFailed,
} from "@/services/recommender/topUp";
import type {
  MyWaveState,
  Portion,
  PortionItem,
  WaveAbout,
} from "@/services/recommender/types";
import { sendWaveOrder } from "@/services/recommender/waveOrder";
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
  findKnownWave,
  type RequestWave,
  useRecommenderBase,
  type WaveKind,
  type WaveRestart,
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
  // The listener asked for the wave to be started over: its first new track cuts
  // off what is playing.
  cutIn: boolean;
  // Tracks that are there by then replace whatever is playing.
  replaceUntil: number;
  // Set once the wave is what the queue plays from.
  source: QueueSource;
  // The requested wave it is about, once the service has named it.
  portionId?: string;
};

let job: Job | null = null;
// A track of the requested wave has started since more was last ordered for it.
let trackStarted = false;
// The requested wave the service gave no more tracks for when asked, or didn't
// answer about with no track left.
let refusedPortionId: string | null = null;
// The order for more that nothing was heard back about.
let unconfirmedMore: { portionId: string; request: string } | null = null;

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

function beginJob(kind: WaveKind, cutIn = false): Job {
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
    cutIn,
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
  if (Date.now() < active.replaceUntil || (active.cutIn && playing)) {
    return startNow(tracks, source);
  }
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
      if (
        active.source &&
        failedPolls >= FAILED_POLLS_AT_END &&
        tracksAhead() === 0
      ) {
        refusedPortionId = portionId;
        return "exhausted";
      }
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
      if (
        !ordered &&
        (portion.done || (portion.paused && !portion.picking && !indexing))
      ) {
        return "exhausted";
      }
    }
    if (Date.now() - startedAt > GIVE_UP_AFTER_MS) return "exhausted";
    await pollPause(startedAt, failedPolls > 0);
  }
  return "stopped";
}

const waveSource = (playlist: Playlist): QueueSource => ({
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
    const request = newRequestId();
    const { id } = await placeOrder(
      () => RECOMMENDER_FEEDS.wave.order({ ahead: 0, request }),
      () => isWanted(active),
    );
    void queryClient.invalidateQueries({ queryKey: MY_WAVE_QUERY_KEY });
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
      const [playlist, addedAt] = await Promise.all([
        readWavePlaylist(),
        readAddedAt(),
      ]);
      if (!playlist || !isWanted(active)) return "continue";
      const tracks = toTracks(splitWave(orderedWaveSongs(playlist), addedAt));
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

const findPlaylist = async (id: string): Promise<Playlist | undefined> =>
  (await getPlaylists({}))?.playlists?.playlist?.find(
    (playlist) => playlist.id === id,
  );

// Sees a restart of the listener's own wave through. One the service couldn't be
// reached for stays noted, for `continueRestart`.
async function carryOutRestart(active: Job, restart: WaveRestart) {
  const { playlistId, request } = restart;
  const isCurrent = () =>
    active.scope === currentAuthScope() &&
    useRecommenderBase.getState().restart?.request === request;
  const finish = (portionId: string, handled: Set<number>) => {
    if (!isCurrent()) return;
    const { setRestart, openPortion, markHandled } =
      useRecommenderBase.getState();
    setRestart(null);
    openPortion(playlistId, portionId);
    markHandled(playlistId, [...handled]);
  };
  try {
    let { portionId } = restart;
    if (!portionId) {
      const { id } = await placeOrder(
        () => RECOMMENDER_FEEDS.wave.order({ fresh: true, ahead: 0, request }),
        () => isWanted(active),
      );
      portionId = id;
      if (isCurrent()) {
        useRecommenderBase.getState().setRestart({ ...restart, portionId });
      }
      void queryClient.invalidateQueries({ queryKey: MY_WAVE_QUERY_KEY });
    }
    const handled = new Set<number>();
    // The playlist on the music server may still list the previous tracks, so
    // the portion is what tells the new ones.
    const outcome = await watchPortion(active, portionId, async (portion) => {
      const seen = new Set(handled);
      const songs = await songsOf(portion.items, seen);
      const fresh = listenable(songs);
      if (fresh.length === 0) return "continue";
      const playlist = await findPlaylist(playlistId);
      if (!playlist || !isWanted(active)) return "continue";
      for (const position of seen) handled.add(position);
      finish(portionId, handled);
      bringIn(active, { heard: [], fresh }, waveSource(playlist));
      return "done";
    });
    if (outcome === "exhausted") {
      finish(portionId, handled);
      if (isWanted(active)) raise("WAVE_NOTHING_FOUND");
    }
  } catch (error) {
    logError("[recommender] starting the wave over failed:", error);
    if (isRefusal(error)) {
      if (isCurrent()) useRecommenderBase.getState().setRestart(null);
      if (isWanted(active)) raise("WAVE_FAILED");
    } else if (active.cutIn && isWanted(active)) {
      raise("WAVE_RESTART_LATER");
    }
    if (tracksAhead() === 0) noteOrderFailed(playlistId);
  } finally {
    endJob(active);
    void queryClient.invalidateQueries({ queryKey: ["playlists"] });
    void queryClient.invalidateQueries({ queryKey: ["playlist", playlistId] });
  }
}

// Empties the listener's own wave and fills it with new tracks. What is playing
// goes on until the first of them is there.
export function restartMyWave(playlistId: string) {
  if (!readySetup()) return;
  const { restart, setRestart } = useRecommenderBase.getState();
  if (restart?.playlistId === playlistId && job?.kind === "wave") {
    if (isWanted(job)) return;
  }
  const next: WaveRestart = {
    playlistId,
    request: newRequestId(),
    portionId: "",
    at: Date.now(),
    // One the service may have got already is not started a second time.
    ...(restart?.playlistId === playlistId && !restart.portionId
      ? { request: restart.request }
      : {}),
  };
  setRestart(next);
  void carryOutRestart(beginJob("wave", true), next);
  raise("WAVE_PREPARING");
}

// Picks up a restart of the playing wave that was cut short, or asks for it
// again near the end. Run at every track start; true while the restart is what
// the queue is waiting for, so no other order is made.
export function continueRestart(): boolean {
  const { restart, isConnected } = useRecommenderBase.getState();
  const source = playingSource();
  if (
    !restart ||
    !isConnected ||
    source?.type !== "playlist" ||
    source.id !== restart.playlistId
  ) {
    return false;
  }
  if (!getIsEffectivelyOnline() || (job && isWanted(job))) return true;
  if (restart.portionId || tracksAhead() < TOP_UP_BELOW) {
    void carryOutRestart(beginJob("wave"), restart);
  }
  return true;
}

export const isMyWaveSource = (source: QueueSource, playlistId?: string) =>
  source?.type === "playlist" &&
  !!source.id &&
  (source.id === playlistId || isOwnServiceSource(source, WAVE_NAME));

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
  let addedAt = addedAtOf(
    queryClient.getQueryData<MyWaveState>(MY_WAVE_QUERY_KEY),
  );
  try {
    if (getIsEffectivelyOnline()) {
      [playlist, addedAt] = await Promise.all([
        readWavePlaylist(),
        readAddedAt(),
      ]);
    } else {
      playlist = await cachedWavePlaylist();
    }
  } catch (error) {
    logError("[recommender] reading the wave playlist failed:", error);
    playlist = await cachedWavePlaylist();
  }
  if (playlist) {
    const tracks = toTracks(splitWave(orderedWaveSongs(playlist), addedAt));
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
  if (job?.kind !== "wave") {
    const { restart } = useRecommenderBase.getState();
    const active = beginJob("wave");
    if (restart) void carryOutRestart(active, restart);
    else void prepareMyWave(active);
  }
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

// Puts a requested wave on its screen. The one that plays is kept too, so it
// goes on growing meanwhile.
export function showRequestWave(wave: RequestWave) {
  const { requestWave, setRequestWave, setPlayedWave } =
    useRecommenderBase.getState();
  if (
    requestWave?.portionId &&
    requestWave.portionId !== wave.portionId &&
    isRequestWaveSource(useQueue.getState().source, requestWave)
  ) {
    setPlayedWave(requestWave);
  }
  setRequestWave(wave);
}

async function songsOf(
  items: PortionItem[],
  handled: Set<number>,
): Promise<Child[]> {
  const songs: Child[] = [];
  for (const item of byArrival(items)) {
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

const addedAtOfItems = (items: PortionItem[]) =>
  new Map(
    items.flatMap(({ navidrome_id: id, added }): [string, number][] =>
      id && added ? [[id, added * 1000]] : [],
    ),
  );

function sendRequestOrder({ id, items }: Portion) {
  // A service before 0.0.35 doesn't take the order.
  if (!items.some(({ place }) => place != null)) return;
  sendWaveOrder(
    id,
    byArrival(items).flatMap(({ state, navidrome_id: id }) =>
      state === "ready" && id ? [id] : [],
    ),
  );
}

// Plays the tracks of a requested wave as they arrive. Its portion is what is
// read: the wave's playlist may pass to another wave.
async function followRequest(
  active: Job,
  wave: RequestWave,
  handled = new Set<number>(),
) {
  const rememberQueued = () => {
    if (findKnownWave(wave.portionId)) {
      useRecommenderBase
        .getState()
        .setRequestQueued(wave.portionId, [...handled]);
    }
  };
  const source = requestSource(wave);
  active.portionId = wave.portionId;
  let askAgainAt = 0;
  // The service keeps no stock for a requested wave: more of it is found only
  // when the queue is about to run out.
  const orderMore = async (p: Portion): Promise<"continue" | "ordered"> => {
    if (!trackStarted || p.picking || Date.now() < askAgainAt) {
      return "continue";
    }
    if (!active.source || tracksAhead() >= TOP_UP_BELOW) return "continue";
    // Removed, or going to be replaced instead.
    const known = findKnownWave(wave.portionId);
    if (!known || known.owedRequest) return "continue";
    if (unconfirmedMore?.portionId !== wave.portionId) {
      unconfirmedMore = { portionId: wave.portionId, request: newRequestId() };
    }
    const { request } = unconfirmedMore;
    try {
      const { started } = await placeOrder(
        () =>
          extendWave(wave.portionId, {
            about: wave.about,
            ahead: tracksAhead(),
            request,
          }),
        () => isWanted(active),
      );
      askAgainAt = Date.now() + ASK_AGAIN_MS;
      unconfirmedMore = null;
      refusedPortionId = null;
      if (!started) return "continue";
      trackStarted = false;
      // Its screen has stopped reading a portion that was complete.
      void queryClient.invalidateQueries({
        queryKey: ["recommender", "portion", wave.portionId],
      });
      return "ordered";
    } catch (error) {
      askAgainAt = Date.now() + ASK_AGAIN_MS;
      if (isRefusal(error)) unconfirmedMore = null;
      // The wave lost its place to a newer one: asked for again, it gets another.
      if (isGone(error) && wave.about) {
        beginReplacing(known, false);
        return "continue";
      }
      if (isRefusal(error) || tracksAhead() === 0) {
        refusedPortionId = wave.portionId;
      }
      logError("[recommender] ordering more of the wave failed:", error);
      return "continue";
    }
  };
  try {
    const outcome = await watchPortion(active, wave.portionId, async (p) => {
      const movedOn = () =>
        !!active.source &&
        !sameSource(useQueue.getState().source, active.source);
      if (movedOn()) return "done";
      const songs = await songsOf(p.items, handled);
      if (!isWanted(active)) return "continue";
      if (active.source) sendRequestOrder(p);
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
        rememberQueued();
        notifyQueueFeedSettled();
        return orderMore(p);
      }
      const tracks = toTracks(splitWave(songs, addedAtOfItems(p.items)));
      if (tracks.fresh.length === 0) {
        if (!p.done) return "continue";
        tracks.fresh = tracks.heard;
        tracks.heard = [];
      }
      if (tracks.fresh.length === 0) return "continue";
      if (!bringIn(active, tracks, source)) return "done";
      active.source = source;
      rememberQueued();
      useRecommenderBase.getState().setPreparing(null);
      notifyQueueFeedSettled();
      return orderMore(p);
    });
    if (outcome === "exhausted" && !active.source && isWanted(active)) {
      raise("WAVE_NOTHING_FOUND");
    }
  } finally {
    endJob(active);
  }
}

const orderRequest = (active: Job, about: WaveAbout, request: string) =>
  placeOrder(
    () =>
      orderWave({
        limit: PORTION_SIZE,
        source: "all",
        about,
        ahead: 0,
        request,
      }),
    () => isWanted(active),
  );

async function replaceRequest(active: Job, wave: RequestWave) {
  const { about, portionId, kind, label } = wave;
  if (!about) return endJob(active);
  const store = useRecommenderBase.getState();
  const request = wave.owedRequest ?? newRequestId();
  store.updateWave(portionId, { ...wave, owedRequest: request });
  const isCurrent = () =>
    active.scope === currentAuthScope() &&
    findKnownWave(portionId)?.owedRequest === request;
  try {
    const { id } = await orderRequest(active, about, request);
    const next: RequestWave = { portionId: id, kind, label, about };
    if (isCurrent()) store.updateWave(portionId, next);
    refreshSavedWaves();
    if (isWanted(active)) void followRequest(active, next);
  } catch (error) {
    logError("[recommender] starting the wave over failed:", error);
    if (isRefusal(error)) {
      if (isCurrent()) {
        store.updateWave(portionId, { portionId, kind, label, about });
      }
      if (isWanted(active)) raise("WAVE_FAILED");
    } else if (active.cutIn && isWanted(active)) {
      raise("WAVE_RESTART_LATER");
    }
    if (tracksAhead() === 0) refusedPortionId = portionId;
    endJob(active);
  }
}

const isGone = (error: unknown) =>
  axios.isAxiosError(error) && error.response?.status === 409;

// The job that is starting a requested wave over, if any.
let replacing: Job | null = null;

function beginReplacing(wave: RequestWave, cutIn: boolean) {
  if (replacing && isWanted(replacing)) return;
  const active = beginJob("request", cutIn);
  replacing = active;
  void replaceRequest(active, wave).finally(() => {
    if (replacing === active) replacing = null;
  });
}

// Empties the requested wave and fills it with new tracks. What is playing goes
// on until the first of them is there.
export function restartRequestWave(wave: RequestWave) {
  if (!readySetup() || !wave.about) return;
  beginReplacing(wave, true);
  raise("WAVE_PREPARING");
}

// Goes on with a wave around a track, an artist or the favorites, or orders it
// when the service has none about that. What is playing goes on; the wave
// follows it once its first tracks are there.
export async function startRequestWave(
  about: WaveAbout,
  label: string,
): Promise<boolean> {
  if (!readySetup()) return false;
  const active = beginJob("request");
  // Shown right away, so there is a screen to watch it fill up on.
  const { setRequestWave, rememberWave } = useRecommenderBase.getState();
  const wave: RequestWave = { portionId: "", kind: about.kind, label, about };
  showRequestWave(wave);
  if (about.kind === "track" || about.kind === "artist") {
    rememberWave({ label, about });
  }
  try {
    const saved = await readSavedWave(about);
    if (!isWanted(active)) return false;
    if (saved) {
      const kept = asRequestWave(saved, label);
      setRequestWave(kept);
      void followRequest(active, kept);
      return true;
    }
    const { id } = await orderRequest(active, about, newRequestId());
    refreshSavedWaves();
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

// Goes back to a requested wave.
export function playRequestWave(wave: RequestWave) {
  if (toggled(isRequestWaveSource(playingSource(), wave))) return;
  if (!readySetup() || !wave.portionId) return;
  if (
    job?.kind === "request" &&
    !job.source &&
    job.portionId === wave.portionId
  )
    return;
  showRequestWave(wave);
  const active = beginJob("request");
  active.replaceUntil = Date.now() + REPLACE_WITHIN_MS;
  void followRequest(active, wave);
}

// Keeps a wave growing whose track was started from its screen.
export function keepRequestWaveGoing(wave: RequestWave) {
  if (!wave.portionId || job?.portionId === wave.portionId) return;
  void followRequest(beginJob("request"), wave);
}

function playingRequestWave(): RequestWave | null {
  const source = playingSource();
  return source?.type === "wave" ? findKnownWave(source.id) : null;
}

// Keeps a requested wave that is being listened to from running out. Run at
// every track start, also of a queue that was restored at launch.
export function followPlayingRequestWave() {
  const { requestQueued, isConnected } = useRecommenderBase.getState();
  const wave = playingRequestWave();
  if (!wave || !isConnected || !getIsEffectivelyOnline()) return;
  trackStarted = true;
  if (wave.owedRequest && tracksAhead() < TOP_UP_BELOW) {
    beginReplacing(wave, false);
    return;
  }
  const source = playingSource();
  if (job && isWanted(job)) return;
  job = {
    kind: "request",
    scope: currentAuthScope(),
    orderedAt: Date.now(),
    from: source,
    startWhenReady: false,
    cutIn: false,
    replaceUntil: 0,
    source,
  };
  void followRequest(
    job,
    wave,
    new Set(
      requestQueued?.portionId === wave.portionId
        ? requestQueued.positions
        : [],
    ),
  );
}

// More of the wave is ordered as it runs out, so similar tracks stay out of it,
// unless the service has refused to.
function playsRequestedWave(): boolean {
  const wave = playingRequestWave();
  return (
    useRecommenderBase.getState().isConnected &&
    !!wave &&
    wave.portionId !== refusedPortionId
  );
}

registerQueueFeed({
  ownsQueue: () => feedsCurrentQueue() || playsRequestedWave(),
  isExpectingTracks: () => feedsCurrentQueue(),
});

function feedsCurrentQueue(): boolean {
  if (!job || !isWanted(job)) return false;
  return sameSource(useQueue.getState().source, job.source ?? job.from);
}
