import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useRouter } from "expo-router";
import AudioWaveform from "lucide-react-native/icons/audio-waveform";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator } from "react-native";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import PlayPauseButton from "@/components/PlayPauseButton";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { ART_GRADIENT_END, ART_GRADIENT_START } from "@/config/gradients";
import { usePlaylists } from "@/hooks/backend/usePlaylists";
import { useIsPlaying } from "@/hooks/player";
import { useIsOnline } from "@/hooks/useIsOnline";
import { getPlaylist } from "@/services/backend/playlists";
import { fetchStatus } from "@/services/recommender";
import {
  isMyWaveSource,
  isRequestWaveSource,
  playMyWave,
  playRequestWave,
} from "@/services/recommender/playWave";
import {
  findWavePlaylist,
  orderedWaveSongs,
  splitWave,
  WAVE_NAME,
} from "@/services/recommender/wavePlaylist";
import useQueue from "@/stores/queue";
import useRecommender from "@/stores/recommender";

const STATUS_STALE_MS = 60_000;

function MyWaveCard() {
  const { t } = useTranslation();
  const router = useRouter();
  const [emerald500, emerald900, white] = Uniwind.getCSSVariable([
    "--color-emerald-500",
    "--color-emerald-900",
    "--color-white",
  ]) as string[];
  const isOnline = useIsOnline();
  const linkedPlaylists = useRecommender((store) => store.linkedPlaylists);
  const preparing = useRecommender((store) => store.preparing === "wave");
  const [starting, setStarting] = useState(false);

  const {
    data: playlists,
    isLoading: loadingPlaylists,
    refetch: refetchPlaylists,
  } = usePlaylists({});
  const playlistId = useMemo(
    () =>
      findWavePlaylist(playlists?.playlists?.playlist ?? [], linkedPlaylists)
        ?.id,
    [playlists, linkedPlaylists],
  );
  const {
    data: detail,
    isLoading: loadingDetail,
    refetch: refetchDetail,
  } = useQuery({
    queryKey: ["playlist", playlistId],
    queryFn: () => getPlaylist(playlistId as string),
    enabled: !!playlistId,
  });
  const {
    data: status,
    isError: unreachable,
    refetch: refetchStatus,
  } = useQuery({
    queryKey: ["recommender", "status"],
    queryFn: fetchStatus,
    staleTime: STATUS_STALE_MS,
    retry: false,
  });
  useFocusEffect(
    useCallback(() => {
      if (playlistId) void refetchDetail();
      else void refetchPlaylists();
      void refetchStatus();
    }, [playlistId, refetchDetail, refetchPlaylists, refetchStatus]),
  );

  const isCurrent = useQueue(
    (store) =>
      store.currentIndex != null && isMyWaveSource(store.source, playlistId),
  );
  // A played track is counted by the music server only after a while, so the
  // number is read again as the wave moves on.
  const currentIndex = useQueue((store) =>
    isMyWaveSource(store.source, playlistId) ? store.currentIndex : null,
  );
  useEffect(() => {
    if (playlistId && currentIndex != null) void refetchDetail();
  }, [playlistId, currentIndex, refetchDetail]);
  const isPlaying = useIsPlaying() && isCurrent;

  const freshCount = useMemo(
    () =>
      detail?.playlist
        ? splitWave(orderedWaveSongs(detail.playlist)).fresh.length
        : 0,
    [detail],
  );

  const state = preparing
    ? t("app.wave.preparing")
    : freshCount > 0
      ? t("app.wave.newTracks", { count: freshCount })
      : isPlaying
        ? t("app.wave.playing")
        : loadingPlaylists || loadingDetail
          ? t("app.wave.loading")
          : t("app.wave.empty");
  const problem = !isOnline
    ? null
    : unreachable
      ? t("app.wave.unreachable")
      : status?.paused
        ? t("app.wave.paused")
        : status?.slskd_error
          ? t("app.wave.slskd")
          : null;

  const handlePlay = () => {
    setStarting(true);
    void playMyWave().finally(() => setStarting(false));
  };
  // Before the first wave there is no playlist to open yet.
  const handleOpen = () => {
    if (playlistId) router.navigate(`/playlists/${playlistId}`);
    else handlePlay();
  };

  return (
    <LinearGradient
      colors={[emerald500, emerald900]}
      start={ART_GRADIENT_START}
      end={ART_GRADIENT_END}
      style={{ borderRadius: 12, overflow: "hidden" }}
    >
      <HStack className="items-center">
        <FadeOutScaleDown
          testID="home-my-wave"
          className="flex-1"
          onPress={handleOpen}
        >
          <VStack className="pl-5 py-6">
            <HStack className="items-center gap-x-1">
              <Heading
                size="xl"
                className="text-white shrink"
                numberOfLines={1}
              >
                {WAVE_NAME}
              </Heading>
              {playlistId && <ChevronRight size={22} color={white} />}
            </HStack>
            <Text className="text-white" numberOfLines={2}>
              {problem ? `${state} · ${problem}` : state}
            </Text>
          </VStack>
        </FadeOutScaleDown>
        <Box className="px-5">
          {starting || (preparing && !isPlaying) ? (
            <Box className="w-14 h-14 rounded-full bg-white items-center justify-center">
              <ActivityIndicator size="small" color={emerald900} />
            </Box>
          ) : (
            <PlayPauseButton
              testID="home-my-wave-play"
              isPlaying={isPlaying}
              onPress={handlePlay}
              size={56}
              iconSize={26}
              color={emerald900}
              className="bg-white"
              hitSlop={12}
            />
          )}
        </Box>
      </HStack>
    </LinearGradient>
  );
}

