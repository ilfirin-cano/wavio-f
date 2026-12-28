import { useQueries, useQuery } from "@tanstack/react-query";
import { getSong } from "@/services/backend/browsing";
import { fetchWave } from "@/services/recommender";
import { byArrival } from "@/services/recommender/arrivalOrder";
import type { PortionItem } from "@/services/recommender/types";
import useRecommender from "@/stores/recommender";

const POLL_MS = 4_000;
const NO_ITEMS: PortionItem[] = [];

const ON_THE_WAY = new Set<PortionItem["state"]>([
  "waiting",
  "searching",
  "downloading",
  "indexing",
]);

// The last requested wave as the service sees it: the tracks that can be played
// and the ones still being found or downloaded. Read again until it is complete.
export function useRequestWave() {
  const wave = useRecommender((store) => store.requestWave);
  const preparing = useRecommender((store) => store.preparing === "request");
  const portionId = wave?.portionId ?? "";

  const {
    data: portion,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["recommender", "portion", portionId],
    queryFn: () => fetchWave(portionId),
    enabled: !!portionId,
    refetchOnMount: "always",
    refetchInterval: ({ state }) => (state.data?.done ? false : POLL_MS),
  });

  const items = portion?.items ?? NO_ITEMS;
  const songs = useQueries({
    queries: byArrival(items).flatMap(({ state, navidrome_id: id }) =>
      state === "ready" && id
        ? [
            {
              queryKey: ["song", id],
              queryFn: () => getSong(id),
              staleTime: Number.POSITIVE_INFINITY,
            },
          ]
        : [],
    ),
    combine: (results) =>
      results.flatMap(({ data }) => (data?.song ? [data.song] : [])),
  });

  return {
    wave,
    songs,
    onTheWay: items.filter(({ state }) => ON_THE_WAY.has(state)),
    isOrdering: !portionId && preparing,
    orderFailed: !!wave && !portionId && !preparing,
    isPicking: !!portionId && (isLoading || !!portion?.picking),
    isDone: !!portion?.done,
    isPaused: !!portion?.paused,
    problem: portion?.slskd_error ?? portion?.navidrome_error ?? null,
    isError: isError && !portion,
    refetch,
  };
}
