import axios from "axios";
import { queryClient } from "@/config/queryClient";
import { getSong } from "@/services/backend/browsing";
import { backgroundSleep } from "@/services/backgroundTimer";
import { getIsEffectivelyOnline } from "@/services/network";
import { isNotFoundError } from "@/services/notFound";
import {
  notifyQueueFeedSettled,
  registerQueueFeed,
} from "@/services/playback/queueFeed";
import { RECOMMENDER_FEEDS } from "@/services/recommender/feeds";
import type { Portion } from "@/services/recommender/types";
import { currentAuthScope } from "@/stores/auth";
import { withoutHidden, withoutUnrecommended } from "@/stores/hiddenTracks";
import useQueue, { type QueueTrack } from "@/stores/queue";
import { useRecommenderBase } from "@/stores/recommender";
import { childToTrack } from "@/utils/childToTrack";
import { logError } from "@/utils/log";

// A track starting with fewer than this many behind it orders the next portion.
export const TOP_UP_BELOW = 5;

const POLL_MS = 4_000;
// Finding and downloading takes minutes; past the first few there is no point
// asking the service as often.
const SLOW_POLL_AFTER_MS = 5 * 60_000;
const SLOW_POLL_MS = 15_000;
// The next track start picks an unfinished portion up again.
const GIVE_UP_AFTER_MS = 60 * 60_000;
const MAX_FAILED_POLLS = 20;

// The playlist whose portion is being ordered or waited for right now.
let working: { scope: string; playlistId: string } | null = null;
// The playlist whose last order didn't go through: endless playback may carry
// on from it, if the listener has that on.
let failedPlaylistId: string | null = null;
// A track started while a portion was still on its way, so whether to order
// another is decided once this one is settled.
let startedMeanwhile = false;

function playingLinkedPlaylist(): string | null {
  const { source } = useQueue.getState();
  if (source?.type !== "playlist" || !source.id) return null;
  const { isConnected, linkedPlaylists } = useRecommenderBase.getState();
  return isConnected && linkedPlaylists[source.id] ? source.id : null;
}

function isWorkingOn(playlistId: string): boolean {
  return (
    working?.playlistId === playlistId && working.scope === currentAuthScope()
  );
}

function tracksAhead(): number {
  const { queue, currentIndex } = useQueue.getState();
  return currentIndex == null ? 0 : queue.length - 1 - currentIndex;
}

// Queues what is ready and not queued yet. The service only names the song; its
// details and the audio come from the music server.
async function queueReadyItems(
  playlistId: string,
  portion: Portion,
  stillWanted: () => boolean,
): Promise<void> {
  const handled = new Set(
    useRecommenderBase.getState().openPortions[playlistId]?.handled,
  );
  const fresh = portion.items.filter(
    (item) =>
      item.state === "ready" &&
      item.navidrome_id &&
      !handled.has(item.position),
  );
  if (fresh.length === 0) return;

  const positions: number[] = [];
  const songs: QueueTrack[] = [];
  for (const item of fresh) {
    try {
      const { song } = await getSong(item.navidrome_id as string);
      if (song) songs.push({ ...childToTrack(song), autoQueued: true });
      positions.push(item.position);
    } catch (error) {
      if (isNotFoundError(error)) positions.push(item.position);
      else logError("[recommender] track lookup failed:", error);
    }
  }
  if (!stillWanted()) return;

  const queuedIds = new Set(useQueue.getState().queue.map((t) => t.id));
  const tracks: QueueTrack[] = [];
  for (const track of withoutUnrecommended(withoutHidden(songs))) {
    if (queuedIds.has(track.id)) continue;
    queuedIds.add(track.id);
    tracks.push(track);
  }
  useRecommenderBase.getState().markHandled(playlistId, positions);
  if (tracks.length === 0) return;
  useQueue.getState().enqueueEnd(tracks);
  void queryClient.invalidateQueries({ queryKey: ["playlist", playlistId] });
  notifyQueueFeedSettled();
}

type Outcome = "finished" | "gone" | "suspended";

