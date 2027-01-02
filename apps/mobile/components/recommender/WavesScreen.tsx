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
import { useSavedWaves } from "@/hooks/useSavedWaves";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import { useWaves, type WaveEntry } from "@/hooks/useWaves";
import { useWaveText } from "@/hooks/useWaveText";
import { isSameAbout } from "@/services/recommender/about";
import {
  playMyWave,
  playRequestWave,
  showRequestWave,
  startRequestWave,
} from "@/services/recommender/playWave";
import {
  asRequestWave,
  findSaved,
  waveLabel,
} from "@/services/recommender/savedWaves";
import type { SavedWave, WaveAbout } from "@/services/recommender/types";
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

const lastActive = ({ created, heard }: SavedWave) =>
  Math.max(created, heard ?? 0);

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
  const saved = useSavedWaves();
  const playingId = useQueue((store) =>
    store.currentIndex != null && store.source?.type === "wave"
      ? store.source.id
      : undefined,
  );
  const isPlaying = useIsPlaying();

  const settingsRef = useRef<BottomSheetModal>(null);
  const [settingsKind, setSettingsKind] = useState<string>();
  const openSettings = (kind: string) => {
    setSettingsKind(kind);
    settingsRef.current?.present();
  };

  // The wave about the same thing that has its tracks already. A service before
  // 0.0.37 keeps those of the last wave only, and doesn't tell.
  const keptWave = ({ about, label }: RecentWave) => {
    const found = saved && findSaved(saved, about);
    if (found) return asRequestWave(found, label);
    return !saved &&
      requestWave?.portionId &&
      isSameAbout(about, requestWave.about)
      ? requestWave
      : undefined;
  };
  const isPlayingWave = (wave: RecentWave) =>
    isPlaying && !!playingId && keptWave(wave)?.portionId === playingId;
  const open = (wave: RecentWave) => {
    const kept = keptWave(wave);
    if (!kept) return play(wave);
    showRequestWave(kept);
    router.navigate("/wave");
  };
  // Goes on with the wave, or orders it when there is nothing of it yet.
  const play = (wave: RecentWave) => {
    const kept = keptWave(wave);
    if (kept) {
      playRequestWave(kept);
      return;
    }
    void startRequestWave(wave.about, wave.label);
    router.navigate("/wave");
  };
  const aboutKind = ({ kind }: WaveEntry) => ({ kind }) as WaveAbout;
  const recent: (RecentWave & { unheard?: number })[] = saved
    ? saved
        .filter(({ replaceable }) => replaceable)
        .sort((a, b) => lastActive(b) - lastActive(a))
        .map(({ about, unheard }) => ({
          about,
          label: waveLabel(about),
          unheard,
        }))
    : recentWaves;

  const settingsWave = waves.find(({ kind }) => kind === settingsKind);
  const handleStart = () => {
    settingsRef.current?.dismiss();
    if (!settingsWave) return;
    if (settingsWave.kind === "wave") void playMyWave({ toggle: false });
    else play({ about: aboutKind(settingsWave), label: titleOf(settingsWave) });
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
          {immediate.map((entry) => {
            const wave = { about: aboutKind(entry), label: titleOf(entry) };
            return (
              <WaveRow
                key={entry.kind}
                testID={`wave-${entry.kind}`}
                kind={entry.kind}
                title={titleOf(entry)}
                subtitle={levelOf(entry.level)}
                onPress={() => open(wave)}
                disabled={!isOnline}
              >
                {entry.level && (
                  <FadeOutScaleDown
                    testID={`wave-${entry.kind}-settings`}
                    className="p-2"
                    onPress={() => openSettings(entry.kind)}
                  >
                    <SlidersHorizontal size={24} color={white} />
                  </FadeOutScaleDown>
                )}
                <PlayPauseButton
                  testID={`wave-${entry.kind}-play`}
                  isPlaying={isPlayingWave(wave)}
                  onPress={() => play(wave)}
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
        {recent.length > 0 && (
          <Section title={t("app.wave.sections.recent")}>
            {recent.map((wave) => {
              const { about, label, unheard } = wave;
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
                  subtitle={[
                    kindTitle,
                    isTrack && about.artist,
                    !!unheard && t("app.wave.newTracks", { count: unheard }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  onPress={() => open(wave)}
                  disabled={!isOnline}
                >
                  <PlayPauseButton
                    testID="wave-recent-play"
                    isPlaying={isPlayingWave(wave)}
                    onPress={() => play(wave)}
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
