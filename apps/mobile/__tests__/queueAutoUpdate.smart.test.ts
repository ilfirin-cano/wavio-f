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
  queryClient: { setQueryData: jest.fn() },
}));
let mockOnline = true;
jest.mock("@/services/network", () => ({
  getIsEffectivelyOnline: () => mockOnline,
}));
const mockGetPlaylist = jest.fn();
jest.mock("@/services/backend/playlists", () => ({
  getPlaylist: (id: string) => mockGetPlaylist(id),
}));
const mockGetSmartPlaylist = jest.fn();
jest.mock("@/services/navidrome/smartPlaylists", () => ({
  getSmartPlaylist: (id: string) => mockGetSmartPlaylist(id),
}));
jest.mock("@/utils/childToTrack", () => ({
  childToTrack: (song: { id: string }) => ({ id: song.id, url: song.id }),
}));

const mockReorder = jest.fn(async (..._: unknown[]) => ({ changed: true }));
jest.mock("@/services/recommender", () => ({
  reorderWave: (...args: unknown[]) => mockReorder(...args),
}));

import { queryClient } from "@/config/queryClient";
import { refreshPlaylistQueue } from "@/services/queueAutoUpdate/smartPlaylist";
import { useHiddenTracksBase } from "@/stores/hiddenTracks";
import useQueue, { type QueueTrack } from "@/stores/queue";
import { useRecommenderBase } from "@/stores/recommender";

const track = (id: string, extra: Partial<QueueTrack> = {}) =>
  ({ id, url: id, ...extra }) as QueueTrack;
const ids = () => useQueue.getState().queue.map((t) => t.id);
const serve = (songs: string[], extra = { validUntil: "soon" } as object) =>
  mockGetPlaylist.mockResolvedValue({
    playlist: {
      id: "p",
      name: "P",
      entry: songs.map((id) => ({ id })),
      ...extra,
    },
  });
const start = (songs: string[], index = 0, shuffle = false) =>
  useQueue.getState().playNow(
    songs.map((id) => track(id)),
    index,
    { type: "playlist", id: "p", name: "P" },
    shuffle,
  );

beforeEach(() => {
  jest.clearAllMocks();
  useRecommenderBase.getState().__reset();
  mockOnline = true;
  mockGetSmartPlaylist.mockResolvedValue({ id: "p" });
  useQueue.getState().clearQueue();
  useQueue.setState({ removePlayed: false, repeatMode: "off" });
  useHiddenTracksBase.getState().clearAll();
});

test("replaces what is upcoming and keeps history, current and hand-queued", async () => {
  start(["a", "b", "c", "d"], 1);
  useQueue.getState().addToQueue(track("mine"));
  serve(["new", "d", "a"]);
  await refreshPlaylistQueue();
  expect(ids()).toEqual(["a", "b", "mine", "new", "d"]);
  expect(useQueue.getState().getCurrent()?.id).toBe("b");
  expect(queryClient.setQueryData).toHaveBeenCalledWith(
    ["playlist", "p"],
    expect.anything(),
  );
});

test("a wave being started over keeps its queue while the playlist is empty", async () => {
  useRecommenderBase.setState({
    isConnected: true,
    linkedPlaylists: { p: "wave" },
    restart: { playlistId: "p", request: "r", portionId: "", at: 0 },
  });
  start(["a", "b"]);
  serve([]);
  await refreshPlaylistQueue();
  expect(ids()).toEqual(["a", "b"]);
  useRecommenderBase.getState().setRestart(null);
  await refreshPlaylistQueue();
  expect(ids()).toEqual(["a"]);
});

test("does not bring back a track removed from the queue by hand", async () => {
  start(["a", "b", "c", "d"]);
  serve(["a", "b", "c", "d"]);
  await refreshPlaylistQueue();
  useQueue.getState().removeByIds(["c"]);
  serve(["a", "b", "c", "d", "e"]);
  await refreshPlaylistQueue();
  expect(ids()).toEqual(["a", "b", "d", "e"]);
});

