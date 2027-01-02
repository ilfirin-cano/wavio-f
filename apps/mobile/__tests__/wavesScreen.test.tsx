const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockStart = jest.fn();
const mockShow = jest.fn();
let mockSaved: unknown[] | undefined;
const mockPlayRequest = jest.fn();
const mockSaveLevel = jest.fn(async (_: unknown) => {});
let mockWaves: unknown[] = [];
let mockKind = "track";
const mockCatalog = jest.fn();

let mockShared: object = {};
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
jest.mock("@/stores/auth", () => ({ currentAuthScope: () => "scope" }));
jest.mock("@/stores/queue", () => ({
  __esModule: true,
  default: (select: (state: unknown) => unknown) =>
    select({ currentIndex: null, source: null }),
}));
jest.mock("react-i18next", () => ({
  useTranslation: () => {
    const t = (key: string) => key;
    return { t };
  },
}));
jest.mock("expo-router", () => ({
  useRouter: () => ({ navigate: mockNavigate, replace: mockReplace }),
  useLocalSearchParams: () => ({ kind: mockKind }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0 }),
}));
jest.mock("uniwind", () => ({
  Uniwind: { getCSSVariable: (names: string[]) => names.map(() => "#fff") },
}));
jest.mock("@gorhom/bottom-sheet", () => ({
  BottomSheetScrollView: require("react-native").View,
  BottomSheetTextInput: require("react-native").TextInput,
}));
jest.mock("@/components/CenteredBottomSheetModal", () => {
  const { useImperativeHandle } = require("react");
  return {
    __esModule: true,
    default: ({ ref, children }: { ref: unknown; children: unknown }) => {
      useImperativeHandle(ref, () => ({ present() {}, dismiss() {} }));
      return children;
    },
  };
});
jest.mock("@/components/FadeOutScaleDown", () => ({
  __esModule: true,
  default: require("react-native").Pressable,
}));
jest.mock("@/components/settings/SettingsRows", () => ({
  SettingsToggleRow: (props: object) => {
    const { Switch } = require("react-native");
    return <Switch testID="wave-own-sources" {...props} />;
  },
}));
jest.mock("@/components/PlayPauseButton", () => ({
  __esModule: true,
  default: require("react-native").Pressable,
}));
jest.mock("@/components/recommender/MyWaveCard", () => () => null);
jest.mock("@/components/recommender/DownloadsCard", () => () => null);
jest.mock("@/components/EmptyDisplay", () => () => null);
jest.mock("@/components/ErrorDisplay", () => () => null);
jest.mock("@/components/ImageWithFallback", () => () => null);
jest.mock("@legendapp/list/react-native", () => ({
  LegendList: require("react-native").FlatList,
}));
for (const name of ["box", "heading", "hstack", "text", "vstack"]) {
  jest.doMock(`@/components/ui/${name}`, () => {
    const { Text, View } = require("react-native");
    return { Box: View, HStack: View, VStack: View, Heading: Text, Text };
  });
}
jest.mock("@/components/ui/scroll-view", () => ({
  ScrollView: require("react-native").ScrollView,
}));
jest.mock("@/components/ui/input", () => {
  const { TextInput, View } = require("react-native");
  return { Input: View, InputField: TextInput };
});
jest.mock("lucide-react-native/icons/arrow-left", () => () => null);
jest.mock("lucide-react-native/icons/audio-waveform", () => () => null);
jest.mock("lucide-react-native/icons/chevron-right", () => () => null);
jest.mock("lucide-react-native/icons/heart", () => () => null);
jest.mock("lucide-react-native/icons/music", () => () => null);
jest.mock("lucide-react-native/icons/sliders-horizontal", () => () => null);
jest.mock("lucide-react-native/icons/target", () => () => null);
jest.mock("lucide-react-native/icons/user", () => () => null);
jest.mock("@/hooks/player", () => ({ useIsPlaying: () => false }));
jest.mock("@/hooks/useIsOnline", () => ({ useIsOnline: () => true }));
jest.mock("@/hooks/useScreenBottomPadding", () => ({
  useScreenBottomPadding: () => 0,
}));
jest.mock("@/hooks/useSettingsToast", () => ({
  useSettingsToast: () => ({ showErrorToast: () => {} }),
}));
jest.mock("@/hooks/useWaves", () => ({
  useWaves: () => ({
    waves: mockWaves,
    levels: [{ id: "rare", title: "R" }],
    ...mockShared,
  }),
  useSaveWave: () => ({ mutateAsync: mockSaveLevel }),
}));
jest.mock("@/hooks/useSavedWaves", () => ({ useSavedWaves: () => mockSaved }));
jest.mock("@/config/queryClient", () => ({ queryClient: {} }));
jest.mock("@/hooks/useCatalogSearch", () => ({
  useCatalogSearch: (...args: unknown[]) => mockCatalog(...args),
}));
jest.mock("@/hooks/backend/useSearching", () => ({
  useSearch3: () => ({
    data: {
      searchResult3: {
        song: [{ id: "s1", title: "Groza", artist: "Kino" }],
        artist: [{ id: "a1", name: "Kino" }],
      },
    },
  }),
}));
jest.mock("@/services/recommender/playWave", () => ({
  playMyWave: jest.fn(),
  playRequestWave: (...args: unknown[]) => mockPlayRequest(...args),
  showRequestWave: (...args: unknown[]) => mockShow(...args),
  startRequestWave: (...args: unknown[]) => mockStart(...args),
}));
jest.mock("@/utils/artwork", () => ({ artworkUrl: () => "" }));
jest.mock("@/utils/navigation", () => ({ goBackOrHome: () => {} }));

