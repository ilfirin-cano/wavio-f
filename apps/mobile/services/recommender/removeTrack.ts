import { queryClient } from "@/config/queryClient";
import type { PlaylistWithSongs } from "@/services/openSubsonic/types";
import { removeWaveTrack, type ServedWave } from "@/services/recommender";
import { RECOMMENDER_FEEDS } from "@/services/recommender/feeds";
import { MY_WAVE_QUERY_KEY } from "@/services/recommender/myWave";
import {
  isOwnServicePlaylist,
  isOwnServiceSource,
} from "@/services/recommender/ownPlaylist";
import useQueue, {
  manualLaneEnd,
  type QueueSource,
  upcomingIndicesOf,
} from "@/stores/queue";
import { useRecommenderBase } from "@/stores/recommender";

export class NotInWaveError extends Error {
  constructor() {
    super("The track is not in the wave");
    this.name = "NotInWaveError";
  }
}

// The wave the service keeps that a queue plays from, if any.
export function servedWaveOf(source: QueueSource): ServedWave | null {
  const { isConnected, requestWave } = useRecommenderBase.getState();
  if (!isConnected || !source?.id) return null;
  if (source.type === "wave") {
    return source.id === requestWave?.portionId ? "request" : null;
  }
  const isMine =
    source.type === "playlist" &&
    isOwnServiceSource(source, RECOMMENDER_FEEDS.wave.playlistName);
  return isMine ? "mine" : null;
}

function dropFromQueue(wave: ServedWave, songId: string) {
  const { queue, currentIndex, source, removeAtIndices } = useQueue.getState();
  if (servedWaveOf(source) !== wave) return;
  // One queued by hand stays: it isn't there because of the wave.
  const laneEnd = manualLaneEnd(queue, currentIndex);
  removeAtIndices(
    upcomingIndicesOf(queue, currentIndex, songId).filter(
      (index) => index >= laneEnd,
    ),
  );
}

type CachedPlaylist = { playlist?: PlaylistWithSongs };

// Takes a track out of a wave. The service does it, as the music server lets
// nobody edit a playlist it reads from a file; the song itself stays.
export async function removeFromWave(
  wave: ServedWave,
  songId: string,
): Promise<void> {
  const { removed } = await removeWaveTrack(wave, songId);
  if (!removed) throw new NotInWaveError();
  dropFromQueue(wave, songId);
  if (wave === "request") {
    void queryClient.invalidateQueries({
      queryKey: ["recommender", "portion"],
    });
    return;
  }
  // Not read again right away: the music server takes a moment to notice, and
  // would bring the track back meanwhile.
  queryClient.setQueriesData<CachedPlaylist>(
    {
      queryKey: ["playlist"],
      predicate: ({ state }) =>
        isOwnServicePlaylist(
          (state.data as CachedPlaylist | undefined)?.playlist,
          RECOMMENDER_FEEDS.wave.playlistName,
        ),
    },
    (data) =>
      data?.playlist && {
        ...data,
        playlist: {
          ...data.playlist,
          entry: data.playlist.entry?.filter(({ id }) => id !== songId),
        },
      },
  );
  void queryClient.invalidateQueries({ queryKey: MY_WAVE_QUERY_KEY });
}
