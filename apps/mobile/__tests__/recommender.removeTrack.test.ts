jest.mock("@/config/storage", () => ({
  createDynamicScopedStorage: () => ({
    setItem: () => {},
    getItem: () => null,
    removeItem: () => {},
  }),
}));
jest.mock("@/stores/auth", () => ({
  currentAuthScope: () => "scope",
  useAuthBase: { getState: () => ({ serverType: "navidrome" }) },
}));
jest.mock("@/services/backgroundTimer", () => ({ backgroundSleep: jest.fn() }));
jest.mock("@/config/queryClient", () => {
  const { QueryClient } = jest.requireActual("@tanstack/react-query");
  return { queryClient: new QueryClient() };
});
let mockRemoved = true;
jest.mock("@/services/recommender", () => ({
  removeWaveTrack: async () => ({ removed: mockRemoved }),
}));

import { queryClient } from "@/config/queryClient";
import { byArrival } from "@/services/recommender/arrivalOrder";
import { removeFromWave } from "@/services/recommender/removeTrack";
import useQueue, { type QueueTrack } from "@/stores/queue";
import { useRecommenderBase } from "@/stores/recommender";

const ids = () => useQueue.getState().queue.map(({ id }) => id);

beforeEach(() => {
  mockRemoved = true;
  useRecommenderBase.setState({ isConnected: true });
  useQueue.getState().playNow(
    ["a", "b", "c"].map((id) => ({ id, url: id }) as QueueTrack),
    0,
    { type: "playlist", id: "p", name: "Моя волна" },
    false,
  );
  queryClient.setQueryData(["playlist", "p"], {
    playlist: { id: "p", name: "Моя волна", entry: [{ id: "a" }, { id: "b" }] },
  });
});
afterEach(() => queryClient.clear());

const listed = () =>
  queryClient
    .getQueryData<{ playlist: { entry: { id: string }[] } }>(["playlist", "p"])
    ?.playlist.entry.map(({ id }) => id);

test("a removed track leaves the queue and the playlist on screen", async () => {
  await removeFromWave("mine", "b");
  expect(ids()).toEqual(["a", "c"]);
  expect(listed()).toEqual(["a"]);
});

test("the track that is playing plays on", async () => {
  await removeFromWave("mine", "a");
  expect(ids()).toEqual(["a", "b", "c"]);
  expect(listed()).toEqual(["b"]);
});

test("nothing changes when the service doesn't know the track", async () => {
  mockRemoved = false;
  await expect(removeFromWave("mine", "b")).rejects.toThrow();
  expect(ids()).toEqual(["a", "b", "c"]);
  expect(listed()).toEqual(["a", "b"]);
});

test("another wave's queue is left alone", async () => {
  await removeFromWave("request", "b");
  expect(ids()).toEqual(["a", "b", "c"]);
});

test("the place in the playlist decides over the time of arrival", () => {
  const item = (id: string, added: number, place?: number) => ({
    id,
    added,
    place,
  });
  const order = (items: ReturnType<typeof item>[]) =>
    byArrival(items).map(({ id }) => id);
  expect(order([item("a", 1, 3), item("b", 2, 1), item("c", 3, 2)])).toEqual([
    "b",
    "c",
    "a",
  ]);
  expect(order([item("a", 2), item("b", 1)])).toEqual(["b", "a"]);
});
