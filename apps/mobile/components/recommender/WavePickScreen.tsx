import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import { LegendList } from "@legendapp/list/react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import Music from "lucide-react-native/icons/music";
import SlidersHorizontal from "lucide-react-native/icons/sliders-horizontal";
import User from "lucide-react-native/icons/user";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import EmptyDisplay from "@/components/EmptyDisplay";
import ErrorDisplay from "@/components/ErrorDisplay";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import ImageWithFallback from "@/components/ImageWithFallback";
import CatalogResults from "@/components/recommender/CatalogResults";
import CatalogRow from "@/components/recommender/CatalogRow";
import WaveSettingsSheet from "@/components/recommender/WaveSettingsSheet";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useSearch3 } from "@/hooks/backend/useSearching";
import useDebounce from "@/hooks/useDebounce";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import { useWaves } from "@/hooks/useWaves";
import { useWaveText } from "@/hooks/useWaveText";
import { startRequestWave } from "@/services/recommender/playWave";
import type { WaveAbout } from "@/services/recommender/types";
import { ARTWORK_THUMB_SIZE, artworkUrl } from "@/utils/artwork";
import { goBackOrHome } from "@/utils/navigation";
import { cn } from "@/utils/tailwind";

const RESULTS = 30;
// The catalogs are on the internet, so they are asked once the typing stops.
const CATALOG_DELAY_MS = 800;

type Choice = {
  id: string;
  title: string;
  subtitle?: string;
  coverArt?: string;
  label: string;
  about: WaveAbout;
};

// Finds the track or the artist a wave is to start from.
export default function WavePickScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const screenBottomPadding = useScreenBottomPadding();
  const params = useLocalSearchParams<{ kind: string }>();
  const kind = params.kind === "artist" ? "artist" : "track";
  const [white, gray200, primary50] = Uniwind.getCSSVariable([
    "--color-white",
    "--color-gray-200",
    "--color-primary-50",
  ]) as string[];
  const { waves } = useWaves();
  const { titleOf } = useWaveText();
  const wave = waves.find((entry) => entry.kind === kind);
  const settingsRef = useRef<BottomSheetModal>(null);

  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState("");
  const debounce = useDebounce(300);
  useEffect(() => {
    debounce(() => setSearched(query.trim()));
  }, [query, debounce]);
  const [catalogQuery, setCatalogQuery] = useState("");
  const catalogDebounce = useDebounce(CATALOG_DELAY_MS);
  useEffect(() => {
    catalogDebounce(() => setCatalogQuery(query.trim()));
  }, [query, catalogDebounce]);

  const { data, isLoading, error } = useSearch3(searched, {
    songCount: kind === "track" ? RESULTS : 0,
    artistCount: kind === "artist" ? RESULTS : 0,
    albumCount: 0,
  });

  const choices = useMemo<Choice[]>(() => {
    if (!searched) return [];
    if (kind === "artist") {
      return (data?.searchResult3?.artist ?? []).map(
        ({ id, name, coverArt }) => ({
          id,
          title: name,
          coverArt,
          label: name,
          about: { kind: "artist", artist: name },
        }),
      );
    }
    return (data?.searchResult3?.song ?? []).flatMap(
      ({ id, title, artist, coverArt }): Choice[] =>
        artist && title
          ? [
              {
                id,
                title,
                subtitle: artist,
                coverArt,
                label: `${artist} — ${title}`,
                about: { kind: "track", artist, title },
              },
            ]
          : [],
    );
  }, [data, kind, searched]);

  const inLibrary = useMemo(
    () => choices.map(({ about }) => (about.kind === "starred" ? {} : about)),
    [choices],
  );

  const handlePick = ({ about, label }: Pick<Choice, "about" | "label">) => {
    void startRequestWave(about, label);
    router.replace("/wave");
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
        <Heading className="text-white font-bold flex-1" size="xl">
          {titleOf(wave ?? { kind, section: "choose" })}
        </Heading>
        {wave?.level && (
          <FadeOutScaleDown
            testID="wave-pick-settings"
            className="p-2"
            onPress={() => settingsRef.current?.present()}
          >
            <SlidersHorizontal size={24} color={white} />
          </FadeOutScaleDown>
        )}
      </HStack>
      <Box className="px-6 pb-4">
        <Input className="border border-primary-600 bg-primary-600 data-[focus=true]:border-emerald-500 rounded-md px-4 py-2">
          <InputField
            testID="wave-pick-input"
            className="text-md text-white"
            value={query}
            onChangeText={setQuery}
            placeholder={t(`app.wave.kinds.${kind}.find`)}
            placeholderTextColor={primary50}
            autoCorrect={false}
            autoFocus
          />
        </Input>
      </Box>
      <LegendList
        data={choices}
        keyExtractor={({ id }) => id}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <FadeOutScaleDown
            testID="wave-pick-result"
            className="px-6 mb-4"
            onPress={() => handlePick(item)}
          >
            <HStack className="items-center">
              <ImageWithFallback
                source={
                  item.coverArt
                    ? { uri: artworkUrl(item.coverArt, ARTWORK_THUMB_SIZE) }
                    : undefined
                }
                className={
                  kind === "artist"
                    ? "w-14 h-14 rounded-full aspect-square"
                    : "w-14 h-14 rounded-md aspect-square"
                }
                alt=""
                fallback={
                  <Box
                    className={cn(
                      "w-14 h-14 bg-primary-600 items-center justify-center",
                      kind === "artist" ? "rounded-full" : "rounded-md",
                    )}
                  >
                    {kind === "artist" ? (
                      <User size={24} color={gray200} />
                    ) : (
                      <Music size={24} color={gray200} />
                    )}
                  </Box>
                }
              />
              <VStack className="ml-4 flex-1">
                <Text className="text-white text-md" numberOfLines={1}>
                  {item.title}
                </Text>
                {item.subtitle && (
                  <Text className="text-primary-100 text-sm" numberOfLines={1}>
                    {item.subtitle}
                  </Text>
                )}
              </VStack>
            </HStack>
          </FadeOutScaleDown>
        )}
        ListEmptyComponent={
          !searched ? null : error ? (
            <ErrorDisplay error={error} />
          ) : isLoading ? (
            <ActivityIndicator size="small" color={white} />
          ) : (
            <EmptyDisplay />
          )
        }
        ListFooterComponent={
          <CatalogResults
            query={catalogQuery}
            kind={kind}
            inLibrary={inLibrary}
            renderItem={(item) => {
              const { artist, title } = item;
              return (
                <CatalogRow
                  key={item.key}
                  item={item}
                  onPress={() =>
                    handlePick(
                      kind === "artist"
                        ? { label: artist, about: { kind, artist } }
                        : {
                            label: `${artist} — ${title}`,
                            about: { kind, artist, title },
                          },
                    )
                  }
                />
              );
            }}
          />
        }
        contentContainerStyle={{ paddingBottom: screenBottomPadding }}
        showsVerticalScrollIndicator={false}
      />
      <WaveSettingsSheet ref={settingsRef} wave={wave} />
    </Box>
  );
}
