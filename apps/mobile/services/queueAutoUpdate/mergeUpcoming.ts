type MergeMode =
  // The playlist's own order.
  | "follow"
  // The order the listener gave the queue, with new tracks behind it.
  | "append"
  // A shuffled queue: what is there keeps its place, new tracks land anywhere.
  | "scatter";

// The upcoming track ids after the playlist changed: those gone from it drop
// out, those new to it come in, and `known` ones that are no longer upcoming
// (played, skipped, removed by hand) stay out.
export function mergeUpcoming({
  upcoming,
  listed,
  known,
  mode,
}: {
  upcoming: string[];
  listed: string[];
  known: ReadonlySet<string>;
  mode: MergeMode;
}): string[] {
  const queued = new Set(upcoming);
  if (mode === "follow") {
    return listed.filter((id) => queued.has(id) || !known.has(id));
  }
  const inPlaylist = new Set(listed);
  const merged = upcoming.filter((id) => inPlaylist.has(id));
  const fresh = listed.filter((id) => !known.has(id));
  if (mode === "append") return [...merged, ...fresh];
  for (const id of fresh) {
    merged.splice(Math.floor(Math.random() * (merged.length + 1)), 0, id);
  }
  return merged;
}

// True when the ids both lists share stand in a different order.
export function orderChanged(before: string[], after: string[]): boolean {
  const kept = new Set(after);
  const previous = new Set(before);
  const left = before.filter((id) => kept.has(id));
  const right = after.filter((id) => previous.has(id));
  return left.some((id, index) => id !== right[index]);
}
