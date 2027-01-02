import { queryClient } from "@/config/queryClient";
import { fetchSavedWaves, forgetWave } from "@/services/recommender";
import { isSameAbout } from "@/services/recommender/about";
import type {
  SavedWave,
  SavedWaves,
  WaveAbout,
} from "@/services/recommender/types";
import {
  findKnownWave,
  type RequestWave,
  useRecommenderBase,
} from "@/stores/recommender";

export const SAVED_WAVES_QUERY_KEY = ["recommender", "saved"];

export function waveLabel(about: WaveAbout): string {
  if (about.kind === "track") return `${about.artist} — ${about.title}`;
  return about.kind === "artist" ? about.artist : about.kind;
}

// A saved wave as the app keeps it, with a restart that is still owed to it.
export function asRequestWave(
  { id, about }: SavedWave,
  label = waveLabel(about),
): RequestWave {
  const known = findKnownWave(id);
  return known?.about
    ? known
    : { portionId: id, kind: about.kind, label, about };
}

export const findSaved = (waves: SavedWave[], about: WaveAbout) =>
  waves.find((wave) => isSameAbout(wave.about, about));

// The wave about the same thing that the service already has. A service before
// 0.0.37 keeps only the last one and doesn't tell.
export async function readSavedWave(
  about: WaveAbout,
): Promise<SavedWave | undefined> {
  try {
    const saved = await fetchSavedWaves();
    queryClient.setQueryData<SavedWaves>(SAVED_WAVES_QUERY_KEY, saved);
    return findSaved(saved.waves, about);
  } catch {
    return undefined;
  }
}

export const refreshSavedWaves = () =>
  void queryClient.invalidateQueries({ queryKey: SAVED_WAVES_QUERY_KEY });

// Takes the wave off the service. What is queued plays on, without more of it.
export async function removeSavedWave(portionId: string): Promise<void> {
  await forgetWave(portionId);
  useRecommenderBase.getState().dropWave(portionId);
  queryClient.setQueryData<SavedWaves>(
    SAVED_WAVES_QUERY_KEY,
    (saved) =>
      saved && {
        ...saved,
        waves: saved.waves.filter(({ id }) => id !== portionId),
      },
  );
  refreshSavedWaves();
}
