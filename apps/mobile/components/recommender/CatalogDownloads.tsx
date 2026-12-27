import { useRouter } from "expo-router";
import Download from "lucide-react-native/icons/download";
import Play from "lucide-react-native/icons/play";
import RotateCw from "lucide-react-native/icons/rotate-cw";
import { useTranslation } from "react-i18next";
import { ActivityIndicator } from "react-native";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import CatalogResults from "@/components/recommender/CatalogResults";
import CatalogRow from "@/components/recommender/CatalogRow";
import { Box } from "@/components/ui/box";
import { useSettingsToast } from "@/hooks/useSettingsToast";
import {
  useDownloadNote,
  useSingleDownloads,
} from "@/hooks/useSingleDownloads";
import {
  downloadAndPlay,
  isOnItsWay,
  playSong,
} from "@/services/recommender/playDownload";
import type { CatalogItem } from "@/services/recommender/types";
import { logError } from "@/utils/log";

type CatalogDownloadsProps = {
  query: string;
  inLibrary: { artist?: string; title?: string }[];
};

// Tracks found outside the library, each with a button that downloads it and
// plays it once it is there.
export default function CatalogDownloads({
  query,
  inLibrary,
}: CatalogDownloadsProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  const { byKey, slskdError } = useSingleDownloads();
  const noteOf = useDownloadNote();
  const { showErrorToast } = useSettingsToast();

  const handleDownload = (item: CatalogItem) => {
    void downloadAndPlay(item);
    router.navigate("/downloading");
  };

  const handlePlay = async (songId: string) => {
    try {
      await playSong(songId);
    } catch (error) {
      logError("[recommender] playing a downloaded track failed:", error);
      showErrorToast(t("app.catalog.playFailed"));
    }
  };

  const renderItem = (item: CatalogItem) => {
    const order = byKey.get(item.key);
    const songId = order?.navidrome_id;
    const isBusy = isOnItsWay(order?.state);
    const isReady = order?.state === "ready" && !!songId;
    const isFailed = order?.state === "not_found" || order?.state === "failed";
    const Icon = isReady ? Play : isFailed ? RotateCw : Download;
    const handlePress = () =>
      isReady ? void handlePlay(songId) : handleDownload(item);
    return (
      <CatalogRow
        key={item.key}
        item={item}
        note={order && noteOf(order)}
        onPress={isReady || isBusy ? handlePress : undefined}
      >
        {isBusy ? (
          <Box className="p-3">
            <ActivityIndicator size="small" color={white} />
          </Box>
        ) : (
          <FadeOutScaleDown
            testID={isReady ? "catalog-play" : "catalog-download"}
            className="p-3"
            onPress={handlePress}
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
