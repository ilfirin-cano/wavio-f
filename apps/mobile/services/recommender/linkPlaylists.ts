import { getPlaylists } from "@/services/backend/playlists";
import {
  RECOMMENDER_FEEDS,
  type RecommenderFeed,
} from "@/services/recommender/feeds";
import { isOwnServicePlaylist } from "@/services/recommender/ownPlaylist";
import { useRecommenderBase } from "@/stores/recommender";

// Ties each feed without a playlist to the one the service made for it, going
// by name. After that the tie is by id, so renaming the playlist keeps it.
export async function linkServicePlaylists(): Promise<string[]> {
  const linked = new Set(
    Object.values(useRecommenderBase.getState().linkedPlaylists),
  );
  const missing = (Object.keys(RECOMMENDER_FEEDS) as RecommenderFeed[]).filter(
    (feed) => !linked.has(feed),
  );
  if (missing.length === 0) return [];
  const response = await getPlaylists({});
  const playlists = response?.playlists?.playlist ?? [];
  const names: string[] = [];
  for (const feed of missing) {
    const match = playlists.find((playlist) =>
      isOwnServicePlaylist(playlist, RECOMMENDER_FEEDS[feed].playlistName),
    );
    if (!match) continue;
    useRecommenderBase.getState().linkPlaylist(match.id, feed);
    names.push(match.name);
  }
  return names;
}
