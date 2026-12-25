import { queryClient } from "@/config/queryClient";
import { getPlaylist, getPlaylists } from "@/services/backend/playlists";
import type {
  Child,
  Playlist,
  PlaylistWithSongs,
} from "@/services/openSubsonic/types";
import { inPlaylistOrder } from "@/services/queueAutoUpdate/smartPlaylist";
import { RECOMMENDER_FEEDS } from "@/services/recommender/feeds";
import { useRecommenderBase } from "@/stores/recommender";

export const WAVE_NAME = RECOMMENDER_FEEDS.wave.playlistName;

// Other playlists can be topped up by the wave as well, so the name decides
// between the linked ones; the link alone still finds a renamed wave.
export function findWavePlaylist(
  playlists: Playlist[],
  linkedPlaylists: Record<string, string>,
): Playlist | undefined {
  return (
    playlists.find(({ name }) => name === WAVE_NAME) ??
    playlists.find(({ id }) => linkedPlaylists[id] === "wave")
  );
}

export type WaveSplit = { heard: Child[]; fresh: Child[] };

// What is still to be heard: the unplayed tracks after the last played one.
// Those skipped on the way there only come back when nothing newer is left.
export function splitWave(songs: Child[]): WaveSplit {
  let lastPlayed = -1;
  songs.forEach((song, index) => {
    if (song.played) lastPlayed = index;
  });
  const isNewer = (song: Child, index: number) =>
    index > lastPlayed && !song.played;
  const isFresh = songs.some(isNewer) ? isNewer : (song: Child) => !song.played;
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
