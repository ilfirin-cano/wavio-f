import Globe from "lucide-react-native/icons/globe";
import { useTranslation } from "react-i18next";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import useRecommender from "@/stores/recommender";

type InternetSearchButtonProps = {
  query: string;
  onPress: () => void;
};

export default function InternetSearchButton({
  query,
  onPress,
}: InternetSearchButtonProps) {
  const { t } = useTranslation();
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  const isConnected = useRecommender((store) => store.isConnected);
  if (!isConnected || !query.trim()) return null;
  return (
    <FadeOutScaleDown
      testID="internet-search"
      className="px-6"
      onPress={onPress}
    >
      <HStack className="items-center gap-x-3 rounded-md bg-emerald-500 px-4 py-3">
        <Globe size={20} color={white} />
        <Text className="text-white font-bold flex-1" numberOfLines={1}>
          {t("app.catalog.search", {
            query: query.trim(),
            interpolation: { escapeValue: false },
          })}
        </Text>
      </HStack>
    </FadeOutScaleDown>
  );
}
