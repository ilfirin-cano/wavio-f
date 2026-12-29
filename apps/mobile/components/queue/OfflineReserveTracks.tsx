import WifiOff from "lucide-react-native/icons/wifi-off";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Uniwind } from "uniwind";
import TrackListItem from "@/components/tracks/TrackListItem";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { VStack } from "@/components/ui/vstack";
import { play } from "@/services/player";
import useQueue from "@/stores/queue";
import { trackToChild } from "@/utils/childToTrack";

// The songs that play in place of this list while there is no connection, shown
// below its own tracks. They are in the queue only.
export default function OfflineReserveTracks() {
  const { t } = useTranslation();
  const [gray] = Uniwind.getCSSVariable(["--color-gray-300"]) as string[];
  const queue = useQueue((store) => store.queue);
  const currentIndex = useQueue((store) => store.currentIndex);
  const rows = useMemo(
    () =>
      queue.flatMap((track, index) =>
        track.offlineReserve && index >= (currentIndex ?? 0)
          ? [{ child: trackToChild(track), kind: track.offlineReserve, index }]
          : [],
      ),
    [queue, currentIndex],
  );
  const handlePress = useCallback((index: number) => {
    useQueue.getState().setCurrentIndex(index);
    play();
  }, []);

  return rows.map(({ child, kind, index }, position) => (
    <VStack key={`${child.id}-${index}`}>
      {kind !== rows[position - 1]?.kind && (
        <HStack className="items-center gap-x-2 px-6 mt-6 mb-4">
          <WifiOff size={16} color={gray} />
          <Heading size="sm" className="text-gray-300 flex-1">
            {t(`app.queue.offlineReserve.${kind}`)}
          </Heading>
        </HStack>
      )}
      <TrackListItem
        track={child}
        index={index}
        onPress={handlePress}
        disableFirstItemMargin
        offlineReserve
        className="px-6"
      />
    </VStack>
  ));
}
