const mockDownload = jest.fn();
const mockNavigate = jest.fn();
const mockFetch = jest.fn();
const mockSearch = jest.fn();
const mockPlay = jest.fn();
const mockError = jest.fn();

jest.mock("@/stores/recommender", () => ({
  __esModule: true,
  default: (select: (state: unknown) => unknown) =>
    select({ isConnected: true }),
}));
jest.mock("react-i18next", () => {
  const t = (key: string, values?: { percent: number }) =>
    values ? `${key} ${values.percent}` : key;
  return { useTranslation: () => ({ t }) };
});
jest.mock("uniwind", () => ({
  Uniwind: { getCSSVariable: (names: string[]) => names.map(() => "#fff") },
}));
jest.mock("@/components/FadeOutScaleDown", () => ({
  __esModule: true,
  default: require("react-native").Pressable,
}));
jest.mock("@/components/ImageWithFallback", () => () => null);
for (const name of ["box", "heading", "hstack", "text", "vstack"]) {
  jest.doMock(`@/components/ui/${name}`, () => {
    const { Text, View } = require("react-native");
    return { Box: View, HStack: View, VStack: View, Heading: Text, Text };
  });
}
for (const name of ["download", "play", "rotate-cw", "music", "user"]) {
  jest.doMock(`lucide-react-native/icons/${name}`, () => () => null);
}
jest.mock("@/hooks/useSettingsToast", () => ({
  useSettingsToast: () => ({ showErrorToast: mockError }),
}));
jest.mock("@/services/recommender", () => ({
  searchCatalog: (...args: unknown[]) => mockSearch(...args),
  fetchDownloads: () => mockFetch(),
}));
jest.mock("@/services/recommender/playDownload", () => ({
  DOWNLOADS_QUERY_KEY: ["recommender", "downloads"],
  isOnItsWay: (state: string) => state === "downloading",
  downloadAndPlay: (...args: unknown[]) => mockDownload(...args),
  playSong: (...args: unknown[]) => mockPlay(...args),
}));
jest.mock("expo-router", () => ({
  useRouter: () => ({ navigate: mockNavigate }),
}));
jest.mock("@/utils/log", () => ({ logError: () => {} }));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import TestRenderer, { act } from "react-test-renderer";

const CatalogDownloads = require("@/components/recommender/CatalogDownloads")
  .default as (props: {
  query: string;
  inLibrary: { artist?: string; title?: string }[];
}) => ReactElement;

const found = (title: string) => ({
  key: `kino/${title}`,
  artist: "Kino",
  title,
  cover: null,
  url: "",
  sources: [],
});
const download = (title: string, state: string, more = {}) => ({
  ...found(title),
  state,
  percent: null,
  navidrome_id: null,
  reason: null,
  ...more,
});
const listing = (...items: unknown[]) => ({
  items,
  done: true,
  paused: false,
  slskd_error: null,
  navidrome_error: null,
});

let view: TestRenderer.ReactTestRenderer;
let client: QueryClient;
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
const show = async (inLibrary = [] as { artist: string; title: string }[]) => {
  client = new QueryClient();
  act(() => {
    view = TestRenderer.create(
      <QueryClientProvider client={client}>
        <CatalogDownloads query="kino" inLibrary={inLibrary} />
      </QueryClientProvider>,
    );
  });
  await settle();
};
const byId = (testID: string) =>
  view.root.findAll((node) => node.props.testID === testID)[0];
const texts = () => JSON.stringify(view.toJSON());

beforeEach(() => {
  jest.clearAllMocks();
  mockSearch.mockResolvedValue({ items: [found("Groza")], errors: [] });
  mockFetch.mockResolvedValue(listing());
});
afterEach(() => {
  act(() => view.unmount());
  client.clear();
});

test("orders a track and opens the screen that waits for it", async () => {
  await show();
  await act(async () => byId("catalog-download").props.onPress());
  expect(mockDownload).toHaveBeenCalledWith(found("Groza"));
  expect(mockNavigate).toHaveBeenCalledWith("/downloading");
});

test("shows how a download is going, and leads back to its screen", async () => {
  mockFetch.mockResolvedValue(
    listing(download("Groza", "downloading", { percent: 41.6 })),
  );
  await show();
  expect(texts()).toContain("app.wave.states.downloadingPercent 42");
  expect(byId("catalog-download")).toBeUndefined();
  await act(async () => byId("catalog-result").props.onPress());
  expect(mockNavigate).toHaveBeenCalledWith("/downloading");
});

test("plays a track that is there", async () => {
  mockFetch.mockResolvedValue(
    listing(download("Groza", "ready", { navidrome_id: "n1" })),
  );
  await show();
  mockPlay.mockRejectedValue(new Error("offline"));
  await act(async () => byId("catalog-play").props.onPress());
  expect(mockPlay).toHaveBeenCalledWith("n1");
  expect(mockDownload).not.toHaveBeenCalled();
  expect(mockError).toHaveBeenCalledWith("app.catalog.playFailed");
});

test("offers another try after a miss", async () => {
  mockFetch.mockResolvedValue(listing(download("Groza", "not_found")));
  await show();
  expect(texts()).toContain("app.catalog.states.not_found");
  expect(byId("catalog-download")).toBeDefined();
});

test("leaves out what the library has", async () => {
  await show([{ artist: "KINO", title: "groza" }]);
  expect(byId("catalog-result")).toBeUndefined();
  expect(texts()).toContain("app.catalog.nothingElse");
});

test("asks to update a service that can't search", async () => {
  mockSearch.mockRejectedValue(
    Object.assign(new Error(), {
      isAxiosError: true,
      response: { status: 404 },
    }),
  );
  await show();
  expect(texts()).toContain("app.catalog.outdated");
});
