import { queryClient } from "@/config/queryClient";
import { offlineTrackToChild } from "@/services/offline/collections";
import type { Child } from "@/services/openSubsonic/types";
import { withoutHidden, withoutUnrecommended } from "@/stores/hiddenTracks";
import useOffline from "@/stores/offline";
import usePlayHistory from "@/stores/playHistory";
import useQueue, { type QueueTrack } from "@/stores/queue";
import useTrackCache from "@/stores/trackCache";
import { childToTrack } from "@/utils/childToTrack";

// What plays when the server can't be reached and nothing in the queue is on
// the phone: the favorites that are, joined by what was played lately when there
// are too few of them.

export const FAVORITES_ENOUGH = 40;
export const RESERVE_BATCH = 20;
// Once everything has had its turn, only these last ones wait for the next.
const NOT_AGAIN_WITHIN = 10;

type Reserve = { song: Child; kind: NonNullable<QueueTrack["offlineReserve"]> };

function favoriteSongs(): Map<string, Child | null> {
  const listed = queryClient
    .getQueriesData<{ starred2?: { song?: Child[] } }>({
      queryKey: ["starred2"],
    })
    .flatMap(([, data]) => (data?.starred2 ? [data.starred2.song ?? []] : []));
  if (listed.length > 0) {
    return new Map(listed.flat().map((song) => [song.id, song]));
  }
  return new Map(
    (useOffline.getState().likedSongIds ?? []).map((id) => [id, null]),
  );
}

const shuffled = <T>(items: T[]): T[] =>
  items
    .map((item) => ({ item, at: Math.random() }))
    .sort((a, b) => a.at - b.at)
    .map(({ item }) => item);

function songsOnPhone(): Reserve[] {
  const { downloadedTracks } = useOffline.getState();
  const { entries } = useTrackCache.getState();
  const { history } = usePlayHistory.getState();
  const played = new Map(history.map((entry) => [entry.id, entry]));
  const favorites = favoriteSongs();

  const describe = (id: string): Child | null => {
    const downloaded = downloadedTracks[id];
    const known =
      favorites.get(id) ??
      (downloaded ? offlineTrackToChild(downloaded) : null) ??
      entries[id]?.song ??
      played.get(id);
    if (!known?.title) return null;
    const song = known as Child;
    return favorites.has(id) && !song.starred
      ? { ...song, starred: new Date() }
      : song;
  };
  const isOnPhone = (id: string) => id in downloadedTracks || id in entries;
  const reserve = (ids: Iterable<string>, kind: Reserve["kind"]): Reserve[] =>
    withoutUnrecommended(
      withoutHidden(
        [...new Set(ids)].filter(isOnPhone).flatMap((id) => describe(id) ?? []),
      ),
    ).map((song) => ({ song, kind }));

  const lastPlayed = ({ song: { id } }: Reserve) =>
    Math.max(played.get(id)?.playedAt ?? 0, entries[id]?.lastPlayedAt ?? 0);
  const longestAgoFirst = (items: Reserve[]) =>
    shuffled(items).sort((a, b) => lastPlayed(a) - lastPlayed(b));

  const liked = longestAgoFirst(reserve(favorites.keys(), "favorite"));
  if (liked.length >= FAVORITES_ENOUGH) return liked;
  const heardFromCache = Object.values(entries)
    .filter(({ playCount }) => playCount > 0)
    .map(({ id }) => id);
  const recent = reserve(
    [...played.keys(), ...heardFromCache].filter((id) => !favorites.has(id)),
    "recent",
  );
  return [...liked, ...longestAgoFirst(recent)];
}

// The next songs to fall back on. `isPlayable` has the last word on whether a
// file can really be played.
export function pickOfflineReserve(
  isPlayable: (track: QueueTrack) => boolean,
): QueueTrack[] {
  const candidates = songsOnPhone();
  const queued = useQueue.getState().queue.map(({ id }) => id);
  const pick = (left: Set<string>) => {
    const tracks: QueueTrack[] = [];
    for (const { song, kind } of candidates) {
      if (tracks.length === RESERVE_BATCH) break;
      if (left.has(song.id)) continue;
      const track: QueueTrack = {
        ...childToTrack(song),
        autoQueued: true,
        offlineReserve: kind,
      };
      if (isPlayable(track)) tracks.push(track);
    }
    return tracks;
  };
  const fresh = pick(new Set(queued));
  return fresh.length > 0
    ? fresh
    : pick(new Set(queued.slice(-NOT_AGAIN_WITHIN)));
}

// Notes which tracks the queue passes over between two positions.
export function markOfflineSkip(
  from: number,
  to: number,
  isCut: boolean,
): void {
  const { queue } = useQueue.getState();
  if (from >= to) return;
  useQueue.setState({
    queue: queue.map((track, index) => {
      if (index < from || index >= to) return track;
      if (track.offlineReserve || track.offlineSkip) return track;
      const offlineSkip = isCut && index === from ? "cut" : "unsaved";
      return { ...track, offlineSkip };
    }),
  });
}

// With the connection back: the current track plays out, the rest of the reserve
// goes, and what the queue had to pass over comes next. Outside the reserve only
// a track broken off mid-play is owed another go.
export function leaveOfflineReserve(): boolean {
  const { queue, currentIndex, setQueue } = useQueue.getState();
  if (!queue.some((track) => track.offlineReserve || track.offlineSkip)) {
    return false;
  }
  const at = currentIndex ?? -1;
  const inReserve = !!queue[at]?.offlineReserve;
  const isOwed = ({ offlineSkip }: QueueTrack, index: number) =>
    index < at && (offlineSkip === "cut" || (inReserve && !!offlineSkip));
  const settle = (track: QueueTrack) => {
    if (!track.offlineSkip) return track;
    const { offlineSkip: _, ...rest } = track;
    return rest;
  };
  const owed = queue.filter(isOwed);
  const before = queue
    .slice(0, Math.max(at, 0))
    .filter((track, index) => !isOwed(track, index));
  const after = queue
    .slice(at + 1)
    .filter(({ offlineReserve }) => !offlineReserve);
  const lane = after.findIndex(({ queuedManually }) => !queuedManually);
  const laneEnd = lane < 0 ? after.length : lane;
  const next = [
    ...before,
    ...(at >= 0 ? [queue[at]] : []),
    ...after.slice(0, laneEnd),
    ...owed,
    ...after.slice(laneEnd),
  ].map(settle);
  setQueue(next, currentIndex == null ? null : before.length);
  return true;
}
