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
import { refreshPlaylistQueue } from "@/services/queueAutoUpdate/smartPlaylist";
import { RECOMMENDER_FEEDS } from "@/services/recommender/feeds";
import type { Portion, PortionItemState } from "@/services/recommender/types";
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
// A few tracks can stay in search for hours. They still reach the playlist once
// found, so after this long they no longer hold the next order back.
const STALE_PORTION_MS = 10 * 60_000;

const PENDING: ReadonlySet<PortionItemState> = new Set([
  "waiting",
  "searching",
  "downloading",
  "indexing",
]);

// The playlist whose portion is being ordered or waited for right now.
let working: { scope: string; playlistId: string } | null = null;
// The playlist whose last order didn't go through: endless playback may carry
// on from it, if the listener has that on.
let failedPlaylistId: string | null = null;
// A track has started since the last order, so another one may be due.
let trackStarted = false;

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

const hasFile = (state: PortionItemState) =>
  state === "indexing" || state === "ready" || state === "failed";

function reportPortion(portion: Portion) {
  useRecommenderBase.getState().setReport({
    picked: portion.items.length,
    downloaded: portion.items.filter(
      ({ state }) => state === "indexing" || state === "ready",
    ).length,
    pending: portion.items.filter(({ state }) => PENDING.has(state)).length,
    problem: portion.error ?? portion.navidrome_error ?? portion.slskd_error,
  });
}

function nextOrderIsDue(playlistId: string, portion: Portion): boolean {
  if (!trackStarted || portion.picking) return false;
  const ahead = tracksAhead();
  if (ahead >= TOP_UP_BELOW) return false;
  // The search is stopped on the service, and stays so across its restarts.
  // Nothing more will be found for this portion; an order starts it again.
  if (portion.paused) return true;
  const pending = portion.items.filter(({ state }) => PENDING.has(state));
  if (ahead + pending.length < TOP_UP_BELOW) return true;
  const orderedAt =
    useRecommenderBase.getState().openPortions[playlistId]?.orderedAt ?? 0;
  return Date.now() - orderedAt > STALE_PORTION_MS;
}

// Queues what is ready but not in the playlist on the music server yet. The
// service only names the song; its details and the audio come from there.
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

type Outcome = "finished" | "suspended";

async function followPortion(
  playlistId: string,
  portionId: string,
  stillWanted: () => boolean,
): Promise<Outcome> {
  const feed = useRecommenderBase.getState().linkedPlaylists[playlistId];
  const startedAt = Date.now();
  let failedPolls = 0;
  let seenFiles = 0;
  let playlistReadAt = 0;
  while (stillWanted()) {
    let portion: Portion | null = null;
    try {
      portion = await RECOMMENDER_FEEDS[feed].fetch(portionId);
      failedPolls = 0;
    } catch (error) {
      const status = axios.isAxiosError(error)
        ? error.response?.status
        : undefined;
      if (status === 404) return "finished";
      failedPolls += 1;
      if (status === 401 || failedPolls >= MAX_FAILED_POLLS) return "suspended";
    }
    if (!stillWanted()) break;
    if (portion) {
      reportPortion(portion);
      // New files show up in the playlist on the music server whether or not
      // the service can tell their ids, so the playlist is what gets read.
      const files = portion.items.filter(({ state }) => hasFile(state)).length;
      const indexing = portion.items.some(({ state }) => state === "indexing");
      if (
        files !== seenFiles ||
        (indexing && Date.now() - playlistReadAt >= SLOW_POLL_MS)
      ) {
        seenFiles = files;
        playlistReadAt = Date.now();
        if (await refreshPlaylistQueue()) notifyQueueFeedSettled();
        if (!stillWanted()) break;
      }
      await queueReadyItems(playlistId, portion, stillWanted);
      if (!stillWanted()) break;
      const handled = new Set(
        useRecommenderBase.getState().openPortions[playlistId]?.handled,
      );
      const leftover = portion.items.some(
        (item) => item.state === "ready" && !handled.has(item.position),
      );
      if (portion.done && !leftover) return "finished";
      if (nextOrderIsDue(playlistId, portion)) return "finished";
      // With the search stopped, only downloads under way still arrive. The
      // next track to start near the end places an order that resumes it.
      const arriving = portion.items.some(
        ({ state }) => state === "downloading" || state === "indexing",
      );
      if (portion.paused && !portion.picking && !leftover && !arriving) {
        return "suspended";
      }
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
    useRecommenderBase.getState().setReport({
      picked: 0,
      downloaded: 0,
      pending: 0,
      problem: error instanceof Error ? error.message : String(error),
    });
    logError("[recommender] order failed:", error);
    return null;
  }
}

// Runs at every track start. Leaves alone any queue that isn't playing from a
// linked playlist.
export async function topUpQueue(): Promise<void> {
  const playlistId = playingLinkedPlaylist();
  if (!playlistId || !getIsEffectivelyOnline()) return;
  trackStarted = true;
  if (isWorkingOn(playlistId)) return;
  const openPortionId = () =>
    useRecommenderBase.getState().openPortions[playlistId]?.id;
  if (!openPortionId() && tracksAhead() >= TOP_UP_BELOW) return;

  const job = { scope: currentAuthScope(), playlistId };
  working = job;
  const stillWanted = () =>
    working === job &&
    job.scope === currentAuthScope() &&
    playingLinkedPlaylist() === playlistId;

  try {
    while (stillWanted()) {
      let portionId: string | null = openPortionId() ?? null;
      if (!portionId) {
        if (!trackStarted || tracksAhead() >= TOP_UP_BELOW) return;
        trackStarted = false;
        portionId = await orderPortion(playlistId);
        if (!portionId || !stillWanted()) return;
      }
      const outcome = await followPortion(playlistId, portionId, stillWanted);
      if (outcome === "suspended" || !stillWanted()) return;
      useRecommenderBase.getState().closePortion(playlistId);
    }
  } finally {
    if (working === job) {
      working = null;
      notifyQueueFeedSettled();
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
