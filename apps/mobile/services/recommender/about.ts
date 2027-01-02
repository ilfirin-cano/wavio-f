import type { WaveAbout } from "@/services/recommender/types";

const plain = (text: string | undefined) =>
  (text ?? "").trim().replace(/\s+/g, " ").toLowerCase();

const keyOf = (about: WaveAbout) =>
  JSON.stringify([
    about.kind,
    plain("artist" in about ? about.artist : ""),
    plain("title" in about ? about.title : ""),
  ]);

export const isSameAbout = (a: WaveAbout, b: WaveAbout | undefined) =>
  !!b && keyOf(a) === keyOf(b);
