import Download from "lucide-react-native/icons/download";
import Play from "lucide-react-native/icons/play";
import RotateCw from "lucide-react-native/icons/rotate-cw";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator } from "react-native";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import CatalogResults from "@/components/recommender/CatalogResults";
import CatalogRow from "@/components/recommender/CatalogRow";
import { Box } from "@/components/ui/box";
import { useSettingsToast } from "@/hooks/useSettingsToast";
import { useSingleDownloads } from "@/hooks/useSingleDownloads";
import { getSong } from "@/services/backend/browsing";
import { playTracks } from "@/services/player";
import type { CatalogItem, SingleDownload } from "@/services/recommender/types";
import { childToTrack } from "@/utils/childToTrack";
import { logError } from "@/utils/log";

type CatalogDownloadsProps = {
  query: string;
  inLibrary: { artist?: string; title?: string }[];
};

const NO_KEYS: ReadonlySet<string> = new Set();

// Tracks found outside the library, each with a button that downloads it.
export default function CatalogDownloads({
  query,
  inLibrary,
}: CatalogDownloadsProps) {
  const { t } = useTranslation();
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  const { byKey, slskdError, download } = useSingleDownloads();
  const { showErrorToast } = useSettingsToast();
  const [ordering, setOrdering] = useState(NO_KEYS);

  const handleDownload = async (item: CatalogItem) => {
    setOrdering((keys) => new Set(keys).add(item.key));
    try {
      await download(item);
    } catch (error) {
      logError("[recommender] ordering a track failed:", error);
      showErrorToast(t("app.catalog.orderFailed"));
    } finally {
      setOrdering((keys) => new Set([...keys].filter((k) => k !== item.key)));
    }
  };

  const handlePlay = async (songId: string) => {
    try {
      const { song } = await getSong(songId);
      if (song) playTracks([childToTrack(song)]);
    } catch (error) {
      logError("[recommender] playing a downloaded track failed:", error);
      showErrorToast(t("app.catalog.playFailed"));
    }
  };

  const noteOf = ({ state, percent }: SingleDownload) => {
    if (state === "downloading" && percent != null) {
      return t("app.wave.states.downloadingPercent", {
        percent: Math.round(percent),
      });
    }
    switch (state) {
      case "waiting":
      case "searching":
      case "downloading":
      case "indexing":
        return t(`app.wave.states.${state}`);
      case "ready":
      case "not_found":
      case "failed":
        return t(`app.catalog.states.${state}`);
      default:
        return undefined;
    }
  };

  const renderItem = (item: CatalogItem) => {
    const order = byKey.get(item.key);
    const state = order?.state;
    const songId = order?.navidrome_id;
    const isBusy =
      ordering.has(item.key) ||
      state === "waiting" ||
      state === "searching" ||
      state === "downloading" ||
      state === "indexing";
    const isReady = state === "ready" && !!songId;
    const isFailed = state === "not_found" || state === "failed";
    const Icon = isReady ? Play : isFailed ? RotateCw : Download;
    return (
      <CatalogRow
        key={item.key}
        item={item}
        note={order && noteOf(order)}
        onPress={isReady ? () => void handlePlay(songId) : undefined}
      >
        {isBusy ? (
          <Box className="p-3">
            <ActivityIndicator size="small" color={white} />
          </Box>
        ) : (
          <FadeOutScaleDown
            testID={isReady ? "catalog-play" : "catalog-download"}
            className="p-3"
            onPress={() =>
              void (isReady ? handlePlay(songId) : handleDownload(item))
            }
          >
            <Icon size={24} color={white} />
          </FadeOutScaleDown>
        )}
      </CatalogRow>
    );
  };

  return (
    <CatalogResults
      query={query}
      kind="track"
      inLibrary={inLibrary}
      notice={slskdError && t("app.catalog.slskd")}
      renderItem={renderItem}
    />
  );
}