import type { ReactElement } from "react";
import TestRenderer, { act } from "react-test-renderer";
import type { WaveAbout } from "@/services/recommender/types";
import { useRecommenderBase } from "@/stores/recommender";

const CatalogRow = require("@/components/recommender/CatalogRow").default;
const WavesScreen = require("@/components/recommender/WavesScreen")
  .default as () => ReactElement;
const WavePickScreen = require("@/components/recommender/WavePickScreen")
  .default as () => ReactElement;

const TRACK: WaveAbout = { kind: "track", artist: "Kino", title: "Groza" };

let view: TestRenderer.ReactTestRenderer;
const show = (element: ReactElement) =>
  act(() => {
    view = TestRenderer.create(element);
  });
const byId = (testID: string) =>
  view.root.findAll((node) => node.props.testID === testID)[0];
const press = (testID: string) => act(async () => byId(testID).props.onPress());

beforeEach(() => {
  jest.clearAllMocks();
  mockKind = "track";
  mockSaved = undefined;
  mockShared = {};
  mockSaveLevel.mockResolvedValue(undefined);
  mockCatalog.mockReturnValue({ isEnabled: false, items: [] });
  mockWaves = [
    { kind: "wave", section: "main", level: "known" },
    { kind: "starred", section: "now", level: "known" },
    { kind: "track", section: "choose", level: "known" },
    { kind: "new-kind", section: "choose", title: "Later" },
  ];
  useRecommenderBase.setState({ recentWaves: [], requestWave: null });
});
afterEach(() => act(() => view.unmount()));

test("lists the waves it can start, and leaves out ones it can't", async () => {
  show(<WavesScreen />);
  expect(byId("wave-new-kind")).toBeUndefined();
  await press("wave-track");
  expect(mockNavigate).toHaveBeenCalledWith({
    pathname: "/wave-pick",
    params: { kind: "track" },
  });
  await press("wave-starred-play");
  expect(mockStart).toHaveBeenCalledWith(
    { kind: "starred" },
    "app.wave.kinds.starred.title",
  );
});

test("the last wave opens from its row and goes on from its button, another is ordered again", async () => {
  const label = "Kino — Groza";
  const requestWave = {
    portionId: "p1",
    kind: "track",
    label,
    about: TRACK,
  } as const;
  useRecommenderBase.setState({
    recentWaves: [{ label, about: TRACK }],
    requestWave,
  });
  show(<WavesScreen />);
  await press("wave-recent");
  expect(mockNavigate).toHaveBeenCalledWith("/wave");
  expect(mockPlayRequest).not.toHaveBeenCalled();
  await press("wave-recent-play");
  expect(mockPlayRequest).toHaveBeenCalledWith(requestWave);
  expect(mockStart).not.toHaveBeenCalled();
  act(() => {
    useRecommenderBase.setState({ requestWave: null });
  });
  await press("wave-recent");
  expect(mockStart).toHaveBeenCalledWith(TRACK, label);
});

test("the settings save the level before the wave is started", async () => {
  show(<WavesScreen />);
  let saved = () => {};
  mockSaveLevel.mockReturnValue(
    new Promise<void>((resolve) => {
      saved = resolve;
    }),
  );
  await press("wave-starred-settings");
  await press("wave-level-rare");
  expect(mockSaveLevel).toHaveBeenCalledWith({
    kind: "starred",
    changes: { level: "rare" },
  });
  await act(async () => void byId("wave-settings-start").props.onPress());
  expect(mockStart).not.toHaveBeenCalled();
  await act(async () => saved());
  expect(mockStart).toHaveBeenCalledTimes(1);
});

