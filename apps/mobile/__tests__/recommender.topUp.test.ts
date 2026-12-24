jest.mock("@/config/storage", () => {
  const make = () => ({
    setItem: () => {},
    getItem: () => null,
    removeItem: () => {},
  });
  return {
    storage: { set: () => {}, getString: () => null, remove: () => {} },
    zustandStorage: make(),
    createDynamicScopedStorage: () => make(),
  };
});
jest.mock("@/stores/auth", () => ({
  currentAuthScope: () => "scope",
  useAuthBase: { getState: () => ({ serverType: "navidrome" }) },
}));
jest.mock("@/config/queryClient", () => ({
  queryClient: { invalidateQueries: jest.fn(async () => {}) },
}));
jest.mock("@/services/network", () => ({ getIsEffectivelyOnline: () => true }));
jest.mock("@/services/notFound", () => ({
  isNotFoundError: (error: Error) => error.message === "gone",
}));
const mockGetSong = jest.fn();
jest.mock("@/services/backend/browsing", () => ({
  getSong: (id: string) => mockGetSong(id),
}));
jest.mock("@/utils/childToTrack", () => ({
  childToTrack: (song: { id: string }) => ({ id: song.id, url: song.id }),
}));
jest.mock("@/services/recommender", () => ({
  orderWave: jest.fn(),
  fetchWave: jest.fn(),
}));
let mockOnSleep: () => void = () => {};
jest.mock("@/services/backgroundTimer", () => ({
  backgroundSleep: async () => mockOnSleep(),
}));

import {
  feedExpectsTracks,
  feedOwnsQueue,
  onQueueFeedSettled,
} from "@/services/playback/queueFeed";
import { fetchWave, orderWave } from "@/services/recommender";
import { topUpQueue } from "@/services/recommender/topUp";
import useQueue, { type QueueTrack } from "@/stores/queue";
import { useRecommenderBase } from "@/stores/recommender";

const order = orderWave as jest.Mock;
const fetchPortion = fetchWave as jest.Mock;
const ids = () => useQueue.getState().queue.map((t) => t.id);
const start = (count: number, id = "wave") =>
  useQueue.getState().playNow(
    Array.from(
      { length: count },
      (_, i) => ({ id: `t${i}`, url: "" }) as QueueTrack,
    ),
    0,
    { type: "playlist", id, name: id },
    false,
  );
const portion = (
  items: Record<number, string | null>,
  extra: Record<string, unknown> = {},
) => ({
  id: "p1",
  picking: false,
  done: false,
  paused: false,
  items: Object.entries(items).map(([position, songId]) => ({
    position: Number(position),
    state: songId ? "ready" : "downloading",
    navidrome_id: songId,
  })),
  ...extra,
});

beforeEach(() => {
  jest.resetAllMocks();
  mockOnSleep = () => {};
  mockGetSong.mockImplementation(async (id: string) => ({ song: { id } }));
  order.mockResolvedValue({ id: "p1", started: true });
  useRecommenderBase.getState().__reset();
  useRecommenderBase.setState({
    serverUrl: "http://service",
    apiKey: "k",
    isConnected: true,
    linkedPlaylists: { wave: "wave" },
  });
});

test("orders 15 known tracks from all sources with fewer than five left", async () => {
  fetchPortion.mockResolvedValue(portion({ 1: "n1" }, { done: true }));
  start(5);
  await topUpQueue();
  expect(order).toHaveBeenCalledWith({
    limit: 15,
    level: "known",
    source: "all",
  });
  expect(ids()).toEqual(["t0", "t1", "t2", "t3", "t4", "n1"]);
  expect(useQueue.getState().queue[5].autoQueued).toBe(true);
  expect(useRecommenderBase.getState().openPortions).toEqual({});
});

test("orders nothing with five left, for an unlinked playlist, or disconnected", async () => {
  start(6);
  await topUpQueue();
  start(2, "ordinary");
  await topUpQueue();
  useRecommenderBase.setState({ isConnected: false });
  start(2);
  await topUpQueue();
  expect(order).not.toHaveBeenCalled();
});

