import { useIsFocused, useRouter } from "expo-router";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import Music from "lucide-react-native/icons/music";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import ImageWithFallback from "@/components/ImageWithFallback";
import PlayPauseButton from "@/components/PlayPauseButton";
import { Box } from "@/components/ui/box";
import { Center } from "@/components/ui/center";
import { Heading } from "@/components/ui/heading";
import { Text } from "@/components/ui/text";
import {
  useDownloadNote,
  useSingleDownloads,
} from "@/hooks/useSingleDownloads";
import {
  downloadAndPlay,
  isOnItsWay,
  playSong,
} from "@/services/recommender/playDownload";
import useDownloadToPlay from "@/stores/downloadToPlay";
import useQueue from "@/stores/queue";
import { logError } from "@/utils/log";
import { goBackOrHome } from "@/utils/navigation";

const MAX_COVER = 320;

// Stands in for the player while the track is being downloaded, and gives way
// to it when the track starts.
export default function DownloadingScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [white, gray200] = Uniwind.getCSSVariable([
    "--color-white",
    "--color-gray-200",
  ]) as string[];
  const item = useDownloadToPlay((store) => store.item);
  const orderFailed = useDownloadToPlay((store) => store.orderFailed);
  const isWaiting = useDownloadToPlay((store) => store.isWaiting);
  const { byKey, slskdError } = useSingleDownloads();
  const noteOf = useDownloadNote();
  const order = item ? byKey.get(item.key) : undefined;
  const songId = order?.state === "ready" ? order.navidrome_id : null;
  const isPlayingIt = useQueue(
    (store) =>
      !!songId &&
      store.currentIndex != null &&
      store.queue[store.currentIndex]?.id === songId,
  );

  useEffect(() => {
    if (!isFocused) return;
    if (isPlayingIt) router.replace("/player");
    else if (!item) goBackOrHome(router);
  }, [isFocused, isPlayingIt, item, router]);

  if (!item) return null;
  const cover = Math.min(width - 96, height * 0.45, MAX_COVER);
  const isBusy = isOnItsWay(order?.state);
  const isReady = order?.state === "ready";
  const note = orderFailed
    ? t("app.catalog.orderFailed")
    : order && (isBusy || isReady || !isWaiting)
      ? noteOf(order)
      : t("app.catalog.ordering");

  return (
    <Box
      className="flex-1 bg-primary-800 px-6"
      style={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }}
    >
      <FadeOutScaleDown
        testID="downloading-close"
        className="self-start p-2"
        onPress={() => goBackOrHome(router)}
      >
        <ChevronDown size={28} color={white} />
      </FadeOutScaleDown>
      <Center className="flex-1">
        <ImageWithFallback
          size="none"
          source={item.cover ? { uri: item.cover } : undefined}
          style={{ width: cover, height: cover, borderRadius: 6 }}
          alt=""
          fallback={
            <Box
              style={{ width: cover, height: cover }}
              className="rounded-md bg-primary-600 items-center justify-center"
            >
              <Music size={64} color={gray200} />
            </Box>
          }
        />
        <Heading
          className="text-white text-center mt-8"
          size="xl"
          numberOfLines={2}
        >
          {item.title}
        </Heading>
        <Text className="text-primary-100 text-center mt-1" numberOfLines={1}>
          {item.artist}
        </Text>
        <Box className="h-16 mt-6 items-center justify-center">
          {isWaiting ? (
            <ActivityIndicator size="large" color={white} />
          ) : songId ? (
            <PlayPauseButton
              testID="downloading-play"
              isPlaying={false}
              onPress={() =>
                void playSong(songId).catch((error) =>
                  logError("[recommender] playing the track failed:", error),
                )
              }
              size={56}
              iconSize={26}
              color={white}
              className="bg-emerald-500"
            />
          ) : (
            <FadeOutScaleDown
              testID="downloading-retry"
              className="rounded-full border border-white py-2 px-5"
              onPress={() => void downloadAndPlay(item)}
            >
              <Text className="text-white">{t("app.wave.retry")}</Text>
            </FadeOutScaleDown>
          )}
        </Box>
        {!!note && <Text className="text-white text-center mt-2">{note}</Text>}
        {isBusy && (
          <Text className="text-primary-100 text-sm text-center mt-2">
            {t(slskdError ? "app.catalog.slskd" : "app.catalog.startsItself")}
          </Text>
        )}
      </Center>
    </Box>
  );
}
