import {
  getPlaybackSnapshot,
  subscribePlaybackState,
} from "@/hooks/player/playbackSnapshot";
import {
  type BackgroundTimer,
  clearBackgroundTimer,
  setBackgroundTimeout,
} from "@/services/backgroundTimer";
import {
  getIsEffectivelyOnline,
  subscribeEffectiveOnline,
} from "@/services/network";
import { refreshPlaylistQueue } from "@/services/queueAutoUpdate/smartPlaylist";
import {
  continueRestart,
  followPlayingRequestWave,
} from "@/services/recommender/playWave";
import { topUpQueue } from "@/services/recommender/topUp";
import useQueue from "@/stores/queue";
import { logError } from "@/utils/log";

// Lets a run of skips pass before the server is asked anything.
const SETTLE_MS = 1_500;

function startedTrackKey(): string | null {
  const { source, getCurrent } = useQueue.getState();
  const current = getCurrent();
  if (!current || (source?.type !== "playlist" && source?.type !== "wave")) {
    return null;
  }
  return `${source.id}:${current.id}`;
}

// Updates the queue each time a track of a playlist starts playing: a smart
// playlist is read again, one the recommendation service looks after is topped
// up near its end, and so is a requested wave. Wired from index.js, since playback goes on with no UI.
export function startQueueAutoUpdate(): () => void {
  let handledKey: string | null = null;
  let timer: BackgroundTimer | null = null;
  let running = false;

  // A queue restored at launch or changed while paused waits for playback.
  const due = () => {
    const key = startedTrackKey();
    if (key == null) handledKey = null;
    return key !== handledKey && getPlaybackSnapshot().playing;
  };

  const run = async () => {
    timer = null;
    if (running || !due()) return;
    handledKey = startedTrackKey();
    if (useQueue.getState().source?.type === "wave") {
      followPlayingRequestWave();
      return;
    }
    running = true;
    try {
      await refreshPlaylistQueue();
    } catch (error) {
      logError("[queue] auto update failed:", error);
    } finally {
      running = false;
    }
    if (!continueRestart()) {
      topUpQueue().catch((error) =>
        logError("[recommender] top up failed:", error),
      );
    }
    schedule();
  };

  const schedule = () => {
    clearBackgroundTimer(timer);
    timer = due() ? setBackgroundTimeout(() => void run(), SETTLE_MS) : null;
  };

  const unsubscribeQueue = useQueue.subscribe((next, prev) => {
    if (
      next.currentIndex !== prev.currentIndex ||
      next.queue !== prev.queue ||
      next.source !== prev.source
    ) {
      schedule();
    }
  });
  const unsubscribePlayback = subscribePlaybackState(schedule);
  // What was missed while the server couldn't be reached is caught up on.
  const unsubscribeOnline = subscribeEffectiveOnline(() => {
    if (!getIsEffectivelyOnline()) return;
    handledKey = null;
    schedule();
  });

  return () => {
    clearBackgroundTimer(timer);
    unsubscribeQueue();
    unsubscribePlayback();
    unsubscribeOnline();
  };
}
