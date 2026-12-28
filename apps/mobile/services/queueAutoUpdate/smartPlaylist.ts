import { queryClient } from "@/config/queryClient";
import { getCapabilities } from "@/services/backend/capabilities";
import { getPlaylist } from "@/services/backend/playlists";
import { getSmartPlaylist } from "@/services/navidrome/smartPlaylists";
import { getIsEffectivelyOnline } from "@/services/network";
import type { Child, PlaylistWithSongs } from "@/services/openSubsonic/types";
import {
  mergeUpcoming,
  orderChanged,
} from "@/services/queueAutoUpdate/mergeUpcoming";
import { currentAuthScope, useAuthBase } from "@/stores/auth";
import { withoutHidden } from "@/stores/hiddenTracks";
import usePlaylists from "@/stores/playlists";
import useQueue, {
  MAX_QUEUE_TRACKS,
  manualLaneEnd,
  type QueueSource,
  type QueueTrack,
} from "@/stores/queue";
import { useRecommenderBase } from "@/stores/recommender";
import { childToTrack } from "@/utils/childToTrack";
import { logError } from "@/utils/log";
import { playlistEditing } from "@/utils/playlistEditing";
import { playlistTracks } from "@/utils/playlistOrder";
import { sameIds } from "@/utils/sameIds";
import { availableSortFields, effectiveSort } from "@/utils/sort";
import {
  TRACK_SORT_FIELDS,
  TRACK_SORT_SPECS,
  trackSortEnabled,
} from "@/utils/trackSort";

// What is remembered about the queue being kept up to date. In memory only:
// after a restart it starts over from the restored queue.
type Session = {
  scope: string;
  source: QueueSource;
  smart: boolean | null;
  // Every track that has been in this queue. One of them that is no longer
  // upcoming was played, skipped or removed by hand, and must not come back.
  known: Set<string>;
  // The upcoming order this module left behind, to tell a reorder by hand.
  leftOrder: string[] | null;
  shuffle: boolean;
  reordered: boolean;
};

let session: Session | null = null;

function sessionFor(source: QueueSource, shuffle: boolean): Session {
  const scope = currentAuthScope();
  if (session?.source !== source || session.scope !== scope) {
    session = {
      scope,
      source,
      smart: null,
      known: new Set(),
      leftOrder: null,
      shuffle,
      reordered: false,
    };
  }
  if (session.shuffle !== shuffle) {
    session.shuffle = shuffle;
    session.leftOrder = null;
    session.reordered = false;
  }
  return session;
}

async function isSmart(playlist: PlaylistWithSongs): Promise<boolean> {
  if (playlistEditing(playlist, false).smart) return true;
  if (!getCapabilities(useAuthBase.getState().serverType).smartPlaylists) {
    return false;
  }
  // Older servers don't mark smart playlists in the Subsonic answer. Without a
  // native session there is no way to tell, and the queue stays as it is.
  try {
    return !!(await getSmartPlaylist(playlist.id))?.rules;
  } catch {
    return false;
  }
}

export function inPlaylistOrder(id: string, entries: Child[]): Child[] {
  const { getPlaylistSort, getPlaylistTrackOrder } = usePlaylists.getState();
  const fields = availableSortFields(
    entries,
    TRACK_SORT_SPECS,
    TRACK_SORT_FIELDS,
    trackSortEnabled(getCapabilities(useAuthBase.getState().serverType)),
  );
  return playlistTracks(
    entries,
    getPlaylistTrackOrder(id),
    effectiveSort(getPlaylistSort(id), fields, "addedAtAsc"),
  );
}

// Brings what is still to play in line with the playlist the queue came from,
// when that playlist changes by itself: a smart one, or one the recommendation
// service tops up. Tells whether the queue changed. The current track, the history, everything queued by hand and the
// tracks the app picked stay.
export async function refreshPlaylistQueue(): Promise<boolean> {
  const { source, shuffle } = useQueue.getState();
  if (source?.type !== "playlist" || !source.id) {
    session = null;
    return false;
  }
  const active = sessionFor(source, shuffle);
  for (const track of useQueue.getState().queue) active.known.add(track.id);
  const playlistId = source.id;
  const { isConnected, linkedPlaylists, restart } =
    useRecommenderBase.getState();
  const toppedUp = isConnected && playlistId in linkedPlaylists;
  // A wave being started over is empty for a while. What was queued from it
  // plays on until the first new track is there.
  if (toppedUp && restart?.playlistId === playlistId) return false;
  if (!toppedUp && active.smart === false) return false;
  if (!getIsEffectivelyOnline()) return false;

  let playlist: PlaylistWithSongs | undefined;
  try {
    const response = await getPlaylist(playlistId);
    playlist = response?.playlist;
    if (!playlist) return false;
    if (!toppedUp) active.smart ??= await isSmart(playlist);
    if (!toppedUp && !active.smart) return false;
    if (session !== active || active.scope !== currentAuthScope()) return false;
    queryClient.setQueryData(["playlist", playlistId], response);
  } catch (error) {
    logError("[queue] playlist refresh failed:", error);
    return false;
  }

  const state = useQueue.getState();
  const { queue, currentIndex } = state;
  if (
    state.source !== source ||
    state.shuffle !== shuffle ||
    currentIndex == null
  ) {
    return false;
  }
  for (const track of queue) active.known.add(track.id);

  const tailStart = manualLaneEnd(queue, currentIndex);
  const tail = queue.slice(tailStart);
  const listed = new Map(
    withoutHidden(inPlaylistOrder(playlistId, playlist.entry ?? [])).map(
      (song) => [song.id, song],
    ),
  );
  // A track of the wave can be queued before the playlist lists it. Once it is
  // there it takes its place, or the later ones would get in front of it.
  const isPicked = ({ id, autoQueued }: QueueTrack) =>
    !!autoQueued && !(toppedUp && listed.has(id));
  const picked = tail.filter(isPicked);
  const upcoming = tail.filter((track) => !isPicked(track));
  const upcomingIds = upcoming.map((track) => track.id);
  if (active.leftOrder && orderChanged(active.leftOrder, upcomingIds)) {
    active.reordered = true;
  }

  const pickedIds = new Set(picked.map((track) => track.id));
  const room = Math.max(0, MAX_QUEUE_TRACKS - tailStart - picked.length);
  const nextIds = mergeUpcoming({
    upcoming: upcomingIds,
    listed: [...listed.keys()].filter((id) => !pickedIds.has(id)),
    known: active.known,
    mode: shuffle ? "scatter" : active.reordered ? "append" : "follow",
  }).slice(0, room);
  active.leftOrder = nextIds;

  // A track that left the playlist unplayed may come back to it later.
  const staying = new Set(nextIds);
  for (const id of upcomingIds) if (!staying.has(id)) active.known.delete(id);
  for (const id of nextIds) active.known.add(id);

  if (sameIds(nextIds, upcomingIds)) return false;
  const byId = new Map(upcoming.map((track) => [track.id, track]));
  const nextTracks: QueueTrack[] = [];
  for (const id of nextIds) {
    const queued = byId.get(id);
    const song = listed.get(id);
    if (queued) nextTracks.push(queued);
    else if (song) nextTracks.push(childToTrack(song));
  }
  state.setQueue(
    [...queue.slice(0, tailStart), ...nextTracks, ...picked],
    currentIndex,
  );
  return true;
}
