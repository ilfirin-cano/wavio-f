import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useRouter } from "expo-router";
import AudioWaveform from "lucide-react-native/icons/audio-waveform";
import Pause from "lucide-react-native/icons/pause";
import Play from "lucide-react-native/icons/play";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator } from "react-native";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import PlayingBars from "@/components/PlayingBars";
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
  const [emerald500, emerald900] = Uniwind.getCSSVariable([
    "--color-emerald-500",
    "--color-emerald-900",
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

  const handlePress = () => {
    setStarting(true);
    void playMyWave().finally(() => setStarting(false));
  };
  const handleLongPress = () => {
    if (playlistId) router.navigate(`/playlists/${playlistId}`);
  };

  return (
    <FadeOutScaleDown
      testID="home-my-wave"
      onPress={handlePress}
      onLongPress={handleLongPress}
    >
      <LinearGradient
        colors={[emerald500, emerald900]}
        start={ART_GRADIENT_START}
        end={ART_GRADIENT_END}
        style={{ borderRadius: 12, overflow: "hidden" }}
      >
        <HStack className="items-center px-5 py-6 gap-x-4">
          <VStack className="flex-1">
            <Heading size="xl" className="text-white" numberOfLines={1}>
              {WAVE_NAME}
            </Heading>
            <Text className="text-white" numberOfLines={2}>
              {problem ? `${state} · ${problem}` : state}
            </Text>
          </VStack>
          <Box className="w-14 h-14 rounded-full bg-white items-center justify-center">
            {starting || (preparing && !isPlaying) ? (
              <ActivityIndicator size="small" color={emerald900} />
            ) : isPlaying ? (
              <Pause size={26} color={emerald900} fill={emerald900} />
            ) : (
              <Play size={26} color={emerald900} fill={emerald900} />
            )}
          </Box>
        </HStack>
      </LinearGradient>
    </FadeOutScaleDown>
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
    <FadeOutScaleDown
      testID="home-request-wave"
      onPress={() => playRequestWave(wave)}
    >
      <HStack className="items-center rounded-md bg-primary-500 px-4 py-3 gap-x-4">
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
        {preparing ? (
          <ActivityIndicator size="small" color={emerald500} />
        ) : (
          isCurrent && <PlayingBars playing={isPlaying} />
        )}
      </HStack>
    </FadeOutScaleDown>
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
