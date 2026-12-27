import Music from "lucide-react-native/icons/music";
import User from "lucide-react-native/icons/user";
import type { ReactNode } from "react";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import ImageWithFallback from "@/components/ImageWithFallback";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { CatalogItem } from "@/services/recommender/types";

type CatalogRowProps = {
  item: CatalogItem;
  note?: string;
  onPress?: () => void;
  children?: ReactNode;
};

export default function CatalogRow({
  item,
  note,
  onPress,
  children,
}: CatalogRowProps) {
  const [gray200] = Uniwind.getCSSVariable(["--color-gray-200"]) as string[];
  const shape = item.title ? "rounded-md" : "rounded-full";
  const Icon = item.title ? Music : User;
  return (
    <FadeOutScaleDown
      testID="catalog-result"
      className="px-6 mb-4"
      onPress={onPress}
      disabled={!onPress}
      disabledOpacity={1}
    >
      <HStack className="items-center">
        <ImageWithFallback
          source={item.cover ? { uri: item.cover } : undefined}
          className={`w-14 h-14 aspect-square ${shape}`}
          alt=""
          fallback={
            <Box
              className={`w-14 h-14 bg-primary-600 items-center justify-center ${shape}`}
            >
              <Icon size={24} color={gray200} />
            </Box>
          }
        />
        <VStack className="ml-4 flex-1">
          <Text className="text-white text-md" numberOfLines={1}>
            {item.title || item.artist}
          </Text>
          {!!item.title && (
            <Text className="text-primary-100 text-sm" numberOfLines={1}>
              {item.artist}
            </Text>
          )}
          {!!note && (
            <Text className="text-primary-100 text-sm" numberOfLines={2}>
              {note}
            </Text>
          )}
        </VStack>
        {children}
      </HStack>
    </FadeOutScaleDown>
  );
}
