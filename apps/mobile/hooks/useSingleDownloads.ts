import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { fetchDownloads, orderDownload } from "@/services/recommender";
import { isRefusal } from "@/services/recommender/ordering";
import type {
  CatalogItem,
  SingleDownloads,
} from "@/services/recommender/types";
import useRecommender from "@/stores/recommender";

const DOWNLOADS_QUERY_KEY = ["recommender", "downloads"];
const POLL_MS = 3_000;
const RETRIES = 2;

// The tracks downloaded one by one from the search. Read again while any of
// them is on its way.
export function useSingleDownloads() {
  const queryClient = useQueryClient();
  const isConnected = useRecommender((store) => store.isConnected);
  const { data } = useQuery({
    queryKey: DOWNLOADS_QUERY_KEY,
    queryFn: fetchDownloads,
    enabled: isConnected,
    retry: false,
    refetchOnMount: "always",
    refetchInterval: ({ state }) =>
      state.data && !state.data.done ? POLL_MS : false,
  });

  const { mutateAsync } = useMutation({
    mutationFn: ({ artist, title }: Pick<CatalogItem, "artist" | "title">) =>
      orderDownload(artist, title),
    retry: (failures, error) => failures < RETRIES && !isRefusal(error),
    onSuccess: async ({ item }) => {
      // A read that began before the order would put the old list back.
      await queryClient.cancelQueries({ queryKey: DOWNLOADS_QUERY_KEY });
      queryClient.setQueryData<SingleDownloads>(
        DOWNLOADS_QUERY_KEY,
        (downloads) => ({
          paused: false,
          slskd_error: null,
          navidrome_error: null,
          ...downloads,
          done: false,
          items: [
            item,
            ...(downloads?.items ?? []).filter(({ key }) => key !== item.key),
          ],
        }),
      );
    },
  });

  const readyCount = data?.items.filter(
    ({ state }) => state === "ready",
  ).length;
  const seen = useRef(readyCount);
  useEffect(() => {
    if (seen.current === readyCount) return;
    const isFirstRead = seen.current === undefined;
    seen.current = readyCount;
    if (isFirstRead) return;
    void queryClient.invalidateQueries({ queryKey: ["playlists"] });
    void queryClient.invalidateQueries({ queryKey: ["playlist"] });
  }, [readyCount, queryClient]);

  return {
    byKey: useMemo(
      () => new Map(data?.items.map((item) => [item.key, item])),
      [data],
    ),
    slskdError: data?.slskd_error ?? null,
    download: mutateAsync,
  };
}
