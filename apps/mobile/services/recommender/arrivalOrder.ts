import type { PortionItem } from "@/services/recommender/types";

// A portion is listed as it was picked, while its tracks land in any order. A
// late one belongs behind those already there, or it would be passed over. A
// service before 0.0.29 doesn't tell, which leaves the order as it is.
export const byArrival = <T extends Pick<PortionItem, "added">>(
  items: T[],
): T[] => [...items].sort((a, b) => (a.added ?? 0) - (b.added ?? 0));
