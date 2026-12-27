import Music from "lucide-react-native/icons/music";
import { useTranslation } from "react-i18next";
import { ActivityIndicator } from "react-native";
import { Uniwind } from "uniwind";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { PortionItem } from "@/services/recommender/types";

type PendingTrackProps = {
  item: Pick<PortionItem, "artist" | "title" | "state" | "percent">;
  first: boolean;
};

// A track the service has picked and is still finding or downloading.
export default function PendingTrack({ item, first }: PendingTrackProps) {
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
