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
const mockPlayback = { playing: false, listeners: new Set<() => void>() };
jest.mock("@/hooks/player/playbackSnapshot", () => ({
  getPlaybackSnapshot: () => ({ playing: mockPlayback.playing }),
  subscribePlaybackState: (cb: () => void) => {
    mockPlayback.listeners.add(cb);
    return () => mockPlayback.listeners.delete(cb);
  },
}));
const mockNetwork = { online: true, listeners: new Set<() => void>() };
jest.mock("@/services/network", () => ({
  getIsEffectivelyOnline: () => mockNetwork.online,
  subscribeEffectiveOnline: (cb: () => void) => {
    mockNetwork.listeners.add(cb);
    return () => mockNetwork.listeners.delete(cb);
  },
}));
const mockCalls: string[] = [];
jest.mock("@/services/queueAutoUpdate/smartPlaylist", () => ({
  refreshPlaylistQueue: async () => {
    mockCalls.push("refresh");
  },
}));
let mockRestarting = false;
jest.mock("@/services/recommender/playWave", () => ({
  continueRestart: () => mockRestarting,
  followPlayingRequestWave: () => {
    mockCalls.push("wave");
  },
}));
jest.mock("@/services/recommender/topUp", () => ({
  topUpQueue: async () => {
    mockCalls.push("topUp");
  },
}));

import { startQueueAutoUpdate } from "@/services/queueAutoUpdate";
import useQueue, { type QueueTrack } from "@/stores/queue";

const setPlaying = (playing: boolean) => {
  mockPlayback.playing = playing;
  for (const listener of mockPlayback.listeners) listener();
};
const start = (type: "playlist" | "album" | "wave") =>
  useQueue.getState().playNow(
    ["a", "b", "c"].map((id) => ({ id, url: id }) as QueueTrack),
    0,
    { type, id: "p", name: "P" },
  );
const settle = () => jest.advanceTimersByTimeAsync(2_000);

let stop: () => void;
beforeEach(() => {
  jest.useFakeTimers();
  mockCalls.length = 0;
  mockPlayback.playing = false;
  useQueue.getState().clearQueue();
  stop = startQueueAutoUpdate();
});
afterEach(() => {
  stop();
  mockRestarting = false;
  jest.useRealTimers();
});

test("runs once per started track, the refresh ahead of the top-up", async () => {
  start("playlist");
  setPlaying(true);
  await settle();
  expect(mockCalls).toEqual(["refresh", "topUp"]);
  setPlaying(false);
  setPlaying(true);
  await settle();
  expect(mockCalls).toHaveLength(2);
  useQueue.getState().next();
  await settle();
  expect(mockCalls).toHaveLength(4);
});

test("catches up as soon as the connection is back", async () => {
  start("playlist");
  setPlaying(true);
  await settle();
  mockCalls.length = 0;
  mockNetwork.online = false;
  for (const listener of mockNetwork.listeners) listener();
  await settle();
  expect(mockCalls).toEqual([]);
  mockNetwork.online = true;
  for (const listener of mockNetwork.listeners) listener();
  await settle();
  expect(mockCalls).toEqual(["refresh", "topUp"]);
});

test("a run of skips counts as one start", async () => {
  start("playlist");
  setPlaying(true);
  useQueue.getState().next();
  useQueue.getState().next();
  await settle();
  expect(mockCalls).toEqual(["refresh", "topUp"]);
});

test("a queue restored at launch waits for playback", async () => {
  start("playlist");
  await settle();
  expect(mockCalls).toEqual([]);
  setPlaying(true);
  await settle();
  expect(mockCalls).toEqual(["refresh", "topUp"]);
});

test("orders nothing else while the wave is being started over", async () => {
  mockRestarting = true;
  start("playlist");
  setPlaying(true);
  await settle();
  expect(mockCalls).toEqual(["refresh"]);
});

test("a requested wave is looked at on every track start", async () => {
  start("wave");
  setPlaying(true);
  await settle();
  useQueue.getState().next();
  await settle();
  expect(mockCalls).toEqual(["wave", "wave"]);
});

test("leaves queues that are not a playlist alone", async () => {
  start("album");
  setPlaying(true);
  await settle();
  expect(mockCalls).toEqual([]);
});
