import { fetchWave, orderWave } from "@/services/recommender";
import type { Portion, PortionOrdered } from "@/services/recommender/types";

// What the recommendation service can top a playlist up with. A playlist is
// tied to one of these by id (stores/recommender.ts); a playlist without a tie
// is never extended. A new kind of playlist is one more entry here.
export type RecommenderFeed = "wave";

type FeedDefinition = {
  // The name the service gives the playlist, used to tie it up on connecting.
  playlistName: string;
  order: () => Promise<PortionOrdered>;
  fetch: (portionId: string) => Promise<Portion>;
};

export const PORTION_SIZE = 15;

export const RECOMMENDER_FEEDS: Record<RecommenderFeed, FeedDefinition> = {
  wave: {
    playlistName: "Моя волна",
    order: () =>
      orderWave({ limit: PORTION_SIZE, level: "known", source: "all" }),
    fetch: fetchWave,
  },
};
