import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import { useRouter } from "expo-router";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import AudioWaveform from "lucide-react-native/icons/audio-waveform";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import Heart from "lucide-react-native/icons/heart";
import Music from "lucide-react-native/icons/music";
import SlidersHorizontal from "lucide-react-native/icons/sliders-horizontal";
import Target from "lucide-react-native/icons/target";
import User from "lucide-react-native/icons/user";
import { type ComponentType, type ReactNode, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import PlayPauseButton from "@/components/PlayPauseButton";
import DownloadsCard from "@/components/recommender/DownloadsCard";
import MyWaveCard from "@/components/recommender/MyWaveCard";
import WaveSettingsSheet from "@/components/recommender/WaveSettingsSheet";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { ScrollView } from "@/components/ui/scroll-view";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useIsPlaying } from "@/hooks/player";
import { useIsOnline } from "@/hooks/useIsOnline";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import { useWaves, type WaveEntry } from "@/hooks/useWaves";
import { useWaveText } from "@/hooks/useWaveText";
import {
  isRequestWaveSource,
  playMyWave,
  playRequestWave,
  startRequestWave,
} from "@/services/recommender/playWave";
import type { WaveAbout } from "@/services/recommender/types";
import useQueue from "@/stores/queue";
import useRecommender, { type RecentWave } from "@/stores/recommender";
import { goBackOrHome } from "@/utils/navigation";

const ICONS: Record<
  string,
  ComponentType<{ size?: number; color?: string }>
> = { starred: Heart, precise: Target, track: Music, artist: User };

type WaveRowProps = {
  testID: string;
  kind: string;
  title: string;
  subtitle?: string;
  onPress: () => void;
  disabled?: boolean;
  children: ReactNode;
};

function WaveRow({
  testID,
  kind,
  title,
  subtitle,
  onPress,
  disabled,
  children,
}: WaveRowProps) {
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  const Icon = ICONS[kind] ?? AudioWaveform;
  return (
    <HStack className="items-center gap-x-3">
      <FadeOutScaleDown
        testID={testID}
        className="flex-1"
        onPress={onPress}
        disabled={disabled}
      >
        <HStack className="items-center gap-x-4">
          <Box className="w-14 h-14 rounded-md bg-emerald-900 items-center justify-center">
            <Icon size={24} color={white} />
          </Box>
          <VStack className="flex-1">
            <Text className="text-white font-bold text-md" numberOfLines={2}>
              {title}
            </Text>
            {!!subtitle && (
              <Text className="text-primary-100 text-sm" numberOfLines={1}>
                {subtitle}
              </Text>
            )}
          </VStack>
        </HStack>
      </FadeOutScaleDown>
      {children}
    </HStack>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <VStack className="mt-8 gap-y-5">
      <Heading className="text-white" size="lg">
        {title}
      </Heading>
      {children}
    </VStack>
  );
}

