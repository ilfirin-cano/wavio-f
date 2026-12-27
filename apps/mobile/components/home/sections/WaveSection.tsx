import AudioWaveform from "lucide-react-native/icons/audio-waveform";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator } from "react-native";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import PlayPauseButton from "@/components/PlayPauseButton";
import DownloadsCard from "@/components/recommender/DownloadsCard";
import MyWaveCard from "@/components/recommender/MyWaveCard";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useIsPlaying } from "@/hooks/player";
import {
  isRequestWaveSource,
  playRequestWave,
} from "@/services/recommender/playWave";
import useQueue from "@/stores/queue";
import useRecommender from "@/stores/recommender";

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
    <HStack className="flex-1 items-center rounded-md bg-primary-500 overflow-hidden">
      <FadeOutScaleDown
        testID="home-request-wave"
        className="flex-1"
        href="/wave"
      >
        <HStack className="items-center pl-4 py-3 gap-x-3">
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
                : t(`app.wave.requested.${wave.kind}`, { defaultValue: "" })}
            </Text>
          </VStack>
        </HStack>
      </FadeOutScaleDown>
      <Box className="px-3">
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

function AllWavesButton() {
  const { t } = useTranslation();
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  const hasRequestWave = useRecommender((store) => !!store.requestWave);
  return (
    <FadeOutScaleDown
      testID="home-all-waves"
      href="/waves"
      className={hasRequestWave ? "w-32" : "flex-1"}
    >
      <HStack className="grow items-center justify-between rounded-md border border-emerald-500 bg-primary-500 px-4 py-3">
        <Text className="text-white font-bold flex-1" numberOfLines={2}>
          {t("app.wave.all")}
        </Text>
        <ChevronRight size={20} color={white} />
      </HStack>
    </FadeOutScaleDown>
  );
}

function WaveSection() {
  return (
    <VStack className="px-6 mb-6 gap-y-3">
      <MyWaveCard />
      <HStack className="items-stretch gap-x-3">
        <RequestWaveCard />
        <AllWavesButton />
      </HStack>
      <DownloadsCard />
    </VStack>
  );
}

export default memo(WaveSection);
