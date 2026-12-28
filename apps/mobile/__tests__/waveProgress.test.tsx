jest.mock("@/services/recommender", () => ({
  fetchMyWave: jest.fn(),
  fetchWave: jest.fn(),
}));
jest.mock("@/services/backend/browsing", () => ({
  getSong: async (id: string) => ({ song: { id } }),
}));
jest.mock("@/config/queryClient", () => ({ queryClient: {} }));
jest.mock("@/services/backgroundTimer", () => ({ backgroundSleep: jest.fn() }));
jest.mock("@/stores/recommender", () => ({
  __esModule: true,
  default: (select: (state: object) => unknown) =>
    select({
      isConnected: true,
      preparing: null,
      requestWave: { portionId: "r", kind: "track", label: "x" },
    }),
}));
let mockFocused = true;
jest.mock("expo-router", () => ({ useIsFocused: () => mockFocused }));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: { count?: number; reason?: string }) =>
      [key.split(".").pop(), values?.count, values?.reason]
        .filter((part) => part != null)
        .join(" "),
  }),
}));
jest.mock("uniwind", () => ({
  Uniwind: { getCSSVariable: (names: string[]) => names.map(() => "#fff") },
}));
jest.mock("@/components/FadeOutScaleDown", () => ({
  __esModule: true,
  default: require("react-native").Pressable,
}));
for (const name of ["box", "hstack", "text"]) {
  jest.doMock(`@/components/ui/${name}`, () => {
    const { Text, View } = require("react-native");
    return { Box: View, HStack: View, Text };
  });
}
jest.mock("lucide-react-native/icons/circle-alert", () => () => null);
jest.mock("@/hooks/useScreenBottomPadding", () => ({
  useScreenBottomPadding: () => 100,
}));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { useRequestWave } from "@/hooks/useRequestWave";
import { fetchMyWave, fetchWave } from "@/services/recommender";

const MyWaveProgress = require("@/components/recommender/MyWaveProgress")
  .default as (props: { onPress: () => void }) => ReactElement;

const idle = {
  portion: null,
  picking: false,
  paused: false,
  problem: null,
  tracks: [],
  pending: [] as object[],
};
const tracks = (...states: string[]) =>
  states.map((state, index) => ({ artist: "A", title: `T${index}`, state }));
const mine = fetchMyWave as jest.Mock;

let client: QueryClient;
let view: ReactTestRenderer;
const show = (node: ReactElement) =>
  act(async () => {
    view = create(
      <QueryClientProvider client={client}>{node}</QueryClientProvider>,
    );
  });
const wait = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const text = () =>
  view.root.findAllByType(Text).map(({ props }) => props.children)[0];

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockFocused = true;
  client = new QueryClient();
});
afterEach(() => {
  act(() => view.unmount());
  client.clear();
  jest.useRealTimers();
});

test("an order the service makes by itself shows up on an open screen", async () => {
  mine.mockResolvedValue(idle);
  await show(<MyWaveProgress onPress={() => {}} />);
  await wait(1_000);
  expect(text()).toBeUndefined();
  mine.mockResolvedValue({ ...idle, picking: true });
  await wait(10_000);
  expect(text()).toBe("preparing");
  mine.mockResolvedValue({
    ...idle,
    pending: tracks("waiting", "searching", "downloading"),
  });
  await wait(5_000);
  expect(text()).toBe("onTheWay 3, downloading 1");
  mine.mockResolvedValue(idle);
  await wait(5_000);
  expect(text()).toBeUndefined();
});

test("a screen that isn't looked at doesn't ask about an idle wave", async () => {
  mockFocused = false;
  mine.mockResolvedValue(idle);
  await show(<MyWaveProgress onPress={() => {}} />);
  await wait(60_000);
  expect(mine).toHaveBeenCalledTimes(1);
});

test("tells why nothing moves", async () => {
  mine.mockResolvedValue({
    ...idle,
    problem: "no slskd",
    pending: tracks("waiting"),
  });
  await show(<MyWaveProgress onPress={() => {}} />);
  await wait(1_000);
  expect(text()).toBe("stuck no slskd");
  mine.mockResolvedValue({
    ...idle,
    paused: true,
    pending: tracks("waiting"),
  });
  await wait(5_000);
  expect(text()).toBe("stuck paused");
});

test("the tracks of a requested wave are listed as they arrive", async () => {
  const item = (position: number, added: number) => ({
    position,
    state: "ready",
    navidrome_id: `s${position}`,
    added,
  });
  (fetchWave as jest.Mock).mockResolvedValue({
    picking: false,
    done: true,
    items: [item(1, 30), item(2, 10), item(3, 20)],
  });
  const Songs = () => (
    <Text>
      {useRequestWave()
        .songs.map(({ id }) => id)
        .join(" ")}
    </Text>
  );
  await show(<Songs />);
  await wait(1_000);
  expect(text()).toBe("s2 s3 s1");
});