const isSameAbout = (a: WaveAbout, b: WaveAbout | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

export default function WavesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const screenBottomPadding = useScreenBottomPadding();
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  const isOnline = useIsOnline();
  const { waves } = useWaves();
  const { titleOf, levelOf } = useWaveText();
  const recentWaves = useRecommender((store) => store.recentWaves);
  const requestWave = useRecommender((store) => store.requestWave);
  const isRequestCurrent = useQueue(
    (store) =>
      !!requestWave?.portionId &&
      store.currentIndex != null &&
      isRequestWaveSource(store.source, requestWave),
  );
  const isPlaying = useIsPlaying();

  const settingsRef = useRef<BottomSheetModal>(null);
  const [settingsKind, setSettingsKind] = useState<string>();
  const openSettings = (kind: string) => {
    setSettingsKind(kind);
    settingsRef.current?.present();
  };

  const isPlayingAbout = (about: WaveAbout) =>
    isPlaying && isRequestCurrent && isSameAbout(about, requestWave?.about);
  const isLast = (about: WaveAbout) =>
    !!requestWave?.portionId && isSameAbout(about, requestWave.about);
  // The service keeps the tracks of the last wave only, so any other one has to
  // be ordered before there is something to show.
  const open = (wave: RecentWave) => {
    if (isLast(wave.about)) router.navigate("/wave");
    else play(wave);
  };
  // Goes on with the wave when it is the last one, and orders it again if not.
  const play = ({ about, label }: RecentWave) => {
    if (isLast(about) && requestWave) {
      playRequestWave(requestWave);
      return;
    }
    void startRequestWave(about, label);
    router.navigate("/wave");
  };
  const aboutKind = ({ kind }: WaveEntry) => ({ kind }) as WaveAbout;
  const startNow = (wave: WaveEntry) => {
    void startRequestWave(aboutKind(wave), titleOf(wave));
    router.navigate("/wave");
  };

  const settingsWave = waves.find(({ kind }) => kind === settingsKind);
  const handleStart = () => {
    settingsRef.current?.dismiss();
    if (!settingsWave) return;
    if (settingsWave.kind === "wave") void playMyWave({ toggle: false });
    else startNow(settingsWave);
  };

  const mine = waves.find(({ section }) => section === "main");
  const immediate = waves.filter(({ section }) => section === "now");
  // Choosing takes a screen the app has only for these.
  const chosen = waves.filter(
    ({ section, kind }) =>
      section === "choose" && (kind === "track" || kind === "artist"),
  );

  return (
    <Box className="h-full bg-primary-800">
      <HStack
        className="items-center gap-x-4 px-6 pb-4"
        style={{ paddingTop: insets.top + 16 }}
      >
        <FadeOutScaleDown onPress={() => goBackOrHome(router)}>
          <ArrowLeft size={24} color={white} />
        </FadeOutScaleDown>
        <Heading className="text-white font-bold" size="xl">
          {t("app.wave.screenTitle")}
        </Heading>
      </HStack>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 24,
          paddingBottom: screenBottomPadding,
        }}
        showsVerticalScrollIndicator={false}
      >
        <MyWaveCard
          level={levelOf(mine?.level)}
          onSettingsPress={mine?.level ? () => openSettings("wave") : undefined}
        />
        <Box className="mt-3">
          <DownloadsCard />
        </Box>
        <Section title={t("app.wave.sections.now")}>
          {immediate.map((wave) => {
            const recent = { about: aboutKind(wave), label: titleOf(wave) };
            return (
              <WaveRow
                key={wave.kind}
                testID={`wave-${wave.kind}`}
                kind={wave.kind}
                title={titleOf(wave)}
                subtitle={levelOf(wave.level)}
                onPress={() => open(recent)}
                disabled={!isOnline}
              >
                {wave.level && (
                  <FadeOutScaleDown
                    testID={`wave-${wave.kind}-settings`}
                    className="p-2"
                    onPress={() => openSettings(wave.kind)}
                  >
                    <SlidersHorizontal size={24} color={white} />
                  </FadeOutScaleDown>
                )}
                <PlayPauseButton
                  testID={`wave-${wave.kind}-play`}
                  isPlaying={isPlayingAbout(recent.about)}
                  onPress={() => play(recent)}
                  size={44}
                  iconSize={20}
                  color={white}
                  className="bg-emerald-500"
                  disabled={!isOnline}
                />
              </WaveRow>
            );
          })}
        </Section>
        <Section title={t("app.wave.sections.choose")}>
          {chosen.map((wave) => (
            <WaveRow
              key={wave.kind}
              testID={`wave-${wave.kind}`}
              kind={wave.kind}
              title={titleOf(wave)}
              subtitle={t(`app.wave.kinds.${wave.kind}.find`)}
              onPress={() =>
                router.navigate({
                  pathname: "/wave-pick",
                  params: { kind: wave.kind },
                })
              }
              disabled={!isOnline}
            >
              <ChevronRight size={24} color={white} />
            </WaveRow>
          ))}
        </Section>
        {recentWaves.length > 0 && (
          <Section title={t("app.wave.sections.recent")}>
            {recentWaves.map((recent) => {
              const { about, label } = recent;
              const isTrack = about.kind === "track";
              const kindTitle = titleOf({
                kind: about.kind,
                section: "choose",
              });
              return (
                <WaveRow
                  key={JSON.stringify(about)}
                  testID="wave-recent"
                  kind={about.kind}
                  title={isTrack ? about.title : label}
                  subtitle={
                    isTrack ? `${kindTitle} · ${about.artist}` : kindTitle
                  }
                  onPress={() => open(recent)}
                  disabled={!isOnline}
                >
                  <PlayPauseButton
                    testID="wave-recent-play"
                    isPlaying={isPlayingAbout(about)}
                    onPress={() => play(recent)}
                    size={44}
                    iconSize={20}
                    color={white}
                    className="bg-emerald-500"
                    disabled={!isOnline}
                  />
                </WaveRow>
              );
            })}
          </Section>
        )}
      </ScrollView>
      <WaveSettingsSheet
        ref={settingsRef}
        wave={settingsWave}
        onStart={handleStart}
      />
    </Box>
  );
}
