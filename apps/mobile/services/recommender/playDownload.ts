import { queryClient } from "@/config/queryClient";
import { getPlaybackSnapshot } from "@/hooks/player/playbackSnapshot";
import { getSong } from "@/services/backend/browsing";
import { backgroundSleep } from "@/services/backgroundTimer";
import { playTracks } from "@/services/player";
import { fetchDownloads, orderDownload } from "@/services/recommender";
import { placeOrder } from "@/services/recommender/ordering";
import type {
  CatalogItem,
  SingleDownload,
  SingleDownloads,
} from "@/services/recommender/types";
import { currentAuthScope } from "@/stores/auth";
import { useDownloadToPlayBase } from "@/stores/downloadToPlay";
import useQueue, { type QueueSource, type QueueTrack } from "@/stores/queue";
import { childToTrack } from "@/utils/childToTrack";
import { logError } from "@/utils/log";

export const DOWNLOADS_QUERY_KEY = ["recommender", "downloads"];
export const DOWNLOADS_NAME = "Загрузки";

const POLL_MS = 3_000;
const GIVE_UP_AFTER_MS = 60 * 60_000;
// Music that starts by itself long after the tap would only startle.
const START_WITHIN_MS = 10 * 60_000;

type Tap = {
  at: number;
  // The queue it was made over. Another one chosen meanwhile is not cut off.
  from: QueueSource;
};

const taps = new Map<string, Tap>();

export const isOnItsWay = (state: SingleDownload["state"] | undefined) =>
  state === "waiting" ||
  state === "searching" ||
  state === "downloading" ||
  state === "indexing";

const isSameSource = (a: QueueSource, b: QueueSource) =>
  a?.type === b?.type && a?.id === b?.id && a?.name === b?.name;

export async function playSong(songId: string): Promise<boolean> {
  const { song } = await getSong(songId);
  return !!song && playNow(childToTrack(song));
}

// The queue goes on behind the track, so nothing chosen before is lost.
function playNow(track: QueueTrack): boolean {
  const { queue, currentIndex, source } = useQueue.getState();
  const current = currentIndex == null ? undefined : queue[currentIndex];
  if (currentIndex == null || !current || current.isRadio) {
    return playTracks([track]);
  }
  const next = currentIndex + 1;
  return playTracks(
    [...queue.slice(0, next), track, ...queue.slice(next)],
    next,
    { source, shuffle: false },
  );
}

const isShown = (key: string) =>
  useDownloadToPlayBase.getState().item?.key === key;

function bringIn(key: string, { at, from }: Tap, track: QueueTrack) {
  const { source, currentIndex, addToQueue } = useQueue.getState();
  const isTooLate =
    Date.now() - at > START_WITHIN_MS && !getPlaybackSnapshot().playing;
  if (isShown(key) && !isTooLate && isSameSource(source, from)) {
    playNow(track);
  } else if (currentIndex != null) {
    addToQueue(track);
  }
}

const noteDownload = (item: SingleDownload) =>
  queryClient.setQueryData<SingleDownloads>(
    DOWNLOADS_QUERY_KEY,
    (downloads) => ({
      paused: false,
      slskd_error: null,
      navidrome_error: null,
      ...downloads,
      done: false,
      items: [
        item,
        ...(downloads?.items ?? []).filter(({ key }) => key !== item.key),
      ],
    }),
  );

async function follow(key: string, isWanted: () => boolean) {
  const startedAt = Date.now();
  while (isWanted() && Date.now() - startedAt < GIVE_UP_AFTER_MS) {
    try {
      const downloads = await fetchDownloads();
      if (!isWanted()) return;
      queryClient.setQueryData(DOWNLOADS_QUERY_KEY, downloads);
      const download = downloads.items.find((item) => item.key === key);
      if (download?.state === "ready" && download.navidrome_id) {
        const { song } = await getSong(download.navidrome_id);
        const tap = taps.get(key);
        if (song && tap && isWanted()) bringIn(key, tap, childToTrack(song));
        void queryClient.invalidateQueries({ queryKey: ["playlists"] });
        void queryClient.invalidateQueries({ queryKey: ["playlist"] });
        return;
      }
      if (!isOnItsWay(download?.state)) return;
    } catch (error) {
      logError("[recommender] reading the downloads failed:", error);
    }
    await backgroundSleep(POLL_MS);
  }
}

// Downloads a track and plays it the moment it is there. Of several, the last
// one tapped cuts in and the others are queued.
export async function downloadAndPlay(item: CatalogItem) {
  const { key, artist, title } = item;
  useDownloadToPlayBase.setState({
    item,
    isWaiting: true,
    orderFailed: false,
  });
  const isFollowed = taps.has(key);
  taps.set(key, { at: Date.now(), from: useQueue.getState().source });
  if (isFollowed) return;
  const scope = currentAuthScope();
  const isWanted = () => currentAuthScope() === scope;
  try {
    const answer = await placeOrder(async () => {
      const order = await orderDownload(artist, title);
      return { id: order.item.key, download: order.item };
    }, isWanted);
    if (!isWanted()) return;
    // A read that began before the order would put the old list back.
    await queryClient.cancelQueries({ queryKey: DOWNLOADS_QUERY_KEY });
    noteDownload(answer.download);
    await follow(answer.id, isWanted);
  } catch (error) {
    logError("[recommender] ordering a track failed:", error);
    if (isShown(key)) useDownloadToPlayBase.setState({ orderFailed: true });
  } finally {
    taps.delete(key);
    if (isShown(key)) useDownloadToPlayBase.setState({ isWaiting: false });
  }
}
