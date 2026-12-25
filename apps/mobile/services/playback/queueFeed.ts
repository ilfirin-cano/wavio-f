// The seam between the player and whatever tops the playing queue up from
// outside (services/recommender). The player asks the feeds; a feed
// tells the player when the wait at the end of the queue is over.
type QueueFeed = {
  // The feed looks after this queue, so similar tracks stay out of it.
  ownsQueue: () => boolean;
  // Tracks for this queue are on their way.
  isExpectingTracks: () => boolean;
};

const feeds: QueueFeed[] = [];
let settleWait: (() => void) | null = null;

export function registerQueueFeed(next: QueueFeed) {
  feeds.push(next);
}

export const feedOwnsQueue = () => feeds.some((feed) => feed.ownsQueue());
export const feedExpectsTracks = () =>
  feeds.some((feed) => feed.isExpectingTracks());

export function onQueueFeedSettled(handler: () => void) {
  settleWait = handler;
}

// Called after tracks were added, and when no more are coming.
export const notifyQueueFeedSettled = () => settleWait?.();
