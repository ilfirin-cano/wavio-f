import CircleAlert from "lucide-react-native/icons/circle-alert";
import { useTranslation } from "react-i18next";
import { ActivityIndicator } from "react-native";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import type { PortionItem } from "@/services/recommender/types";

// What a list under the strip adds to its bottom padding.
export const WAVE_STRIP_SPACE = 56;
// Brings the strip closer to the player than the usual gap.
const RAISED_BY = 16;

type WaveProgressStripProps = {
  // Tracks are being picked, or have just been ordered.
  isPicking: boolean;
  pending: Pick<PortionItem, "state">[];
  // Why nothing moves, in the service's words.
  problem?: string | null;
  isPaused?: boolean;
  onPress: () => void;
};

// What the service is doing for a wave, pinned above the player so that it is
// seen without scrolling to the tracks on their way.
export default function WaveProgressStrip({
  isPicking,
  pending,
  problem,
  isPaused = false,
  onPress,
}: WaveProgressStripProps) {
  const { t } = useTranslation();
  const [emerald500, amber] = Uniwind.getCSSVariable([
    "--color-emerald-500",
    "--color-amber-400",
  ]) as string[];
  const bottom = useScreenBottomPadding({ floating: true }) - RAISED_BY;
  if (!isPicking && pending.length === 0) return null;

  const downloading = pending.filter(
    ({ state }) => state === "downloading",
  ).length;
  const isStuck = isPaused || !!problem;
  const progress =
    pending.length === 0
      ? t("app.wave.preparing")
      : [
          t("app.wave.onTheWay", { count: pending.length }),
          downloading > 0 &&
            t("app.wave.strip.downloading", { count: downloading }),
        ]
          .filter(Boolean)
          .join(", ");
  const reason = isPaused ? t("app.wave.paused") : problem;

  return (
    <Box
      pointerEvents="box-none"
      style={{ position: "absolute", left: 16, right: 16, bottom }}
    >
      <FadeOutScaleDown testID="wave-progress" onPress={onPress}>
        <HStack className="items-center gap-x-3 px-4 py-2 rounded-lg bg-primary-600">
          {isStuck ? (
            <CircleAlert size={18} color={amber} />
          ) : (
            <ActivityIndicator size="small" color={emerald500} />
          )}
          <Text className="text-white text-sm flex-1" numberOfLines={2}>
            {isStuck
              ? t("app.wave.strip.stuck", { progress, reason })
              : progress}
          </Text>
        </HStack>
      </FadeOutScaleDown>
    </Box>
  );
}
