import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useMemo } from "react";
import { fetchMyWave } from "@/services/recommender";
import { addedAtOf, MY_WAVE_QUERY_KEY } from "@/services/recommender/myWave";
import type { MyWaveState } from "@/services/recommender/types";
import useRecommender from "@/stores/recommender";

const POLL_MS = 4_000;
const IDLE_POLL_MS = 8_000;
const NONE_PENDING: MyWaveState["pending"] = [];

// The listener's own wave as the service sees it, also when the service ordered
// the tracks by itself. Read again while tracks are on their way. A service
// before 0.0.29 doesn't tell, which leaves everything empty.
//
// `watch` keeps reading while nothing is on its way: the service orders tracks
// whenever the wave runs low, and an open screen is to show them at once.
export function useMyWave({ watch = false } = {}) {
  const isWatching = useIsFocused() && watch;
  const isConnected = useRecommender((store) => store.isConnected);
  const preparing = useRecommender((store) => store.preparing === "wave");
  const { data, refetch } = useQuery({
    queryKey: MY_WAVE_QUERY_KEY,
    queryFn: fetchMyWave,
    enabled: isConnected,
    retry: false,
    refetchOnMount: "always",
    refetchInterval: ({ state }) =>
      state.data &&
      (preparing || state.data.picking || state.data.pending.length)
        ? POLL_MS
        : isWatching && IDLE_POLL_MS,
  });
  return {
    addedAt: useMemo(() => addedAtOf(data), [data]),
    pending: data?.pending ?? NONE_PENDING,
    readyCount: data?.tracks.length ?? 0,
    isPicking: !!data?.picking,
    isPaused: !!data?.paused,
    problem: data?.problem ?? null,
    refetch,
  };
}