test("does not bring back played tracks the queue already dropped", async () => {
  useQueue.setState({ removePlayed: true });
  start(["a", "b", "c"]);
  serve(["a", "b", "c"]);
  await refreshPlaylistQueue();
  useQueue.getState().next();
  await refreshPlaylistQueue();
  expect(ids()).toEqual(["b", "c"]);
});

test("takes back a track that left the playlist and returned", async () => {
  start(["a", "b", "c"]);
  serve(["a", "c"]);
  await refreshPlaylistQueue();
  expect(ids()).toEqual(["a", "c"]);
  serve(["a", "b", "c"]);
  await refreshPlaylistQueue();
  expect(ids()).toEqual(["a", "b", "c"]);
});

test("keeps a hand-made order", async () => {
  start(["a", "b", "c", "d"]);
  serve(["a", "b", "c", "d"]);
  await refreshPlaylistQueue();
  useQueue.getState().move(3, 1);
  serve(["new", "a", "b", "c", "d"]);
  await refreshPlaylistQueue();
  await refreshPlaylistQueue();
  expect(ids()).toEqual(["a", "d", "b", "c", "new"]);
});

test("keeps the shuffled order", async () => {
  start(["a", "b", "c", "d", "e"], 0, true);
  const before = ids();
  serve(["a", "b", "c", "d", "e", "new"]);
  await refreshPlaylistQueue();
  expect(ids().filter((id) => id !== "new")).toEqual(before);
  expect(ids()).toContain("new");
});

test("leaves out hidden tracks and keeps the ones the app picked", async () => {
  start(["a", "b"]);
  useQueue.getState().enqueueEnd(track("auto", { autoQueued: true }));
  useHiddenTracksBase.getState().hideTrack("h", {});
  serve(["a", "b", "h", "n"]);
  await refreshPlaylistQueue();
  expect(ids()).toEqual(["a", "b", "n", "auto"]);
});

test("a wave's track queued ahead of its playlist stays in front of newer ones", async () => {
  start(["a", "b"]);
  useRecommenderBase.setState({
    isConnected: true,
    linkedPlaylists: { p: "wave" },
  });
  useQueue.getState().enqueueEnd(track("x", { autoQueued: true }));
  serve(["a", "b"], {});
  await refreshPlaylistQueue();
  expect(ids()).toEqual(["a", "b", "x"]);
  serve(["a", "b", "x", "y"], {});
  await refreshPlaylistQueue();
  serve(["a", "b", "x", "y", "z"], {});
  await refreshPlaylistQueue();
  expect(ids()).toEqual(["a", "b", "x", "y", "z"]);
});

test("does not touch the queue array when nothing changed", async () => {
  start(["a", "b", "c"]);
  serve(["a", "b", "c"]);
  const before = useQueue.getState().queue;
  await refreshPlaylistQueue();
  expect(useQueue.getState().queue).toBe(before);
});

test("leaves an ordinary playlist alone and asks about it once", async () => {
  start(["a", "b", "c"]);
  serve(["x"], {});
  await refreshPlaylistQueue();
  await refreshPlaylistQueue();
  expect(ids()).toEqual(["a", "b", "c"]);
  expect(mockGetPlaylist).toHaveBeenCalledTimes(1);
});

test("recognises a smart playlist by its rules on older servers", async () => {
  start(["a", "b"]);
  serve(["a", "n"], {});
  mockGetSmartPlaylist.mockResolvedValue({ id: "p", rules: { all: [] } });
  await refreshPlaylistQueue();
  expect(ids()).toEqual(["a", "n"]);
});

