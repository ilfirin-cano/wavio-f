const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockDownload = jest.fn();
let mockOrders = new Map<string, unknown>();
let mockQueue: { currentIndex: number | null; queue: { id: string }[] };

jest.mock("expo-router", () => {
  const router = { replace: mockReplace };
  return { useIsFocused: () => true, useRouter: () => router };
});
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock("uniwind", () => ({
  Uniwind: { getCSSVariable: (names: string[]) => names.map(() => "#fff") },
}));
jest.mock("@/components/FadeOutScaleDown", () => ({
  __esModule: true,
  default: require("react-native").Pressable,
}));
jest.mock("@/components/PlayPauseButton", () => ({
  __esModule: true,
  default: require("react-native").Pressable,
}));
jest.mock("@/components/ImageWithFallback", () => () => null);
for (const name of ["box", "center", "heading", "text"]) {
  jest.doMock(`@/components/ui/${name}`, () => {
    const { Text, View } = require("react-native");
    return { Box: View, Center: View, Heading: Text, Text };
  });
}
for (const name of ["chevron-down", "music"]) {
  jest.doMock(`lucide-react-native/icons/${name}`, () => () => null);
}
jest.mock("@/hooks/useSingleDownloads", () => ({
  useSingleDownloads: () => ({ byKey: mockOrders, slskdError: null }),
  useDownloadNote:
    () =>
    ({ state }: { state: string }) =>
      `note ${state}`,
}));
jest.mock("@/services/recommender/playDownload", () => ({
  isOnItsWay: (state: string) => state === "searching",
  downloadAndPlay: (...args: unknown[]) => mockDownload(...args),
  playSong: jest.fn(),
}));
jest.mock("@/stores/queue", () => ({
  __esModule: true,
  default: (select: (state: unknown) => unknown) => select(mockQueue),
}));
jest.mock("@/utils/log", () => ({ logError: () => {} }));
jest.mock("@/utils/navigation", () => ({ goBackOrHome: () => mockBack() }));

import type { ReactElement } from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useDownloadToPlayBase } from "@/stores/downloadToPlay";

const DownloadingScreen = require("@/components/recommender/DownloadingScreen")
  .default as () => ReactElement;

const item = {
  key: "one",
  artist: "Kino",
  title: "Groza",
  cover: null,
  url: "",
  sources: [],
};
const show = (state?: string, more = {}) => {
  mockOrders = new Map(state ? [["one", { state, ...more }]] : []);
  let view!: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(<DownloadingScreen />);
  });
  return {
    text: JSON.stringify(view.toJSON()),
    byId: (testID: string) =>
      view.root.findAll((node) => node.props.testID === testID)[0],
  };
};

beforeEach(() => {
  jest.clearAllMocks();
  mockQueue = { currentIndex: 0, queue: [{ id: "x" }] };
  useDownloadToPlayBase.setState({ item, isWaiting: true, orderFailed: false });
});

test("shows how the track is getting on", () => {
  const { text } = show("searching");
  expect(text).toContain("note searching");
  expect(text).toContain("app.catalog.startsItself");
  expect(mockReplace).not.toHaveBeenCalled();
});

test("gives way to the player once the track plays", () => {
  mockQueue = { currentIndex: 0, queue: [{ id: "n1" }] };
  show("ready", { navidrome_id: "n1" });
  expect(mockReplace).toHaveBeenCalledWith("/player");
});

test("offers another try, and hides the old outcome while it is ordered", () => {
  useDownloadToPlayBase.setState({ isWaiting: false });
  const { text, byId } = show("not_found");
  expect(text).toContain("note not_found");
  act(() => byId("downloading-retry").props.onPress());
  expect(mockDownload).toHaveBeenCalledWith(item);
  useDownloadToPlayBase.setState({ isWaiting: true });
  expect(show("not_found").text).toContain("app.catalog.ordering");
});

test("leads back when there is nothing to wait for", () => {
  useDownloadToPlayBase.setState({ item: null });
  show();
  expect(mockBack).toHaveBeenCalled();
});
