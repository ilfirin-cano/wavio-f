let mockCached: { playlist: unknown } | undefined;
jest.mock("@/config/queryClient", () => ({
  queryClient: { getQueryData: () => mockCached },
}));
jest.mock("@/stores/auth", () => ({
  currentAuthScope: () => "scope",
  useAuthBase: { getState: () => ({ username: "Ainu" }) },
}));
jest.mock("@/config/storage", () => ({
  createDynamicScopedStorage: () => ({
    setItem: () => {},
    getItem: () => null,
    removeItem: () => {},
  }),
}));
jest.mock("@/services/backend/playlists", () => ({}));
jest.mock("@/services/recommender", () => ({}));
jest.mock("@/services/queueAutoUpdate/smartPlaylist", () => ({}));

import type { Playlist } from "@/services/openSubsonic/types";
import { isOwnServiceSource } from "@/services/recommender/ownPlaylist";
import {
  findWavePlaylist,
  WAVE_NAME,
} from "@/services/recommender/wavePlaylist";
import { useRecommenderBase } from "@/stores/recommender";

const wave = (id: string, owner?: string) =>
  ({ id, owner, name: WAVE_NAME }) as Playlist;

it("opens the listener's own wave when waves of others are listed first", () => {
  const listed = [wave("theirs", "masha"), wave("mine", "ainu")];
  expect(findWavePlaylist(listed, {})?.id).toBe("mine");
  expect(findWavePlaylist([wave("theirs", "masha")], {})).toBeUndefined();
  // A server that names no owner lists only the listener's own.
  expect(findWavePlaylist([wave("only")], {})?.id).toBe("only");
});

it("tells a queue playing someone else's wave from the listener's own", () => {
  const source = { id: "w", name: WAVE_NAME };
  mockCached = { playlist: wave("w", "masha") };
  expect(isOwnServiceSource(source, WAVE_NAME)).toBe(false);
  mockCached = { playlist: wave("w", "ainu") };
  expect(isOwnServiceSource(source, WAVE_NAME)).toBe(true);
  mockCached = undefined;
  expect(isOwnServiceSource(source, WAVE_NAME)).toBe(true);
});

it("drops what another listener had ordered when the key changes", () => {
  const { setConfig, openPortion } = useRecommenderBase.getState();
  setConfig({ serverUrl: "http://s", apiKey: "a" });
  openPortion("pl", "p1");
  setConfig({ serverUrl: "http://s", apiKey: "a" });
  expect(useRecommenderBase.getState().openPortions.pl?.id).toBe("p1");
  setConfig({ serverUrl: "http://s", apiKey: "b" });
  expect(useRecommenderBase.getState().openPortions).toEqual({});
});
