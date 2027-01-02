const mockFetch = jest.fn();
const mockChange = jest.fn();
const mockToast = jest.fn();
jest.mock("@/services/recommender", () => ({
  fetchSettings: () => mockFetch(),
  changeSettings: (values: object) => mockChange(values),
}));
jest.mock("@/stores/recommender", () => ({
  __esModule: true,
  default: (select: (state: object) => unknown) =>
    select({ isConnected: true }),
}));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock("uniwind", () => ({
  Uniwind: { getCSSVariable: (names: string[]) => names.map(() => "#fff") },
}));
jest.mock("@gorhom/bottom-sheet", () => ({ BottomSheetTextInput: () => null }));
jest.mock("@/components/FadeOutScaleDown", () => ({
  __esModule: true,
  default: require("react-native").Pressable,
}));
jest.mock("@/components/settings/SettingsNotice", () => ({
  __esModule: true,
  default: ({ message }: { message: string }) => message,
}));
jest.mock("@/components/settings/SettingsRows", () => ({
  SettingsSectionTitle: () => null,
}));
for (const name of ["box", "heading", "hstack", "text", "vstack"]) {
  jest.doMock(`@/components/ui/${name}`, () => {
    const { Text, View } = require("react-native");
    return { Box: View, HStack: View, VStack: View, Heading: Text, Text };
  });
}
jest.mock("@/hooks/useSettingsToast", () => ({
  useSettingsToast: () => ({ showErrorToast: mockToast }),
}));

import {
  notifyManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import TestRenderer, { act } from "react-test-renderer";
import { moveShare } from "@/services/recommender/shares";

const RecommenderSettings =
  require("@/components/recommender/RecommenderSettings").default;

notifyManager.setScheduler((callback) => callback());

const served = (editable = true) => ({
  editable,
  settings: [
    {
      id: "stock",
      type: "number",
      title: "Stock",
      hint: "",
      value: 10,
      min: 5,
      max: 50,
      step: 1,
    },
    {
      id: "source_shares",
      type: "shares",
      title: "Sources",
      hint: "",
      value: { yandex: 50, deezer: 25, youtube: 25 },
      options: ["yandex", "deezer", "youtube"].map((id) => ({ id, title: id })),
    },
    { id: "later", type: "unknown", title: "Later", hint: "", value: "x" },
  ],
});

let view: TestRenderer.ReactTestRenderer;
let client: QueryClient;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
const show = async () => {
  client = new QueryClient({
    defaultOptions: { queries: { gcTime: 0 }, mutations: { gcTime: 0 } },
  });
  act(() => {
    view = TestRenderer.create(
      <QueryClientProvider client={client}>
        <RecommenderSettings />
      </QueryClientProvider>,
    );
  });
  await settle();
};
const byId = (testID: string) =>
  view.root.findAll((node) => node.props.testID === testID)[0];
const field = (testID: string) =>
  view.root.findAll(
    ({ props }) => props.testID === testID && props.onChangeText,
  )[0];
const type = (testID: string, text: string) => {
  act(() => field(testID).props.onChangeText(text));
  act(() => field(testID).props.onEndEditing());
};

beforeEach(() => {
  jest.clearAllMocks();
  mockFetch.mockResolvedValue(served());
  mockChange.mockResolvedValue({});
});
afterEach(() => {
  act(() => view?.unmount());
  client?.clear();
});

test("a number is typed in and kept within its limits", async () => {
  await show();
  type("setting-stock", "25");
  await settle();
  type("setting-stock", "99");
  await settle();
  type("setting-stock", "");
  await settle();
  expect(mockChange.mock.calls).toEqual([[{ stock: 25 }], [{ stock: 50 }]]);
});

test("quick taps add up and reach the service one after another", async () => {
  const answers: (() => void)[] = [];
  mockChange.mockImplementation(
    () => new Promise<object>((resolve) => answers.push(() => resolve({}))),
  );
  await show();
  for (let tap = 0; tap < 3; tap++) {
    act(() => byId("setting-stock-more").props.onPress());
    await settle();
  }
  expect(field("setting-stock").props.value).toBe("13");
  expect(mockChange).toHaveBeenCalledTimes(1);
  for (let tap = 0; tap < 3; tap++) {
    answers[tap]();
    await settle();
  }
  expect(mockChange.mock.calls.map(([values]) => values.stock)).toEqual([
    11, 12, 13,
  ]);
  expect(mockFetch).toHaveBeenCalledTimes(2);
});

test("a source gives way to the others", async () => {
  await show();
  type("source-yandex", "0");
  await settle();
  expect(mockChange).toHaveBeenCalledWith({
    source_shares: { yandex: 0, deezer: 50, youtube: 50 },
  });
});

test("a change the service refused is taken back", async () => {
  await show();
  mockChange.mockRejectedValue(new Error("no"));
  type("setting-stock", "20");
  await settle();
  expect(mockToast).toHaveBeenCalledTimes(1);
  expect(field("setting-stock").props.value).toBe("10");
});

test("only the owner can change them, and an older service has none", async () => {
  mockFetch.mockResolvedValue(served(false));
  await show();
  expect(field("setting-stock").props.editable).toBe(false);
  expect(byId("setting-stock-more").props.disabled).toBe(true);
  act(() => view.unmount());
  mockFetch.mockRejectedValue(
    Object.assign(new Error("404"), {
      isAxiosError: true,
      response: { status: 404 },
    }),
  );
  await show();
  expect(JSON.stringify(view.toJSON())).toContain("settingsUnsupported");
});

test.each([
  [{ a: 25, b: 25, c: 25, d: 25 }, "a", 0, { a: 0, b: 34, c: 33, d: 33 }],
  [{ a: 100, b: 0, c: 0 }, "a", 60, { a: 60, b: 20, c: 20 }],
  [{ a: 50, b: 50, c: 0 }, "c", 100, { a: 0, b: 0, c: 100 }],
  [{ a: 50, b: 50, c: 0 }, "a", 70, { a: 70, b: 30, c: 0 }],
])("shares always make a hundred: %j, %s to %i", (shares, id, share, moved) => {
  expect(moveShare(shares as Record<string, number>, id, share)).toEqual(moved);
});
