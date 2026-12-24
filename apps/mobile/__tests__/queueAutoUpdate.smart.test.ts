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

import { queryClient } from "@/config/queryClient";
import { refreshSmartPlaylistQueue } from "@/services/queueAutoUpdate/smartPlaylist";
import { useHiddenTracksBase } from "@/stores/hiddenTracks";
import useQueue, { type QueueTrack } from "@/stores/queue";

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
  await refreshSmartPlaylistQueue();
  expect(ids()).toEqual(["a", "b", "mine", "new", "d"]);
  expect(useQueue.getState().getCurrent()?.id).toBe("b");
  expect(queryClient.setQueryData).toHaveBeenCalledWith(
    ["playlist", "p"],
    expect.anything(),
  );
});

test("does not bring back a track removed from the queue by hand", async () => {
  start(["a", "b", "c", "d"]);
  serve(["a", "b", "c", "d"]);
  await refreshSmartPlaylistQueue();
  useQueue.getState().removeByIds(["c"]);
  serve(["a", "b", "c", "d", "e"]);
  await refreshSmartPlaylistQueue();
  expect(ids()).toEqual(["a", "b", "d", "e"]);
});

test("does not bring back played tracks the queue already dropped", async () => {
  useQueue.setState({ removePlayed: true });
  start(["a", "b", "c"]);
  serve(["a", "b", "c"]);
  await refreshSmartPlaylistQueue();
  useQueue.getState().next();
  await refreshSmartPlaylistQueue();
  expect(ids()).toEqual(["b", "c"]);
});

test("takes back a track that left the playlist and returned", async () => {
  start(["a", "b", "c"]);
  serve(["a", "c"]);
  await refreshSmartPlaylistQueue();
  expect(ids()).toEqual(["a", "c"]);
  serve(["a", "b", "c"]);
  await refreshSmartPlaylistQueue();
  expect(ids()).toEqual(["a", "b", "c"]);
});

test("keeps a hand-made order", async () => {
  start(["a", "b", "c", "d"]);
  serve(["a", "b", "c", "d"]);
  await refreshSmartPlaylistQueue();
  useQueue.getState().move(3, 1);
  serve(["new", "a", "b", "c", "d"]);
  await refreshSmartPlaylistQueue();
  await refreshSmartPlaylistQueue();
  expect(ids()).toEqual(["a", "d", "b", "c", "new"]);
});

test("keeps the shuffled order", async () => {
  start(["a", "b", "c", "d", "e"], 0, true);
  const before = ids();
  serve(["a", "b", "c", "d", "e", "new"]);
  await refreshSmartPlaylistQueue();
  expect(ids().filter((id) => id !== "new")).toEqual(before);
  expect(ids()).toContain("new");
});

test("leaves out hidden tracks and keeps the ones the app picked", async () => {
  start(["a", "b"]);
  useQueue.getState().enqueueEnd(track("auto", { autoQueued: true }));
  useHiddenTracksBase.getState().hideTrack("h", {});
  serve(["a", "b", "h", "n"]);
  await refreshSmartPlaylistQueue();
  expect(ids()).toEqual(["a", "b", "n", "auto"]);
});

test("does not touch the queue array when nothing changed", async () => {
  start(["a", "b", "c"]);
  serve(["a", "b", "c"]);
  const before = useQueue.getState().queue;
  await refreshSmartPlaylistQueue();
  expect(useQueue.getState().queue).toBe(before);
});

test("leaves an ordinary playlist alone and asks about it once", async () => {
  start(["a", "b", "c"]);
  serve(["x"], {});
  await refreshSmartPlaylistQueue();
  await refreshSmartPlaylistQueue();
  expect(ids()).toEqual(["a", "b", "c"]);
  expect(mockGetPlaylist).toHaveBeenCalledTimes(1);
});

test("recognises a smart playlist by its rules on older servers", async () => {
  start(["a", "b"]);
  serve(["a", "n"], {});
  mockGetSmartPlaylist.mockResolvedValue({ id: "p", rules: { all: [] } });
  await refreshSmartPlaylistQueue();
  expect(ids()).toEqual(["a", "n"]);
});

test("changes nothing offline, on an error, or when another list took over", async () => {
  start(["a", "b"]);
  mockOnline = false;
  await refreshSmartPlaylistQueue();
  expect(mockGetPlaylist).not.toHaveBeenCalled();
  mockOnline = true;
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  mockGetPlaylist.mockRejectedValueOnce(new Error("boom"));
  await refreshSmartPlaylistQueue();
  expect(ids()).toEqual(["a", "b"]);
  error.mockRestore();

  serve(["z"]);
  const refresh = refreshSmartPlaylistQueue();
  useQueue.getState().playNow([track("q")], 0, null);
  await refresh;
  expect(ids()).toEqual(["q"]);
});
