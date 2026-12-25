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
  queryClient: {
    invalidateQueries: jest.fn(async () => {}),
    setQueryData: jest.fn(),
    getQueryData: jest.fn(),
  },
}));
jest.mock("@/services/network", () => ({ getIsEffectivelyOnline: () => true }));
jest.mock("@/services/notFound", () => ({ isNotFoundError: () => false }));
jest.mock("@/services/backend/browsing", () => ({
  getSong: async (id: string) => ({ song: { id } }),
}));
jest.mock("@/services/queueAutoUpdate/smartPlaylist", () => ({
  inPlaylistOrder: (_: string, entries: unknown[]) => entries,
}));
let mockEntries: { id: string; played?: Date }[] = [];
let mockHasPlaylist = true;
jest.mock("@/services/backend/playlists", () => ({
  getPlaylists: async () => ({
    playlists: {
      playlist: mockHasPlaylist ? [{ id: "pl", name: "Моя волна" }] : [],
    },
  }),
  getPlaylist: async () => ({
    playlist: { id: "pl", name: "Моя волна", entry: mockEntries },
  }),
}));
jest.mock("@/utils/childToTrack", () => ({
  childToTrack: (song: { id: string }) => ({ id: song.id, url: song.id }),
}));
jest.mock("@/services/recommender", () => ({
  orderWave: jest.fn(),
  extendWave: jest.fn(),
  fetchWave: jest.fn(),
}));
let mockPlaying = false;
jest.mock("@/hooks/player/playbackSnapshot", () => ({
  getPlaybackSnapshot: () => ({ playing: mockPlaying }),
}));
const mockToggle = jest.fn();
jest.mock("@/services/player", () => ({
  togglePlayPause: () => mockToggle(),
  playTracks: (
    tracks: never[],
    index: number,
    options: { source: never; shuffle: boolean },
  ) => {
    const queue = require("@/stores/queue").default;
    queue.getState().playNow(tracks, index, options.source, options.shuffle);
    mockPlaying = true;
    return true;
  },
}));
let mockOnSleep: () => void = () => {};
jest.mock("@/services/backgroundTimer", () => ({
  backgroundSleep: async () => mockOnSleep(),
}));

import {
  feedExpectsTracks,
  feedOwnsQueue,
} from "@/services/playback/queueFeed";
import { extendWave, fetchWave, orderWave } from "@/services/recommender";
import {
  followPlayingRequestWave,
  keepRequestWaveGoing,
  playMyWave,
  playRequestWave,
  requestSource,
  startRequestWave,
} from "@/services/recommender/playWave";
import { splitWave } from "@/services/recommender/wavePlaylist";
import usePlaybackNotice from "@/stores/playbackNotice";
import useQueue, { type QueueTrack } from "@/stores/queue";
import { useRecommenderBase } from "@/stores/recommender";

const order = orderWave as jest.Mock;
const extend = extendWave as jest.Mock;
const fetchPortion = fetchWave as jest.Mock;
const played = new Date();
const songs = (spec: string) =>
  spec
    .split(" ")
    .map((id) =>
      id.endsWith("+") ? { id: id.slice(0, -1), played } : { id },
    ) as never[];
const queue = () => {
  const { queue: tracks, currentIndex, source } = useQueue.getState();
  return {
    ids: tracks.map(({ id }) => id).join(" "),
    current: currentIndex == null ? null : tracks[currentIndex].id,
    source: source?.name,
  };
};
const portion = (states: Record<string, string>, done = false) => ({
  id: "p1",
  picking: false,
  done,
  paused: false,
  items: Object.entries(states).map(([id, state], index) => ({
    position: index + 1,
    state,
    navidrome_id: state === "ready" ? id : null,
  })),
});
const listenTo = (ids: string) => {
  useQueue
    .getState()
    .playNow(
      songs(ids) as QueueTrack[],
      0,
      { type: "album", id: "al", name: "Album" },
      false,
    );
  mockPlaying = true;
};
const settle = async () => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};
const notice = () => usePlaybackNotice.getState().notice;

