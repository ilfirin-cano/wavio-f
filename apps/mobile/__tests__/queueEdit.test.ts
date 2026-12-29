jest.mock("@/config/storage", () => ({
  createDynamicScopedStorage: () => ({
    setItem: () => {},
    getItem: () => null,
    removeItem: () => {},
  }),
}));
jest.mock("@/stores/auth", () => ({ currentAuthScope: () => "scope" }));
jest.mock("@/stores/hiddenTracks", () => ({
  withoutHidden: (tracks: unknown[]) => tracks,
}));

import type { QueueTrack } from "@/stores/queue";
import { applyQueueEdit } from "@/utils/queueEdit";

const track = (id: string, extra: Partial<QueueTrack> = {}) =>
  ({ id, url: id, ...extra }) as QueueTrack;
const row = (id: string, inLane = false) => ({ track: track(id), inLane });
const edit = (
  queue: string[],
  currentIndex: number,
  editedFrom: string[],
  rows: string[],
) =>
  applyQueueEdit({
    queue: queue.map((id) => track(id)),
    currentIndex,
    editedFrom,
    rows: rows.map((id) => row(id)),
  }).map(({ id }) => id);

test("applies the order and the removals", () => {
  expect(edit(["a", "b", "c", "d"], 0, ["b", "c", "d"], ["d", "b"])).toEqual([
    "a",
    "d",
    "b",
  ]);
});

test("a track that started playing meanwhile is not queued twice", () => {
  expect(
    edit(["a", "b", "c", "d"], 1, ["b", "c", "d"], ["d", "b", "c"]),
  ).toEqual(["a", "b", "d", "c"]);
});

test("tracks that came in meanwhile stay, behind the arranged ones", () => {
  expect(edit(["a", "b", "c", "x", "y"], 0, ["b", "c"], ["c", "b"])).toEqual([
    "a",
    "c",
    "b",
    "x",
    "y",
  ]);
});

test("a track that left the queue meanwhile does not come back", () => {
  expect(edit(["a", "c"], 0, ["b", "c"], ["c", "b"])).toEqual(["a", "c"]);
});

test("copies of the same track are told apart by number", () => {
  expect(edit(["a", "b", "b"], 0, ["b", "b"], ["b"])).toEqual(["a", "b"]);
  expect(edit(["a", "b", "b"], 0, ["b"], ["b"])).toEqual(["a", "b", "b"]);
});

test("a track moved over the divider changes sides", () => {
  const edited = applyQueueEdit({
    queue: [track("a"), track("b", { queuedManually: true }), track("c")],
    currentIndex: 0,
    editedFrom: ["b", "c"],
    rows: [row("c", true), row("b", false)],
  });
  expect(
    edited.map(({ id, queuedManually }) => [id, !!queuedManually]),
  ).toEqual([
    ["a", false],
    ["c", true],
    ["b", false],
  ]);
});
