import type { SourceShares } from "@/services/recommender/types";

// Gives one source a new share of the hundred; the others split what is left
// in the proportions they had.
export function moveShare(
  shares: SourceShares,
  source: string,
  share: number,
): SourceShares {
  const others = Object.entries(shares).filter(([id]) => id !== source);
  const left = 100 - share;
  const sum = others.reduce((total, [, value]) => total + value, 0);
  const exact = others.map(([id, value]) => ({
    id,
    value: sum > 0 ? (left * value) / sum : left / others.length,
  }));
  const moved: SourceShares = { [source]: share };
  for (const { id, value } of exact) moved[id] = Math.floor(value);
  const missing =
    100 - Object.values(moved).reduce((total, value) => total + value, 0);
  const byRemainder = [...exact].sort((a, b) => (b.value % 1) - (a.value % 1));
  for (const { id } of byRemainder.slice(0, missing)) moved[id] += 1;
  return moved;
}
