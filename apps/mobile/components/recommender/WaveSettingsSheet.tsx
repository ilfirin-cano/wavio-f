import { type BottomSheetModal, BottomSheetView } from "@gorhom/bottom-sheet";
import { type Ref, useRef } from "react";
import { useTranslation } from "react-i18next";
import CenteredBottomSheetModal from "@/components/CenteredBottomSheetModal";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useSettingsToast } from "@/hooks/useSettingsToast";
import { useSaveWaveLevel, useWaves, type WaveEntry } from "@/hooks/useWaves";
import { useWaveText } from "@/hooks/useWaveText";
import type { WaveLevel } from "@/services/recommender/types";
import { cn } from "@/utils/tailwind";

type WaveSettingsSheetProps = {
  ref: Ref<BottomSheetModal>;
  wave: WaveEntry | undefined;
  // Left out for a wave that needs a track or an artist first.
  onStart?: () => void;
};

export default function WaveSettingsSheet({
  ref,
  wave,
  onStart,
}: WaveSettingsSheetProps) {
  const { t } = useTranslation();
  const { titleOf, descriptionOf, levelOf } = useWaveText();
  const { levels } = useWaves();
  const { mutateAsync } = useSaveWaveLevel();
  const { showErrorToast } = useSettingsToast();
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  const handleLevelPress = (level: WaveLevel) => {
    if (!wave || wave.level === level) return;
    saving.current = mutateAsync({ kind: wave.kind, level }).catch(() =>
      showErrorToast(t("app.wave.levelError")),
    );
  };
  // The service goes by the level it has saved.
  const handleStart = async () => {
    await saving.current;
    onStart?.();
  };

  return (
    <CenteredBottomSheetModal
      ref={ref}
      backgroundStyle={{ backgroundColor: "rgb(41, 41, 41)" }}
      handleIndicatorStyle={{ backgroundColor: "#b3b3b3" }}
    >
      <BottomSheetView>
        {wave && (
          <VStack className="p-6 pb-12">
            <Heading className="text-white" size="xl">
              {titleOf(wave)}
            </Heading>
            <Text className="text-primary-100 mt-1">{descriptionOf(wave)}</Text>
            <Heading className="text-white mt-6 mb-3" size="md">
              {t("app.wave.levelTitle")}
            </Heading>
            <HStack className="rounded-lg bg-primary-800 p-1">
              {levels.map(({ id, title }) => {
                const isSelected = wave.level === id;
                return (
                  <FadeOutScaleDown
                    key={id}
                    testID={`wave-level-${id}`}
                    className="flex-1"
                    onPress={() => handleLevelPress(id)}
                  >
                    <Box
                      className={cn("rounded-md py-3 items-center", {
                        "bg-emerald-500": isSelected,
                      })}
                    >
                      <Text
                        className={
                          isSelected
                            ? "text-primary-800 font-bold"
                            : "text-white"
                        }
                        numberOfLines={1}
                      >
                        {levelOf(id) ?? title}
                      </Text>
                    </Box>
                  </FadeOutScaleDown>
                );
              })}
            </HStack>
            <Text className="text-primary-100 text-sm mt-3">
              {wave.kind === "wave"
                ? t("app.wave.levelHintMine")
                : t("app.wave.levelHint")}
            </Text>
            {onStart && (
              <FadeOutScaleDown
                testID="wave-settings-start"
                className="mt-6 items-center justify-center py-3 rounded-full bg-emerald-500"
                onPress={handleStart}
              >
                <Text className="text-primary-800 font-bold text-lg">
                  {t("app.wave.start")}
                </Text>
              </FadeOutScaleDown>
            )}
          </VStack>
        )}
      </BottomSheetView>
    </CenteredBottomSheetModal>
  );
}
