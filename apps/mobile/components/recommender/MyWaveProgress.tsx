import WaveProgressStrip from "@/components/recommender/WaveProgressStrip";
import { useMyWave } from "@/hooks/useMyWave";
import useRecommender from "@/stores/recommender";

export default function MyWaveProgress({ onPress }: { onPress: () => void }) {
  const { pending, isPicking, isPaused, problem } = useMyWave({ watch: true });
  const preparing = useRecommender((store) => store.preparing === "wave");
  return (
    <WaveProgressStrip
      isPicking={isPicking || preparing}
      pending={pending}
      isPaused={isPaused}
      problem={problem}
      onPress={onPress}
    />
  );
}
