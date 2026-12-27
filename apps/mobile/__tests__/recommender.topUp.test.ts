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
const mockRefresh = jest.fn();
jest.mock("@/services/queueAutoUpdate/smartPlaylist", () => ({
  refreshPlaylistQueue: () => mockRefresh(),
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
const answered = (status: number) =>
  Object.assign(new Error("answered"), {
    isAxiosError: true,
    response: { status },
  });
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
  mockRefresh.mockResolvedValue(false);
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

test("orders 15 tracks from all sources with fewer than five left", async () => {
  fetchPortion.mockResolvedValue(portion({ 1: "n1" }, { done: true }));
  start(5);
  await topUpQueue();
  expect(order).toHaveBeenCalledWith({
    limit: 15,
    source: "all",
    ahead: 4,
    request: expect.any(String),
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
    .mockResolvedValueOnce(
      portion({ 1: null, 2: null, 3: null, 4: null, 5: null, 6: null }),
    )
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

test("a stopped search ends the wait; the next track start orders again", async () => {
  fetchPortion.mockImplementation(async (id: string) =>
    id === "p1"
      ? states(["searching", "waiting"], { paused: true })
      : states(["not_found"], { done: true }),
  );
  order
    .mockResolvedValueOnce({ id: "p1", started: true })
    .mockResolvedValue({ id: "p2", started: true });
  start(2);
  await topUpQueue();
  expect(order).toHaveBeenCalledTimes(1);
  expect(feedExpectsTracks()).toBe(false);
  expect(useRecommenderBase.getState().openPortions.wave?.id).toBe("p1");
  await topUpQueue();
  expect(order).toHaveBeenCalledTimes(2);
  expect(fetchPortion).toHaveBeenLastCalledWith("p2");
});

test("a stopped search is left alone while enough tracks are ahead", async () => {
  useRecommenderBase.setState({
    openPortions: { wave: { id: "p1", handled: [], orderedAt: 0 } },
  });
  fetchPortion.mockResolvedValue(states(["searching"], { paused: true }));
  start(9);
  await topUpQueue();
  expect(order).not.toHaveBeenCalled();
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
  order.mockRejectedValue(answered(400));
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  start(2);
  await topUpQueue();
  error.mockRestore();
  expect(order).toHaveBeenCalledTimes(1);
  expect(settled).toHaveBeenCalled();
  expect(feedOwnsQueue()).toBe(false);
});

test("an unanswered order is repeated, then kept for the next track", async () => {
  order.mockRejectedValue(new Error("down"));
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  useRecommenderBase.setState({ linkedPlaylists: { silent: "wave" } });
  start(2, "silent");
  await topUpQueue();
  expect(order).toHaveBeenCalledTimes(3);
  expect(feedOwnsQueue()).toBe(true);

  useQueue.setState({ currentIndex: 1 });
  await topUpQueue();
  error.mockRestore();
  expect(order).toHaveBeenCalledTimes(6);
  const requests = order.mock.calls.map(([details]) => details.request);
  expect(new Set(requests).size).toBe(1);
  // Nothing is left to play, so endless playback may take over.
  expect(feedOwnsQueue()).toBe(false);
});

const states = (list: string[], extra: Record<string, unknown> = {}) => ({
  ...portion({}, extra),
  items: list.map((state, index) => ({
    position: index + 1,
    state,
    navidrome_id: null,
  })),
});

test("reads the playlist again as files land, without the service naming them", async () => {
  const settled = jest.fn();
  onQueueFeedSettled(settled);
  mockRefresh.mockImplementation(async () => {
    useQueue.getState().enqueueEnd([{ id: "new", url: "" }]);
    return true;
  });
  fetchPortion
    .mockResolvedValueOnce(states(["searching"]))
    .mockResolvedValueOnce(states(["indexing"]))
    .mockResolvedValueOnce(states(["indexing"]))
    .mockResolvedValue(states(["failed"], { done: true }));
  start(2);
  await topUpQueue();
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  expect(ids()).toEqual(["t0", "t1", "new"]);
  expect(settled).toHaveBeenCalled();
});

const portionsById = (byId: Record<string, unknown>) =>
  fetchPortion.mockImplementation(
    async (id: string) => byId[id] ?? states(["not_found"], { done: true }),
  );
const open = (portion: Record<string, unknown> = {}) =>
  useRecommenderBase.setState({
    openPortions: {
      wave: { id: "p1", handled: [], orderedAt: Date.now(), ...portion },
    },
  });
const many = (count: number, state = "searching") =>
  states(Array(count).fill(state));
// Leaves the playlist on the first pause between polls, which ends the wait.
const leaveOnSleep = () => {
  mockOnSleep = () => start(2, "ordinary");
};

test("one track still being looked for does not hold the next order back", async () => {
  portionsById({ p1: many(1) });
  order.mockResolvedValue({ id: "p2", started: true });
  open();
  start(5);
  await topUpQueue();
  expect(order).toHaveBeenCalledTimes(1);
});

test("downloaded tracks the service can't see on the music server don't count", async () => {
  portionsById({ p1: many(15, "indexing") });
  order.mockResolvedValue({ id: "p2", started: true });
  open();
  start(5);
  await topUpQueue();
  expect(order).toHaveBeenCalledTimes(1);
});

test("a portion on the move holds the next order back, a stuck or slow one does not", async () => {
  portionsById({ p1: many(10) });
  order.mockResolvedValue({ id: "p2", started: true });
  leaveOnSleep();
  open();
  start(2);
  await topUpQueue();
  expect(order).not.toHaveBeenCalled();

  open({ orderedAt: Date.now() - 11 * 60_000 });
  start(2);
  await topUpQueue();
  expect(order).toHaveBeenCalledTimes(1);

  const clock = jest.spyOn(Date, "now");
  let now = 1_000_000_000;
  clock.mockImplementation(() => now);
  mockOnSleep = () => {
    now += 30_000;
  };
  open();
  start(2);
  await topUpQueue();
  clock.mockRestore();
  expect(order).toHaveBeenCalledTimes(2);
});

test("orders stop piling up once too much is unfinished, but not for good", async () => {
  portionsById({ p1: many(4), old1: many(13), old2: many(13) });
  order.mockResolvedValue({ id: "p2", started: true });
  leaveOnSleep();
  const minutesAgo = (minutes: number) => Date.now() - minutes * 60_000;
  open({
    overtaken: [
      { id: "old1", orderedAt: minutesAgo(20) },
      { id: "old2", orderedAt: minutesAgo(10) },
    ],
  });
  start(2);
  await topUpQueue();
  expect(order).not.toHaveBeenCalled();

  open({
    overtaken: [
      { id: "old1", orderedAt: minutesAgo(61) },
      { id: "old2", orderedAt: minutesAgo(10) },
    ],
  });
  start(2);
  await topUpQueue();
  expect(order).toHaveBeenCalledTimes(1);
});

test("remembers the portions a newer order overtook", () => {
  const store = useRecommenderBase.getState();
  store.openPortion("wave", "a");
  store.openPortion("wave", "b");
  store.openPortion("wave", "b");
  expect(
    useRecommenderBase
      .getState()
      .openPortions.wave.overtaken?.map(({ id }) => id),
  ).toEqual(["a"]);
});

test("a finished portion does not wipe the backlog of the ones before it", async () => {
  portionsById({
    p1: states(["not_found"], { done: true }),
    old1: many(15),
    old2: many(15),
    old3: states(["not_found"], { done: true }),
  });
  order.mockResolvedValue({ id: "p2", started: true });
  open({
    overtaken: ["old1", "old2", "old3"].map((id) => ({
      id,
      orderedAt: Date.now(),
    })),
  });
  start(2);
  await topUpQueue();
  await topUpQueue();
  expect(order).not.toHaveBeenCalled();
  const left = () =>
    useRecommenderBase
      .getState()
      .openPortions.wave.overtaken?.map(({ id }) => id);
  expect(left()).toEqual(["old1", "old2"]);

  portionsById({ old1: many(14), old2: many(15) });
  await topUpQueue();
  expect(order).toHaveBeenCalledTimes(1);
  expect(left()).toEqual(["old1", "old2"]);
});
