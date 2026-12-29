import { useFocusEffect } from "expo-router";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import Download from "lucide-react-native/icons/download";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { usePlaylists } from "@/hooks/backend/usePlaylists";
import { isOwnServicePlaylist } from "@/services/recommender/ownPlaylist";
import { DOWNLOADS_NAME } from "@/services/recommender/playDownload";

// Leads to the playlist of the tracks downloaded one by one. Nothing until the
// first of them has made it.
export default function DownloadsCard() {
  const { t } = useTranslation();
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  const { data, refetch } = usePlaylists({});
  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );
  const playlist = data?.playlists?.playlist?.find((item) =>
    isOwnServicePlaylist(item, DOWNLOADS_NAME),
  );
  if (!playlist) return null;
  return (
    <FadeOutScaleDown
      testID="downloads-card"
      href={`/playlists/${playlist.id}`}
    >
      <HStack className="items-center rounded-md bg-primary-500 px-4 py-3 gap-x-3">
        <Download size={24} color={white} />
        <VStack className="flex-1">
          <Text className="text-white font-bold" numberOfLines={1}>
            {DOWNLOADS_NAME}
          </Text>
          <Text className="text-primary-100 text-sm" numberOfLines={1}>
            {t("app.catalog.songCount", { count: playlist.songCount })}
          </Text>
        </VStack>
        <ChevronRight size={20} color={white} />
      </HStack>
    </FadeOutScaleDown>
  );
}
