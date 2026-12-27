import { fetchWave, orderWave } from "@/services/recommender";
import type {
  Portion,
  PortionOrdered,
  WaveOrder,
} from "@/services/recommender/types";

// What the recommendation service can top a playlist up with. A playlist is
// tied to one of these by id (stores/recommender.ts); a playlist without a tie
// is never extended. A new kind of playlist is one more entry here.
export type RecommenderFeed = "wave";

type FeedDefinition = {
  // The name the service gives the playlist, used to tie it up on connecting.
  playlistName: string;
  order: (
    details: Pick<WaveOrder, "ahead" | "fresh" | "request">,
  ) => Promise<PortionOrdered>;
  fetch: (portionId: string) => Promise<Portion>;
};

// A track starting with fewer than this many behind it needs the next ones.
export const TOP_UP_BELOW = 5;
export const PORTION_SIZE = 15;

export const RECOMMENDER_FEEDS: Record<RecommenderFeed, FeedDefinition> = {
  wave: {
    playlistName: "Моя волна",
    // How well known the tracks are is set per wave on the service.
    order: (details) =>
      orderWave({ limit: PORTION_SIZE, source: "all", ...details }),
    fetch: fetchWave,
  },
};
