import { queryClient } from "@/config/queryClient";
import { getPlaylist, getPlaylists } from "@/services/backend/playlists";
import type {
  Child,
  Playlist,
  PlaylistWithSongs,
} from "@/services/openSubsonic/types";
import { inPlaylistOrder } from "@/services/queueAutoUpdate/smartPlaylist";
import { RECOMMENDER_FEEDS } from "@/services/recommender/feeds";
import { isOwnServicePlaylist } from "@/services/recommender/ownPlaylist";
import { useRecommenderBase } from "@/stores/recommender";

export const WAVE_NAME = RECOMMENDER_FEEDS.wave.playlistName;

// Other playlists can be topped up by the wave as well, so the name decides
// between the linked ones; the link alone still finds a renamed wave.
export function findWavePlaylist(
  playlists: Playlist[],
  linkedPlaylists: Record<string, string>,
): Playlist | undefined {
  return (
    playlists.find((playlist) => isOwnServicePlaylist(playlist, WAVE_NAME)) ??
    playlists.find(({ id }) => linkedPlaylists[id] === "wave")
  );
}

export type WaveSplit = { heard: Child[]; fresh: Child[] };

// Song id → when it became new for the wave, in milliseconds.
export type AddedAt = ReadonlyMap<string, number>;

// The wave brings tracks back some days after they were heard, so a play counts
// only when it is later than that.
function isHeard({ id, played }: Child, addedAt?: AddedAt): boolean {
  if (!played) return false;
  const added = addedAt?.get(id);
  return added == null || new Date(played).getTime() > added;
}

// What is still to be heard: the unplayed tracks after the last played one.
// Those skipped on the way there only come back when nothing newer is left.
export function splitWave(songs: Child[], addedAt?: AddedAt): WaveSplit {
  const heard = songs.map((song) => isHeard(song, addedAt));
  let lastPlayed = -1;
  heard.forEach((wasHeard, index) => {
    if (wasHeard) lastPlayed = index;
  });
  const isNewer = (_: Child, index: number) =>
    index > lastPlayed && !heard[index];
  const isFresh = songs.some(isNewer)
    ? isNewer
    : (_: Child, index: number) => !heard[index];
  return {
    heard: songs.filter((song, index) => !isFresh(song, index)),
    fresh: songs.filter(isFresh),
  };
}

export async function readWavePlaylist(): Promise<PlaylistWithSongs | null> {
  const response = await getPlaylists({});
  const { linkedPlaylists, linkPlaylist } = useRecommenderBase.getState();
  const wave = findWavePlaylist(
    response?.playlists?.playlist ?? [],
    linkedPlaylists,
  );
  if (!wave) return null;
  if (!Object.values(linkedPlaylists).includes("wave")) {
    linkPlaylist(wave.id, "wave");
  }
  const detail = await getPlaylist(wave.id);
  if (!detail?.playlist) return null;
  queryClient.setQueryData(["playlist", wave.id], detail);
  return detail.playlist;
}

export const orderedWaveSongs = (playlist: PlaylistWithSongs) =>
  inPlaylistOrder(playlist.id, playlist.entry ?? []);
