import { LegendList } from "@legendapp/list/react-native";
import { useRouter } from "expo-router";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import Music from "lucide-react-native/icons/music";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import PlayPauseButton from "@/components/PlayPauseButton";
import TrackListItem from "@/components/tracks/TrackListItem";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useIsPlaying } from "@/hooks/player";
import { useRequestWave } from "@/hooks/useRequestWave";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import { useTrackListPress } from "@/hooks/useTrackListPress";
import type { Child } from "@/services/openSubsonic/types";
import {
  isRequestWaveSource,
  keepRequestWaveGoing,
  playRequestWave,
  requestSource,
  startRequestWave,
} from "@/services/recommender/playWave";
import type { PortionItem } from "@/services/recommender/types";
import useQueue from "@/stores/queue";
import { goBackOrHome } from "@/utils/navigation";

type Row =
  | { kind: "song"; id: string; song: Child }
  | { kind: "pending"; id: string; item: PortionItem };

function PendingTrack({ item, first }: { item: PortionItem; first: boolean }) {
  const { t } = useTranslation();
  const [gray] = Uniwind.getCSSVariable(["--color-gray-300"]) as string[];
  const state =
    item.state === "downloading" && item.percent != null
      ? t("app.wave.states.downloadingPercent", {
          percent: Math.round(item.percent),
        })
      : t(`app.wave.states.${item.state}`);
  return (
    <HStack
      className={`items-center mb-4 px-6 opacity-60 ${first ? "mt-6" : ""}`}
    >
      <Box className="w-16 h-16 rounded-md bg-primary-600 items-center justify-center">
        {item.state === "waiting" ? (
          <Music size={24} color={gray} />
        ) : (
          <ActivityIndicator size="small" color={gray} />
        )}
      </Box>
      <VStack className="ml-4 flex-1">
        <Text className="text-white text-md" numberOfLines={1}>
          {item.title}
        </Text>
        <Text className="text-primary-100 text-sm" numberOfLines={1}>
          {item.artist}
        </Text>
        <Text className="text-primary-100 text-sm" numberOfLines={1}>
          {state}
        </Text>
      </VStack>
    </HStack>
  );
}

export default function RequestWaveScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const screenBottomPadding = useScreenBottomPadding();
  const [white, emerald500] = Uniwind.getCSSVariable([
    "--color-white",
    "--color-emerald-500",
  ]) as string[];
  const {
    wave,
    songs,
    onTheWay,
    isOrdering,
    orderFailed,
    isPicking,
    isDone,
    isError,
    refetch,
  } = useRequestWave();

  const source = useMemo(() => (wave ? requestSource(wave) : null), [wave]);
  const playFrom = useTrackListPress(songs, source);
  const handleTrackPress = useMemo(
    () => (index: number, track: Child) => {
      playFrom(index, track);
      if (wave) keepRequestWaveGoing(wave);
    },
    [playFrom, wave],
  );
  const isCurrent = useQueue(
    (store) =>
      !!wave?.portionId &&
      store.currentIndex != null &&
      isRequestWaveSource(store.source, wave),
  );
  const isPlaying = useIsPlaying() && isCurrent;

  const rows = useMemo<Row[]>(
    () => [
      ...songs.map((song): Row => ({ kind: "song", id: song.id, song })),
      ...onTheWay.map(
        (item): Row => ({
          kind: "pending",
          id: `pending-${item.position}`,
          item,
        }),
      ),
    ],
    [songs, onTheWay],
  );

  const busy = isOrdering || (!isError && isPicking);
  const failed = orderFailed || isError;
  const message = !wave
    ? t("app.wave.none")
    : failed
      ? t("app.wave.orderFailed")
      : isOrdering
        ? t("app.wave.ordering")
        : isDone && rows.length === 0
          ? t("app.wave.nothingFound")
          : songs.length === 0
            ? t("app.wave.filling")
            : onTheWay.length > 0
              ? t("app.wave.progress", {
                  ready: songs.length,
                  total: rows.length,
                })
              : t("app.shared.songCount", { count: songs.length });

  const handleRetry = () => {
    if (isError) void refetch();
    else if (wave?.about) void startRequestWave(wave.about, wave.label);
  };

  return (
    <Box className="h-full bg-primary-800">
      <HStack
        className="items-center gap-x-4 px-6 pb-4"
        style={{ paddingTop: insets.top + 16 }}
      >
        <FadeOutScaleDown onPress={() => goBackOrHome(router)}>
          <ArrowLeft size={24} color={white} />
        </FadeOutScaleDown>
        <VStack className="flex-1">
          {wave && wave.kind !== "starred" && (
            <Text className="text-primary-100 text-sm">
              {t(`app.wave.requested.${wave.kind}`)}
            </Text>
          )}
          <Heading className="text-white font-bold" size="lg" numberOfLines={2}>
            {!wave
              ? t("app.wave.title")
              : wave.kind === "starred"
                ? t("app.wave.requested.starred")
                : wave.label}
          </Heading>
        </VStack>
        {wave && (
          <PlayPauseButton
            testID="request-wave-play"
            isPlaying={isPlaying}
            onPress={() => playRequestWave(wave)}
            size={48}
            iconSize={24}
            color={white}
            className="bg-emerald-500"
            disabled={!isCurrent && songs.length === 0}
          />
        )}
      </HStack>

      <LegendList
        recycleItems
        data={rows}
        keyExtractor={(row) => row.id}
        getItemType={(row) => row.kind}
        renderItem={({ item: row, index }) =>
          row.kind === "song" ? (
            <TrackListItem
              track={row.song}
              index={index}
              onPress={handleTrackPress}
              className="px-6"
            />
          ) : (
            <PendingTrack item={row.item} first={index === 0} />
          )
        }
        ListHeaderComponent={
          <VStack className="px-6 gap-y-4">
            <HStack className="items-center gap-x-3">
              {busy && <ActivityIndicator size="small" color={emerald500} />}
              <Text className="text-primary-100 flex-1">{message}</Text>
            </HStack>
            {failed && (isError || wave?.about) && (
              <FadeOutScaleDown
                testID="request-wave-retry"
                onPress={handleRetry}
              >
                <Text className="text-emerald-500 font-bold">
                  {t("app.wave.retry")}
                </Text>
              </FadeOutScaleDown>
            )}
          </VStack>
        }
        contentContainerStyle={{ paddingBottom: screenBottomPadding }}
        showsVerticalScrollIndicator={false}
      />
    </Box>
  );
}