beforeEach(async () => {
  jest.resetAllMocks();
  mockOnSleep = () => {};
  mockPlaying = false;
  mockHasPlaylist = true;
  mockEntries = [];
  order.mockResolvedValue({ id: "p1", started: true });
  extend.mockResolvedValue({ id: "p1", started: false });
  useQueue.getState().clearQueue();
  usePlaybackNotice.getState().clear();
  useRecommenderBase.getState().__reset();
  useRecommenderBase.setState({
    serverUrl: "http://service",
    apiKey: "k",
    isConnected: true,
  });
});

test("fresh tracks are the unplayed ones after the last played", () => {
  const ids = (spec: string) => {
    const { heard, fresh } = splitWave(songs(spec));
    return [heard, fresh].map((list) => list.map(({ id }) => id).join(" "));
  };
  expect(ids("a+ b c+ d e")).toEqual(["a b c", "d e"]);
  expect(ids("a b")).toEqual(["", "a b"]);
  expect(ids("a+ b c+")).toEqual(["a c", "b"]);
  expect(ids("a+")).toEqual(["a", ""]);
});

test("plays on from the first track not heard, replacing what plays", async () => {
  mockEntries = songs("a+ b+ c d");
  listenTo("x y");
  await playMyWave();
  expect(queue()).toEqual({
    ids: "a b c d",
    current: "c",
    source: "Моя волна",
  });
  expect(order).not.toHaveBeenCalled();
  expect(useRecommenderBase.getState().linkedPlaylists).toEqual({ pl: "wave" });
});

test("a second press pauses, and one from the launcher doesn't", async () => {
  mockEntries = songs("a b");
  await playMyWave();
  await playMyWave();
  expect(mockToggle).toHaveBeenCalledTimes(1);
  await playMyWave({ toggle: false });
  expect(mockToggle).toHaveBeenCalledTimes(1);
});

test("with nothing left orders tracks and starts with the first one", async () => {
  mockEntries = songs("a+");
  fetchPortion
    .mockResolvedValueOnce(portion({ n1: "downloading" }))
    .mockImplementation(async () => {
      mockEntries = songs("a+ n1");
      return portion({ n1: "ready" });
    });
  await playMyWave();
  expect(notice()).toBe("WAVE_PREPARING");
  expect(useRecommenderBase.getState().preparing).toBe("wave");
  await settle();
  expect(queue()).toMatchObject({ ids: "a n1", current: "n1" });
  expect(useRecommenderBase.getState().preparing).toBeNull();
  expect(useRecommenderBase.getState().openPortions.pl.id).toBe("p1");
});

test("the very first wave waits for its playlist", async () => {
  mockHasPlaylist = false;
  fetchPortion.mockResolvedValue(portion({ n1: "ready", n2: "waiting" }));
  let sleeps = 0;
  mockOnSleep = () => {
    sleeps += 1;
    if (sleeps === 2) {
      mockHasPlaylist = true;
      mockEntries = songs("n1");
      fetchPortion.mockResolvedValue(portion({ n1: "ready", n2: "ready" }));
    }
  };
  await playMyWave();
  await settle();
  expect(queue()).toMatchObject({ current: "n1", source: "Моя волна" });
});

test("says so when the service finds nothing or can't be reached", async () => {
  fetchPortion.mockResolvedValue(portion({ n1: "not_found" }, true));
  await playMyWave();
  await settle();
  expect(notice()).toBe("WAVE_NOTHING_FOUND");
  order.mockRejectedValue(new Error("down"));
  await playMyWave();
  await settle();
  expect(notice()).toBe("WAVE_FAILED");
  useRecommenderBase.setState({ isConnected: false });
  await playMyWave();
  expect(notice()).toBe("WAVE_NOT_CONNECTED");
});

