// The seam between the player and whatever tops the playing queue up from
// outside (services/recommender/topUp.ts). The player asks the feed; the feed
// tells the player when the wait at the end of the queue is over.
type QueueFeed = {
  // The feed looks after this queue, so similar tracks stay out of it.
  ownsQueue: () => boolean;
  // Tracks for this queue are on their way.
  isExpectingTracks: () => boolean;
};

let feed: QueueFeed | null = null;
let settleWait: (() => void) | null = null;

export function registerQueueFeed(next: QueueFeed) {
  feed = next;
}

export const feedOwnsQueue = () => feed?.ownsQueue() ?? false;
export const feedExpectsTracks = () => feed?.isExpectingTracks() ?? false;

export function onQueueFeedSettled(handler: () => void) {
  settleWait = handler;
}

// Called after tracks were added, and when no more are coming.
export const notifyQueueFeedSettled = () => settleWait?.();
