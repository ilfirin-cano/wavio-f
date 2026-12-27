import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { fetchWaves, saveWaveLevel } from "@/services/recommender";
import type {
  WaveCatalog,
  WaveInfo,
  WaveLevel,
} from "@/services/recommender/types";
import useRecommender from "@/stores/recommender";

const WAVES_QUERY_KEY = ["recommender", "waves"];
const STALE_MS = 60_000;

// What every service can do. The names shown come from the app's translations.
const BUILT_IN: Pick<WaveInfo, "kind" | "section">[] = [
  { kind: "wave", section: "main" },
  { kind: "starred", section: "now" },
  { kind: "track", section: "choose" },
  { kind: "artist", section: "choose" },
];

export type WaveEntry = Pick<WaveInfo, "kind" | "section"> & Partial<WaveInfo>;

export function useWaves() {
  const isConnected = useRecommender((store) => store.isConnected);
  const { data, error } = useQuery({
    queryKey: WAVES_QUERY_KEY,
    queryFn: fetchWaves,
    enabled: isConnected,
    staleTime: STALE_MS,
    retry: false,
  });
  const waves: WaveEntry[] = data?.waves ?? BUILT_IN;
  return {
    waves,
    levels: data?.levels ?? [],
    // The service is older than 0.0.29.
    isUnsupported: axios.isAxiosError(error) && error.response?.status === 404,
  };
}

export function useSaveWaveLevel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, level }: { kind: string; level: WaveLevel }) =>
      saveWaveLevel(kind, level),
    onMutate: async ({ kind, level }) => {
      await queryClient.cancelQueries({ queryKey: WAVES_QUERY_KEY });
      queryClient.setQueryData<WaveCatalog>(
        WAVES_QUERY_KEY,
        (catalog) =>
          catalog && {
            ...catalog,
            waves: catalog.waves.map((wave) =>
              wave.kind === kind ? { ...wave, level } : wave,
            ),
          },
      );
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: WAVES_QUERY_KEY }),
  });
}