test("a requested wave follows the playing track and what was queued by hand", async () => {
  listenTo("x y z");
  useQueue.getState().addToQueue({ id: "mine", url: "" } as QueueTrack);
  let sleeps = 0;
  mockOnSleep = () => {
    sleeps += 1;
    if (sleeps === 1) expect(feedExpectsTracks()).toBe(true);
  };
  fetchPortion
    .mockResolvedValueOnce(portion({ n1: "downloading", n2: "waiting" }))
    .mockResolvedValueOnce(portion({ n1: "downloading", n2: "ready" }))
    .mockResolvedValueOnce(portion({ n1: "ready", n2: "ready" }, true));
  const about = { kind: "track", artist: "Кино", title: "Группа крови" };
  await startRequestWave(about as never, "Кино — Группа крови");
  expect(order).toHaveBeenCalledWith({
    limit: 15,
    level: "known",
    source: "all",
    about,
  });
  await settle();
  expect(queue()).toEqual({
    ids: "x mine n2 n1",
    current: "x",
    source: "Кино — Группа крови",
  });
  expect(feedExpectsTracks()).toBe(false);
  expect(useRecommenderBase.getState().requestWave).toEqual({
    portionId: "p1",
    kind: "track",
    label: "Кино — Группа крови",
    about,
  });
});

test("a requested wave is there to look at before the service answers", async () => {
  let answer: (value: unknown) => void = () => {};
  order.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  fetchPortion.mockResolvedValue(portion({}, true));
  const about = { kind: "artist", artist: "Кино" } as const;
  const started = startRequestWave(about, "Кино");
  expect(useRecommenderBase.getState()).toMatchObject({
    preparing: "request",
    requestWave: { portionId: "", label: "Кино" },
  });
  answer({ id: "p1", started: true });
  await started;
  expect(useRecommenderBase.getState().requestWave?.portionId).toBe("p1");
  await settle();
});

test("a wave that couldn't be ordered can be ordered again", async () => {
  order.mockRejectedValue(new Error("down"));
  const about = { kind: "artist", artist: "Кино" } as const;
  await startRequestWave(about, "Кино");
  expect(useRecommenderBase.getState()).toMatchObject({
    preparing: null,
    requestWave: { portionId: "", about },
  });
});

test("a track started from the wave's screen gets the later ones behind it", async () => {
  const wave = { portionId: "p1", kind: "artist", label: "Кино" } as const;
  useQueue
    .getState()
    .playNow(songs("n1") as QueueTrack[], 0, requestSource(wave), false);
  mockPlaying = true;
  fetchPortion
    .mockResolvedValueOnce(portion({ n1: "ready", n2: "downloading" }))
    .mockResolvedValueOnce(portion({ n1: "ready", n2: "ready" }, true));
  keepRequestWaveGoing(wave);
  await settle();
  expect(queue()).toEqual({ ids: "n1 n2", current: "n1", source: "Кино" });
  expect(useRecommenderBase.getState().preparing).toBeNull();
});

test("a requested wave leaves music chosen in the meantime alone", async () => {
  listenTo("x");
  mockOnSleep = () => {
    useQueue.getState().playNow(songs("other") as QueueTrack[], 0, {
      type: "album",
      id: "al2",
      name: "Other",
    });
  };
  fetchPortion
    .mockResolvedValueOnce(portion({ n1: "downloading" }))
    .mockResolvedValue(portion({ n1: "ready" }, true));
  await startRequestWave({ kind: "starred" }, "Favorites");
  await settle();
  expect(queue()).toMatchObject({ ids: "other", source: "Other" });
  expect(useRecommenderBase.getState().preparing).toBeNull();
});

test("going back to a requested wave plays it at once", async () => {
  listenTo("x y");
  fetchPortion.mockResolvedValue(portion({ n1: "ready", n2: "ready" }, true));
  playRequestWave({ portionId: "p1", kind: "artist", label: "Кино" });
  await settle();
  expect(queue()).toEqual({ ids: "n1 n2", current: "n1", source: "Кино" });
});

