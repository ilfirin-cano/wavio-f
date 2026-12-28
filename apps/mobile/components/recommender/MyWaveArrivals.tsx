import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import EmptyDisplay from "@/components/EmptyDisplay";
import PendingTrack from "@/components/recommender/PendingTrack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useMyWave } from "@/hooks/useMyWave";
import useRecommender from "@/stores/recommender";

type MyWaveArrivalsProps = { playlistId: string; isEmpty: boolean };

// What has been picked for the listener's own wave and isn't in its playlist on
// the music server yet, shown below the tracks that are.
export default function MyWaveArrivals({
  playlistId,
  isEmpty,
}: MyWaveArrivalsProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { pending, readyCount, isPicking } = useMyWave({ watch: true });
  const isOwed = useRecommender(
    ({ restart, preparing }) =>
      restart?.playlistId === playlistId &&
      !restart.portionId &&
      preparing !== "wave",
  );
  const preparing = useRecommender((store) => store.preparing === "wave");

  // A track that has landed, or a wave that was emptied, is in the playlist by
  // now.
  const seen = useRef(readyCount);
  useEffect(() => {
    if (seen.current === readyCount) return;
    seen.current = readyCount;
    void queryClient.invalidateQueries({ queryKey: ["playlist", playlistId] });
  }, [readyCount, playlistId, queryClient]);

  const busy = isPicking || preparing;
  if (pending.length === 0 && !busy && !isOwed) {
    return isEmpty ? <EmptyDisplay /> : null;
  }
  return (
    <VStack>
      <Text className="text-primary-100 px-6 mt-6">
        {isOwed
          ? t("app.wave.restartOwed")
          : pending.length > 0
            ? t("app.wave.onTheWay", { count: pending.length })
            : t("app.wave.preparing")}
      </Text>
      {pending.map((item, index) => (
        <PendingTrack
          key={`${item.artist}-${item.title}`}
          item={item}
          first={index === 0}
        />
      ))}
    </VStack>
  );
}
