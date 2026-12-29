import { manualLaneEnd, type QueueTrack } from "@/stores/queue";

export type EditedRow = { track: QueueTrack; inLane: boolean };

const countIds = (ids: string[]) => {
  const counts = new Map<string, number>();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
};

const take = (counts: Map<string, number>, id: string) => {
  const left = counts.get(id) ?? 0;
  if (left > 0) counts.set(id, left - 1);
  return left > 0;
};

function inLane(track: QueueTrack, lane: boolean): QueueTrack {
  if (lane === Boolean(track.queuedManually)) return track;
  const { queuedManually: _, ...rest } = track;
  return lane ? { ...rest, queuedManually: true } : rest;
}

// The queue as the listener arranged it, on top of what happened to it while it
// was being arranged: rows whose track has started playing or has left the queue
// drop out, and tracks that came in go behind the arranged ones.
export function applyQueueEdit({
  queue,
  currentIndex,
  editedFrom,
  rows,
}: {
  queue: QueueTrack[];
  currentIndex: number | null;
  // Ids of the upcoming tracks when the editing began.
  editedFrom: string[];
  rows: EditedRow[];
}): QueueTrack[] {
  const start = (currentIndex ?? -1) + 1;
  const upcoming = queue.slice(start);
  const laneEnd = manualLaneEnd(queue, currentIndex) - start;

  const known = countIds(editedFrom);
  const arrived = upcoming.flatMap((track, index) =>
    take(known, track.id) ? [] : [{ track, inLane: index < laneEnd }],
  );
  const still = countIds(upcoming.map(({ id }) => id));
  for (const { track } of arrived) take(still, track.id);
  const latest = new Map(upcoming.map((track) => [track.id, track]));
  const kept = rows.flatMap((row) => {
    const track = latest.get(row.track.id);
    return track && take(still, track.id) ? [{ ...row, track }] : [];
  });

  const all = [...kept, ...arrived];
  return [
    ...queue.slice(0, start),
    ...all.filter((row) => row.inLane).map(({ track }) => inLane(track, true)),
    ...all
      .filter((row) => !row.inLane)
      .map(({ track }) => inLane(track, false)),
  ];
}