test("changes nothing offline, on an error, or when another list took over", async () => {
  start(["a", "b"]);
  mockOnline = false;
  await refreshPlaylistQueue();
  expect(mockGetPlaylist).not.toHaveBeenCalled();
  mockOnline = true;
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  mockGetPlaylist.mockRejectedValueOnce(new Error("boom"));
  await refreshPlaylistQueue();
  expect(ids()).toEqual(["a", "b"]);
  error.mockRestore();

  serve(["z"]);
  const refresh = refreshPlaylistQueue();
  useQueue.getState().playNow([track("q")], 0, null);
  await refresh;
  expect(ids()).toEqual(["q"]);
});

test("follows an ordinary playlist the service tops up, at every start", async () => {
  start(["a", "b", "c"], 2);
  useRecommenderBase.setState({
    isConnected: true,
    linkedPlaylists: { p: "wave" },
  });
  serve(["a", "b", "c"], {});
  await expect(refreshPlaylistQueue()).resolves.toBe(false);
  serve(["a", "b", "c", "n1", "n2"], {});
  await expect(refreshPlaylistQueue()).resolves.toBe(true);
  expect(ids()).toEqual(["a", "b", "c", "n1", "n2"]);
  expect(queryClient.setQueryData).toHaveBeenCalledTimes(2);
});

describe("the service's own wave", () => {
  const WAVE = { name: "Моя волна" };
  const restart = () => {
    // As after a restart: another list takes the session, then the queue is
    // there again under a source that was read back from the disk.
    const { queue, currentIndex, source } = useQueue.getState();
    useQueue.getState().clearQueue();
    return refreshPlaylistQueue().then(() =>
      useQueue
        .getState()
        .setQueue(queue, currentIndex, source && { ...source }),
    );
  };
  beforeEach(() => {
    useRecommenderBase.setState({
      isConnected: true,
      linkedPlaylists: { p: "wave" },
    });
  });

  test("keeps a hand-made order after a restart and tells the service", async () => {
    start(["a", "b", "c", "d"]);
    serve(["a", "b", "c", "d"], WAVE);
    await refreshPlaylistQueue();
    expect(mockReorder).not.toHaveBeenCalled();
    useQueue.getState().move(3, 1);
    await restart();
    serve(["a", "b", "c", "d", "new"], WAVE);
    await refreshPlaylistQueue();
    expect(ids()).toEqual(["a", "d", "b", "c", "new"]);
    expect(mockReorder).toHaveBeenCalledWith("mine", [
      "a",
      "d",
      "b",
      "c",
      "new",
    ]);
    await refreshPlaylistQueue();
    expect(mockReorder).toHaveBeenCalledTimes(1);
  });

  test("a track taken out by hand stays out after a restart", async () => {
    start(["a", "b", "c"]);
    serve(["a", "b", "c"], WAVE);
    await refreshPlaylistQueue();
    useQueue.getState().removeByIds(["b"]);
    await restart();
    await refreshPlaylistQueue();
    expect(ids()).toEqual(["a", "c"]);
  });

  test("a track queued before it was listed is no reorder by hand", async () => {
    start(["a", "b"]);
    useQueue.getState().enqueueEnd(track("y", { autoQueued: true }));
    serve(["a", "b", "x", "y"], WAVE);
    await refreshPlaylistQueue();
    expect(ids()).toEqual(["a", "b", "x", "y"]);
    expect(mockReorder).not.toHaveBeenCalled();
  });

  test("songs that filled in without a connection are not part of it", async () => {
    start(["a", "b"]);
    useQueue
      .getState()
      .enqueueEnd(track("c", { autoQueued: true, offlineReserve: "favorite" }));
    serve(["a", "b"], WAVE);
    await refreshPlaylistQueue();
    expect(ids()).toEqual(["a", "b", "c"]);
    useQueue.getState().removeByIds(["c"]);
    serve(["a", "b", "c"], WAVE);
    await refreshPlaylistQueue();
    expect(ids()).toEqual(["a", "b", "c"]);
    expect(mockReorder).not.toHaveBeenCalled();
  });
});
