import {
  mergeUpcoming,
  orderChanged,
} from "@/services/queueAutoUpdate/mergeUpcoming";

const known = (...ids: string[]) => new Set(ids);

describe("mergeUpcoming", () => {
  test("follows the playlist: gone tracks leave, new ones take their place", () => {
    expect(
      mergeUpcoming({
        upcoming: ["b", "c", "d"],
        listed: ["new", "a", "d", "b"],
        known: known("a", "b", "c", "d"),
        mode: "follow",
      }),
    ).toEqual(["new", "d", "b"]);
  });

  test("keeps a hand-made order and puts new tracks behind it", () => {
    expect(
      mergeUpcoming({
        upcoming: ["d", "b", "c"],
        listed: ["new", "b", "d"],
        known: known("a", "b", "c", "d"),
        mode: "append",
      }),
    ).toEqual(["d", "b", "new"]);
  });

  test("keeps the shuffled order and mixes new tracks in", () => {
    const merged = mergeUpcoming({
      upcoming: ["d", "b", "c"],
      listed: ["b", "c", "d", "n1", "n2"],
      known: known("a", "b", "c", "d"),
      mode: "scatter",
    });
    expect([...merged].sort()).toEqual(["b", "c", "d", "n1", "n2"]);
    expect(merged.filter((id) => !id.startsWith("n"))).toEqual(["d", "b", "c"]);
  });
});

test("orderChanged ignores tracks only one list has", () => {
  expect(orderChanged(["a", "b", "c"], ["b", "x", "c"])).toBe(false);
  expect(orderChanged(["a", "b", "c"], ["c", "b"])).toBe(true);
});