async function followPortion(
  playlistId: string,
  portionId: string,
  stillWanted: () => boolean,
): Promise<Outcome> {
  const feed = useRecommenderBase.getState().linkedPlaylists[playlistId];
  const startedAt = Date.now();
  let failedPolls = 0;
  while (stillWanted()) {
    let portion: Portion | null = null;
    try {
      portion = await RECOMMENDER_FEEDS[feed].fetch(portionId);
      failedPolls = 0;
    } catch (error) {
      const status = axios.isAxiosError(error)
        ? error.response?.status
        : undefined;
      if (status === 404) return "gone";
      failedPolls += 1;
      if (status === 401 || failedPolls >= MAX_FAILED_POLLS) return "suspended";
    }
    if (!stillWanted()) break;
    if (portion) {
      await queueReadyItems(playlistId, portion, stillWanted);
      if (!stillWanted()) break;
      const handled = new Set(
        useRecommenderBase.getState().openPortions[playlistId]?.handled,
      );
      const leftover = portion.items.some(
        (item) => item.state === "ready" && !handled.has(item.position),
      );
      if (portion.done && !leftover) return "finished";
      // Someone paused the downloads on the service: nothing will come until
      // they resume, and ordering again would resume them.
      if (portion.paused && !portion.picking && !leftover) return "suspended";
    }
    const elapsed = Date.now() - startedAt;
    if (elapsed > GIVE_UP_AFTER_MS) return "suspended";
    await backgroundSleep(
      failedPolls > 0 || elapsed > SLOW_POLL_AFTER_MS ? SLOW_POLL_MS : POLL_MS,
    );
  }
  return "suspended";
}

async function orderPortion(playlistId: string): Promise<string | null> {
  const feed = useRecommenderBase.getState().linkedPlaylists[playlistId];
  const scope = currentAuthScope();
  const { serverUrl } = useRecommenderBase.getState();
  try {
    const { id } = await RECOMMENDER_FEEDS[feed].order();
    const store = useRecommenderBase.getState();
    if (
      scope !== currentAuthScope() ||
      store.serverUrl !== serverUrl ||
      !store.linkedPlaylists[playlistId]
    ) {
      return null;
    }
    failedPlaylistId = null;
    store.openPortion(playlistId, id);
    return id;
  } catch (error) {
    failedPlaylistId = playlistId;
    logError("[recommender] order failed:", error);
    return null;
  }
}

// Runs at every track start. Leaves alone any queue that isn't playing from a
// linked playlist.
export async function topUpQueue(): Promise<void> {
  const playlistId = playingLinkedPlaylist();
  if (!playlistId || !getIsEffectivelyOnline()) return;
  if (isWorkingOn(playlistId)) {
    startedMeanwhile = true;
    return;
  }
  const resumed =
    useRecommenderBase.getState().openPortions[playlistId]?.id ?? null;
  if (!resumed && tracksAhead() >= TOP_UP_BELOW) return;

  const job = { scope: currentAuthScope(), playlistId };
  working = job;
  startedMeanwhile = false;
  let settled = false;
  const stillWanted = () =>
    working === job &&
    job.scope === currentAuthScope() &&
    playingLinkedPlaylist() === playlistId;

  try {
    if (resumed) {
      const outcome = await followPortion(playlistId, resumed, stillWanted);
      if (outcome === "suspended" || !stillWanted()) return;
      useRecommenderBase.getState().closePortion(playlistId);
      if (tracksAhead() >= TOP_UP_BELOW) return;
    }
    const portionId = await orderPortion(playlistId);
    if (!portionId || !stillWanted()) return;
    const outcome = await followPortion(playlistId, portionId, stillWanted);
    if (outcome !== "suspended" && stillWanted()) {
      useRecommenderBase.getState().closePortion(playlistId);
      settled = true;
    }
  } finally {
    if (working === job) {
      working = null;
      if (settled && startedMeanwhile) void topUpQueue();
      if (!isWorkingOn(playlistId)) notifyQueueFeedSettled();
    }
  }
}

registerQueueFeed({
  ownsQueue: () => {
    const playlistId = playingLinkedPlaylist();
    return (
      playlistId != null &&
      (playlistId !== failedPlaylistId || isWorkingOn(playlistId))
    );
  },
  isExpectingTracks: () => {
    const playlistId = playingLinkedPlaylist();
    return playlistId != null && isWorkingOn(playlistId);
  },
});