test.each([
  ["track", "Kino — Groza", TRACK],
  ["artist", "Kino", { kind: "artist", artist: "Kino" }],
])("starts a wave from the %s found", async (kind, label, about) => {
  jest.useFakeTimers();
  mockKind = kind;
  show(<WavePickScreen />);
  expect(byId("wave-pick-result")).toBeUndefined();
  act(() => byId("wave-pick-input").props.onChangeText("kino"));
  act(() => jest.runOnlyPendingTimers());
  await press("wave-pick-result");
  jest.useRealTimers();
  expect(mockStart).toHaveBeenCalledWith(about, label);
  expect(mockReplace).toHaveBeenCalledWith("/wave");
});

test.each([
  ["track", "Кино — Гроза", { kind: "track", artist: "Кино", title: "Гроза" }],
  ["artist", "Кино", { kind: "artist", artist: "Кино" }],
])(
  "starts a wave from a %s that is not in the library",
  async (kind, label, about) => {
    jest.useFakeTimers();
    mockKind = kind;
    const found = (artist: string, title: string) => ({
      key: artist + title,
      artist,
      title: kind === "track" ? title : "",
      cover: null,
    });
    mockCatalog.mockImplementation((query: string) => ({
      isEnabled: !!query,
      items: query ? [found("Kino", "Groza"), found("Кино", "Гроза")] : [],
    }));
    show(<WavePickScreen />);
    act(() => byId("wave-pick-input").props.onChangeText("kinno"));
    act(() => jest.runOnlyPendingTimers());
    expect(mockCatalog).toHaveBeenLastCalledWith("kinno", kind);
    // What the library has found is not listed twice.
    expect(
      view.root.findAllByType(CatalogRow).map(({ props }) => props.item.artist),
    ).toEqual(["Кино"]);
    await press("catalog-result");
    jest.useRealTimers();
    expect(mockStart).toHaveBeenCalledWith(about, label);
  },
);

test("recent waves are the ones the service keeps, the last heard first", async () => {
  const kept = (id: string, about: WaveAbout, heard: number | null) => ({
    id,
    about,
    created: 1,
    heard,
    unheard: 3,
    replaceable: about.kind !== "starred",
  });
  mockSaved = [
    kept("p1", { kind: "artist", artist: "Aria" }, null),
    kept("p2", TRACK, 5),
    kept("p3", { kind: "starred" }, 9),
  ];
  useRecommenderBase.setState({
    recentWaves: [{ label: "Gone", about: { kind: "artist", artist: "Gone" } }],
  });
  show(<WavesScreen />);
  const shown = JSON.stringify(view.toJSON());
  expect(shown.indexOf("Groza")).toBeGreaterThan(-1);
  expect(shown.indexOf("Aria")).toBeGreaterThan(shown.indexOf("Groza"));
  expect(shown).not.toContain("Gone");
  await press("wave-recent-play");
  expect(mockPlayRequest).toHaveBeenCalledWith({
    portionId: "p2",
    kind: "track",
    label: "Kino — Groza",
    about: TRACK,
  });
  await press("wave-starred");
  expect(mockShow).toHaveBeenCalledWith(
    expect.objectContaining({ portionId: "p3" }),
  );
  expect(mockStart).not.toHaveBeenCalled();
});

test("a wave gets its own sources and share of the artist's songs", async () => {
  const shares = { yandex: 50, deezer: 50 };
  const artist = (source_shares: object | null) => {
    mockWaves = [
      {
        kind: "artist",
        section: "choose",
        level: "known",
        own_share: 25,
        source_shares,
      },
    ];
  };
  mockKind = "artist";
  mockShared = {
    sources: [
      { id: "yandex", title: "Yandex" },
      { id: "deezer", title: "Deezer" },
    ],
    sourceShares: shares,
    isEditable: true,
  };
  artist(null);
  show(<WavePickScreen />);
  expect(byId("source-yandex")).toBeUndefined();
  await press("wave-own-share-more");
  act(() => byId("wave-own-sources").props.onToggle(true));
  act(() => view.unmount());
  artist(shares);
  show(<WavePickScreen />);
  await press("source-deezer-less");
  act(() => byId("wave-own-sources").props.onToggle(false));
  expect(mockSaveLevel.mock.calls).toEqual(
    [
      { own_share: 30 },
      { source_shares: shares },
      { source_shares: { yandex: 55, deezer: 45 } },
      { source_shares: null },
    ].map((changes) => [{ kind: "artist", changes }]),
  );
});

test("nothing shared is offered by an older service or changed without the owner's key", async () => {
  mockWaves = [
    { kind: "starred", section: "now", level: "known", source_shares: null },
  ];
  show(<WavesScreen />);
  await press("wave-starred-settings");
  expect(byId("wave-own-sources")).toBeUndefined();
  act(() => view.unmount());
  mockShared = {
    sourceShares: { yandex: 100 },
    sources: [],
    isEditable: false,
  };
  show(<WavesScreen />);
  await press("wave-starred-settings");
  expect(byId("wave-own-sources").props.disabled).toBe(true);
});