const playWaveFromQueue = (ids: string, queued: number[]) => {
  const wave = { portionId: "p1", kind: "artist", label: "Кино" } as const;
  useRecommenderBase.getState().setRequestWave(wave);
  useRecommenderBase.getState().setRequestProgress({ queued });
  useQueue
    .getState()
    .playNow(songs(ids) as QueueTrack[], 0, requestSource(wave), false);
  mockPlaying = true;
};
const growing = (states: Record<string, string>, done = true) => ({
  ...portion(states, done),
  growing: true,
});

test("a playing requested wave takes in what the service has added", async () => {
  // The listener has taken n2 out of the queue; it stays out.
  playWaveFromQueue("n1 n3 n4 n5 n6 n7", [1, 2, 3, 4, 5, 6, 7]);
  const ready = Object.fromEntries(
    [1, 2, 3, 4, 5, 6, 7].map((n) => [`n${n}`, "ready"]),
  );
  fetchPortion
    .mockResolvedValueOnce(growing({ ...ready, n8: "downloading" }, false))
    .mockResolvedValue(growing({ ...ready, n8: "ready" }));
  followPlayingRequestWave();
  expect(useRecommenderBase.getState().preparing).toBeNull();
  await settle();
  expect(queue().ids).toBe("n1 n3 n4 n5 n6 n7 n8");
  // Enough is left to play, so the service isn't asked again until the next track.
  expect(fetchPortion).toHaveBeenCalledTimes(2);
  expect(feedExpectsTracks()).toBe(false);
  expect(feedOwnsQueue()).toBe(true);
  followPlayingRequestWave();
  await settle();
  expect(fetchPortion).toHaveBeenCalledTimes(3);
});

test("a growing wave about to run out is waited for", async () => {
  playWaveFromQueue("n1", [1]);
  fetchPortion
    .mockResolvedValueOnce(growing({ n1: "ready" }))
    .mockResolvedValueOnce(growing({ n1: "ready", n2: "waiting" }, false))
    .mockResolvedValue(portion({ n1: "ready", n2: "ready" }, true));
  followPlayingRequestWave();
  expect(feedExpectsTracks()).toBe(true);
  await settle();
  expect(queue().ids).toBe("n1 n2");
  expect(feedOwnsQueue()).toBe(false);
});

test("a growing wave is left alone once other music plays", async () => {
  playWaveFromQueue("n1", [1]);
  fetchPortion.mockResolvedValue(growing({ n1: "ready" }));
  mockOnSleep = () => listenTo("x");
  followPlayingRequestWave();
  await settle();
  expect(fetchPortion).toHaveBeenCalledTimes(2);
  expect(queue().ids).toBe("x");
  expect(feedOwnsQueue()).toBe(false);
  followPlayingRequestWave();
  await settle();
  expect(fetchPortion).toHaveBeenCalledTimes(2);
});

test("a track started near the end of the wave orders more of it", async () => {
  playWaveFromQueue("n1", [1]);
  extend.mockResolvedValue({ id: "p1", started: true });
  // The service itself sees no need: it doesn't say the wave grows.
  fetchPortion
    .mockResolvedValueOnce(portion({ n1: "ready" }, true))
    .mockResolvedValueOnce(portion({ n1: "ready", n2: "searching" }))
    .mockResolvedValue(portion({ n1: "ready", n2: "ready" }, true));
  followPlayingRequestWave();
  await settle();
  expect(extend).toHaveBeenCalledTimes(1);
  expect(extend).toHaveBeenCalledWith("p1", undefined);
  expect(queue().ids).toBe("n1 n2");
});

test("a service that can't extend the wave is asked once per track", async () => {
  playWaveFromQueue("n1", [1]);
  extend.mockRejectedValue(new Error("404"));
  const quiet = jest.spyOn(console, "error").mockImplementation(() => {});
  fetchPortion.mockResolvedValue(portion({ n1: "ready" }, true));
  followPlayingRequestWave();
  await settle();
  expect(extend).toHaveBeenCalledTimes(1);
  expect(feedExpectsTracks()).toBe(false);
  quiet.mockRestore();
});