function RequestWaveCard() {
  const { t } = useTranslation();
  const [emerald500, white] = Uniwind.getCSSVariable([
    "--color-emerald-500",
    "--color-white",
  ]) as string[];
  const wave = useRecommender((store) => store.requestWave);
  const preparing = useRecommender((store) => store.preparing === "request");
  const isCurrent = useQueue(
    (store) =>
      !!wave &&
      store.currentIndex != null &&
      isRequestWaveSource(store.source, wave),
  );
  const isPlaying = useIsPlaying();
  if (!wave) return null;

  return (
    <HStack className="items-center rounded-md bg-primary-500 overflow-hidden">
      <FadeOutScaleDown
        testID="home-request-wave"
        className="flex-1"
        href="/wave"
      >
        <HStack className="items-center pl-4 py-3 gap-x-4">
          <AudioWaveform size={24} color={isCurrent ? emerald500 : white} />
          <VStack className="flex-1">
            <Text className="text-white font-bold" numberOfLines={1}>
              {wave.kind === "starred"
                ? t("app.wave.requested.starred")
                : wave.label}
            </Text>
            <Text className="text-primary-100 text-sm" numberOfLines={1}>
              {preparing
                ? t("app.wave.preparing")
                : t(`app.wave.requested.${wave.kind}`)}
            </Text>
          </VStack>
        </HStack>
      </FadeOutScaleDown>
      <Box className="px-4">
        {preparing ? (
          <ActivityIndicator size="small" color={emerald500} />
        ) : (
          <PlayPauseButton
            testID="home-request-wave-play"
            isPlaying={isCurrent && isPlaying}
            onPress={() => playRequestWave(wave)}
            size={40}
            iconSize={20}
            color={white}
            className="bg-emerald-500"
            hitSlop={12}
            disabled={!wave.portionId}
          />
        )}
      </Box>
    </HStack>
  );
}

function WaveSection() {
  return (
    <VStack className="px-6 mb-6 gap-y-3">
      <MyWaveCard />
      <RequestWaveCard />
    </VStack>
  );
}

export default memo(WaveSection);