test("queues each track once as it gets ready, in the order they arrive", async () => {
  fetchPortion
    .mockResolvedValueOnce(portion({ 1: null, 2: "n2", 3: null }))
    .mockResolvedValueOnce(portion({ 1: null, 2: "n2", 3: "t1" }))
    .mockResolvedValueOnce(
      portion({ 1: "n1", 2: "n2", 3: "t1" }, { done: true }),
    );
  start(2);
  await topUpQueue();
  expect(ids()).toEqual(["t0", "t1", "n2", "n1"]);
  expect(mockGetSong).toHaveBeenCalledTimes(3);
});

test("does not order again while a portion is on its way", async () => {
  fetchPortion
    .mockResolvedValueOnce(portion({ 1: null }))
    .mockResolvedValue(portion({ 1: "n1", 2: "n2", 3: "n3" }, { done: true }));
  start(4);
  const first = topUpQueue();
  await topUpQueue();
  expect(feedExpectsTracks()).toBe(true);
  await first;
  expect(order).toHaveBeenCalledTimes(1);
  expect(feedExpectsTracks()).toBe(false);
  expect(feedOwnsQueue()).toBe(true);
});

test("picks an unfinished portion up after a restart, skipping what it queued", async () => {
  useRecommenderBase.setState({
    openPortions: { wave: { id: "old", handled: [1] } },
  });
  fetchPortion.mockResolvedValue(portion({ 1: "n1", 2: "n2" }, { done: true }));
  start(9);
  await topUpQueue();
  expect(fetchPortion).toHaveBeenCalledWith("old");
  expect(ids().slice(9)).toEqual(["n2"]);
  expect(order).not.toHaveBeenCalled();
});

test("orders a new portion when the service has forgotten the old one", async () => {
  useRecommenderBase.setState({
    openPortions: { wave: { id: "old", handled: [] } },
  });
  fetchPortion
    .mockRejectedValueOnce(
      Object.assign(new Error(), {
        isAxiosError: true,
        response: { status: 404 },
      }),
    )
    .mockResolvedValue(portion({ 1: "n1" }, { done: true }));
  start(2);
  await topUpQueue();
  expect(order).toHaveBeenCalledTimes(1);
  expect(ids()).toEqual(["t0", "t1", "n1"]);
});

test("stops waiting when downloads are paused, without ordering over it", async () => {
  fetchPortion.mockResolvedValue(portion({ 1: null }, { paused: true }));
  start(2);
  await topUpQueue();
  await topUpQueue();
  expect(order).toHaveBeenCalledTimes(1);
  expect(feedExpectsTracks()).toBe(false);
  expect(useRecommenderBase.getState().openPortions.wave?.id).toBe("p1");
});

test("adds nothing to a queue that took over meanwhile", async () => {
  fetchPortion.mockResolvedValueOnce(portion({ 1: null }));
  fetchPortion.mockResolvedValue(portion({ 1: "n1" }, { done: true }));
  mockOnSleep = () => start(3, "ordinary");
  start(2);
  await topUpQueue();
  expect(ids()).toEqual(["t0", "t1", "t2"]);
});

test("retries a track the music server could not be asked about", async () => {
  mockGetSong
    .mockRejectedValueOnce(new Error("network"))
    .mockResolvedValue({ song: { id: "n1" } });
  fetchPortion.mockResolvedValue(portion({ 1: "n1" }, { done: true }));
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  start(2);
  await topUpQueue();
  error.mockRestore();
  expect(ids()).toEqual(["t0", "t1", "n1"]);
});

test("a failed order gives the queue back and ends the wait", async () => {
  const settled = jest.fn();
  onQueueFeedSettled(settled);
  order.mockRejectedValue(new Error("down"));
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  start(2);
  await topUpQueue();
  error.mockRestore();
  expect(settled).toHaveBeenCalled();
  expect(feedOwnsQueue()).toBe(false);
});
