import { useQuery } from "@tanstack/react-query";
import { fetchSavedWaves } from "@/services/recommender";
import { SAVED_WAVES_QUERY_KEY } from "@/services/recommender/savedWaves";
import useRecommender from "@/stores/recommender";

const POLL_MS = 30_000;

// The requested waves the service keeps, each with its own tracks. Undefined
// until it answers, and for a service before 0.0.37.
export function useSavedWaves() {
  const isConnected = useRecommender((store) => store.isConnected);
  const { data } = useQuery({
    queryKey: SAVED_WAVES_QUERY_KEY,
    queryFn: fetchSavedWaves,
    enabled: isConnected,
    retry: false,
    refetchOnMount: "always",
    refetchInterval: ({ state }) => (state.data ? POLL_MS : false),
  });
  return data?.waves;
}
