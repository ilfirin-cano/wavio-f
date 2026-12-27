import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { fetchDownloads } from "@/services/recommender";
import {
  DOWNLOADS_QUERY_KEY,
  isOnItsWay,
} from "@/services/recommender/playDownload";
import type { SingleDownload } from "@/services/recommender/types";
import useRecommender from "@/stores/recommender";

const POLL_MS = 3_000;

// The tracks downloaded one by one from the search. Read again while any of
// them is on its way.
export function useSingleDownloads() {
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
  return {
    byKey: useMemo(
      () => new Map(data?.items.map((item) => [item.key, item])),
      [data],
    ),
    slskdError: data?.slskd_error ?? null,
  };
}

export function useDownloadNote() {
  const { t } = useTranslation();
  return ({ state, percent }: SingleDownload): string | undefined => {
    if (state === "downloading" && percent != null) {
      return t("app.wave.states.downloadingPercent", {
        percent: Math.round(percent),
      });
    }
    if (isOnItsWay(state)) return t(`app.wave.states.${state}`);
    if (state === "ready" || state === "not_found" || state === "failed") {
      return t(`app.catalog.states.${state}`);
    }
    return undefined;
  };
}
