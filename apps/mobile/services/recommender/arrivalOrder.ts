import type { PortionItem } from "@/services/recommender/types";

type Arrival = Pick<PortionItem, "added" | "place">;

const LAST = Number.MAX_SAFE_INTEGER;

// A portion is listed as it was picked, while its tracks land in any order. A
// late one belongs behind those already there, or it would be passed over. The
// place in the playlist comes first, as it keeps an order the listener gave the
// queue. A service before 0.0.29 tells neither, which leaves the order as it is.
export const byArrival = <T extends Arrival>(items: T[]): T[] =>
  [...items].sort(
    (a, b) =>
      (a.place ?? LAST) - (b.place ?? LAST) || (a.added ?? 0) - (b.added ?? 0),
  );
