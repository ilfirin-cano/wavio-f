import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { useRouter } from "expo-router";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import Trash2 from "lucide-react-native/icons/trash-2";
import {
  type ComponentType,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import PlayPauseButton from "@/components/PlayPauseButton";
import OfflineReserveTracks from "@/components/queue/OfflineReserveTracks";
import PendingTrack from "@/components/recommender/PendingTrack";
import WaveProgressStrip, {
  WAVE_STRIP_SPACE,
} from "@/components/recommender/WaveProgressStrip";
import ConfirmActionDialog from "@/components/settings/ConfirmActionDialog";
import TrackListItem from "@/components/tracks/TrackListItem";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useIsPlaying } from "@/hooks/player";
import { useRemoveFromWave } from "@/hooks/useRemoveFromWave";
import { useRequestWave } from "@/hooks/useRequestWave";
import { useSavedWaves } from "@/hooks/useSavedWaves";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import { useSettingsToast } from "@/hooks/useSettingsToast";
import { useTrackListPress } from "@/hooks/useTrackListPress";
import type { Child } from "@/services/openSubsonic/types";
import {
  isRequestWaveSource,
  keepRequestWaveGoing,
  playRequestWave,
  requestSource,
  restartRequestWave,
  startRequestWave,
} from "@/services/recommender/playWave";
import { removeSavedWave } from "@/services/recommender/savedWaves";
import type { PortionItem } from "@/services/recommender/types";
import useQueue from "@/stores/queue";
import useRecommender from "@/stores/recommender";
import { goBackOrHome } from "@/utils/navigation";

type Row =
  | { kind: "song"; id: string; song: Child }
  | { kind: "pending"; id: string; item: PortionItem };

function WaveAction({
  testID,
  label,
  Icon,
  onPress,
  disabled,
}: {
  testID: string;
  label: string;
  Icon: ComponentType<{ size?: number; color?: string }>;
  onPress: () => void;
  disabled?: boolean;
}) {
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  return (
    <FadeOutScaleDown testID={testID} onPress={onPress} disabled={disabled}>
      <HStack className="items-center gap-x-2 rounded-full border border-primary-400 px-4 py-2">
        <Icon size={16} color={white} />
        <Text className="text-white">{label}</Text>
      </HStack>
    </FadeOutScaleDown>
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
    isPaused,
    problem,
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
  const removeFromWave = useRemoveFromWave();
  const handleRemove = useCallback(
    (index: string) =>
      void removeFromWave(wave?.portionId ?? "", songs[Number(index)]?.id),
    [removeFromWave, songs, wave?.portionId],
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

  const preparing = useRecommender((store) => store.preparing === "request");
  const isRestarting = !!wave?.owedRequest && preparing;
  const busy = isOrdering || isRestarting || (!isError && isPicking);
  const failed = orderFailed || isError;
  const message = !wave
    ? t("app.wave.none")
    : failed
      ? t("app.wave.orderFailed")
      : isOrdering || isRestarting
        ? t("app.wave.ordering")
        : wave.owedRequest
          ? t("app.wave.restartOwed")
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

  const listRef = useRef<LegendListRef>(null);
  const scrollToArrivals = () => {
    if (onTheWay.length === 0) return;
    void listRef.current?.scrollToIndex({
      index: songs.length,
      animated: true,
    });
  };

  const isChosen = wave?.kind === "track" || wave?.kind === "artist";

  const isSaved = !!useSavedWaves()?.some(({ id }) => id === wave?.portionId);
  const [isRemoving, setIsRemoving] = useState(false);
  const { showErrorToast } = useSettingsToast();
  const handleRemoveWave = async () => {
    setIsRemoving(false);
    if (!wave) return;
    try {
      await removeSavedWave(wave.portionId);
      goBackOrHome(router);
    } catch {
      showErrorToast(t("app.wave.removeWaveFailed"));
    }
  };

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
          {wave && isChosen && (
            <Text className="text-primary-100 text-sm">
              {t(`app.wave.requested.${wave.kind}`, { defaultValue: "" })}
            </Text>
          )}
          <Heading className="text-white font-bold" size="lg" numberOfLines={2}>
            {!wave
              ? t("app.wave.title")
              : isChosen
                ? wave.label
                : t(`app.wave.requested.${wave.kind}`, {
                    defaultValue: wave.label,
                  })}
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
        ref={listRef}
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
              handleRemoveFromPlaylist={handleRemove}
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
            {!!wave?.portionId && !!wave.about && (
              <HStack className="gap-x-3">
                <WaveAction
                  testID="request-wave-restart"
                  label={t("app.wave.startOver")}
                  Icon={RefreshCw}
                  onPress={() => restartRequestWave(wave)}
                  disabled={preparing || isPicking}
                />
                {isSaved && (
                  <WaveAction
                    testID="request-wave-remove"
                    label={t("app.shared.delete")}
                    Icon={Trash2}
                    onPress={() => setIsRemoving(true)}
                  />
                )}
              </HStack>
            )}
          </VStack>
        }
        ListFooterComponent={isCurrent ? <OfflineReserveTracks /> : null}
        contentContainerStyle={{
          paddingBottom: screenBottomPadding + WAVE_STRIP_SPACE,
        }}
        showsVerticalScrollIndicator={false}
      />
      <WaveProgressStrip
        isPicking={busy}
        pending={failed ? [] : onTheWay}
        isPaused={isPaused}
        problem={problem}
        onPress={scrollToArrivals}
      />
      <ConfirmActionDialog
        isOpen={isRemoving}
        onClose={() => setIsRemoving(false)}
        title={t("app.wave.removeTitle")}
        description={t("app.wave.removeMessage")}
        cancelLabel={t("app.shared.cancel")}
        confirmLabel={t("app.shared.delete")}
        confirmVariant="danger"
        onConfirm={handleRemoveWave}
      />
    </Box>
  );
}
