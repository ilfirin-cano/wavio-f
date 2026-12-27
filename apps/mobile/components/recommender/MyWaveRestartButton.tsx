import RefreshCw from "lucide-react-native/icons/refresh-cw";
import { ActivityIndicator } from "react-native";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { useIsOnline } from "@/hooks/useIsOnline";
import { useWaves } from "@/hooks/useWaves";
import { restartMyWave } from "@/services/recommender/playWave";
import useRecommender from "@/stores/recommender";

export default function MyWaveRestartButton({
  playlistId,
}: {
  playlistId: string;
}) {
  const [white, gray300] = Uniwind.getCSSVariable([
    "--color-white",
    "--color-gray-300",
  ]) as string[];
  const isOnline = useIsOnline();
  const { isUnsupported } = useWaves();
  const preparing = useRecommender((store) => store.preparing === "wave");
  if (isUnsupported) return null;
  if (preparing) return <ActivityIndicator size="small" color={gray300} />;
  return (
    <FadeOutScaleDown
      testID="my-wave-restart"
      onPress={() => restartMyWave(playlistId)}
      disabled={!isOnline}
    >
      <RefreshCw size={24} color={white} />
    </FadeOutScaleDown>
  );
}
