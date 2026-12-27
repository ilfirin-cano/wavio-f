const mockFetch = jest.fn();
const mockOrder = jest.fn();
const mockPlay = jest.fn((..._: unknown[]) => true);
const mockAdd = jest.fn();
let mockScope = "a";
let mockPlaying = true;
let mockQueue: Record<string, unknown>;

jest.mock("@/config/queryClient", () => {
  const { QueryClient } = require("@tanstack/react-query");
  return { queryClient: new QueryClient() };
});
jest.mock("@/hooks/player/playbackSnapshot", () => ({
  getPlaybackSnapshot: () => ({ playing: mockPlaying }),
}));
jest.mock("@/services/backend/browsing", () => ({
  getSong: async (id: string) => ({ song: { id } }),
}));
jest.mock("@/services/backgroundTimer", () => ({
  backgroundSleep: () => new Promise((resolve) => setTimeout(resolve, 1)),
}));
jest.mock("@/services/player", () => ({
  playTracks: (...args: unknown[]) => mockPlay(...args),
}));
jest.mock("@/services/recommender", () => ({
  fetchDownloads: () => mockFetch(),
  orderDownload: (...args: unknown[]) => mockOrder(...args),
}));
jest.mock("@/stores/auth", () => ({ currentAuthScope: () => mockScope }));
jest.mock("@/stores/queue", () => ({
  __esModule: true,
  default: { getState: () => mockQueue },
}));
jest.mock("@/utils/childToTrack", () => ({
  childToTrack: (song: unknown) => song,
}));
jest.mock("@/utils/log", () => ({ logError: () => {} }));

import { queryClient } from "@/config/queryClient";
import { downloadAndPlay } from "@/services/recommender/playDownload";
import { useDownloadToPlayBase } from "@/stores/downloadToPlay";

const item = (title: string) => ({
  key: title,
  artist: "Kino",
  title,
  cover: null,
  url: "",
  sources: [],
});
const states = (...entries: [string, string][]) => ({
  items: entries.map(([title, state]) => ({
    key: title,
    state,
    navidrome_id: state === "ready" ? `id-${title}` : null,
  })),
});
const album = { type: "album", id: "1", name: "A" };

beforeEach(() => {
  jest.clearAllMocks();
  mockScope = "a";
  mockPlaying = true;
  mockQueue = {
    queue: [{ id: "x" }, { id: "y" }],
    currentIndex: 0,
    source: album,
    addToQueue: mockAdd,
  };
  mockOrder.mockImplementation(async (_artist: string, title: string) => ({
    item: { key: title, state: "waiting" },
    started: true,
  }));
});

afterEach(() => queryClient.clear());

test("cuts in once downloaded and leaves the queue behind it", async () => {
  mockFetch
    .mockResolvedValueOnce(states(["one", "downloading"]))
    .mockRejectedValueOnce(new Error("blip"))
    .mockResolvedValue(states(["one", "ready"]));
  await downloadAndPlay(item("one"));
  expect(mockOrder).toHaveBeenCalledWith("Kino", "one");
  expect(mockPlay).toHaveBeenCalledTimes(1);
  expect(mockPlay).toHaveBeenCalledWith(
    [{ id: "x" }, { id: "id-one" }, { id: "y" }],
    1,
    { source: album, shuffle: false },
  );
  expect(useDownloadToPlayBase.getState().isWaiting).toBe(false);
});

test("starts from an empty queue", async () => {
  mockQueue = { ...mockQueue, queue: [], currentIndex: null, source: null };
  mockPlaying = false;
  mockFetch.mockResolvedValue(states(["one", "ready"]));
  await downloadAndPlay(item("one"));
  expect(mockPlay).toHaveBeenCalledWith([{ id: "id-one" }]);
});

test("of several, the last one tapped cuts in and the others are queued", async () => {
  mockFetch.mockResolvedValue(states(["one", "ready"], ["two", "ready"]));
  await Promise.all([
    downloadAndPlay(item("one")),
    downloadAndPlay(item("two")),
  ]);
  expect(mockAdd).toHaveBeenCalledWith({ id: "id-one" });
  expect(mockPlay).toHaveBeenCalledTimes(1);
  expect(mockPlay.mock.calls[0][0]).toContainEqual({ id: "id-two" });
});

test("does not cut off music chosen meanwhile", async () => {
  mockFetch.mockImplementation(async () => {
    mockQueue = { ...mockQueue, source: { ...album, id: "2" } };
    return states(["one", "ready"]);
  });
  await downloadAndPlay(item("one"));
  expect(mockPlay).not.toHaveBeenCalled();
  expect(mockAdd).toHaveBeenCalledWith({ id: "id-one" });
});

test("tapped again while on its way, it is ordered and played once", async () => {
  mockFetch
    .mockResolvedValueOnce(states(["one", "searching"]))
    .mockResolvedValue(states(["one", "ready"]));
  const first = downloadAndPlay(item("one"));
  await downloadAndPlay(item("one"));
  await first;
  expect(mockOrder).toHaveBeenCalledTimes(1);
  expect(mockPlay).toHaveBeenCalledTimes(1);
});

test("stops waiting for a track that isn't found, or for another account", async () => {
  mockFetch.mockResolvedValue(states(["one", "not_found"]));
  await downloadAndPlay(item("one"));
  mockFetch.mockImplementation(async () => {
    mockScope = "b";
    return states(["one", "ready"]);
  });
  await downloadAndPlay(item("one"));
  expect(mockPlay).not.toHaveBeenCalled();
  expect(mockAdd).not.toHaveBeenCalled();
});

test("says so when the service refuses the order", async () => {
  mockOrder.mockRejectedValue(
    Object.assign(new Error(), {
      isAxiosError: true,
      response: { status: 400 },
    }),
  );
  await downloadAndPlay(item("one"));
  expect(useDownloadToPlayBase.getState()).toMatchObject({
    isWaiting: false,
    orderFailed: true,
  });
});
