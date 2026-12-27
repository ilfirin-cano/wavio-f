import { queryClient } from "@/config/queryClient";
import { backgroundSleep } from "@/services/backgroundTimer";
import { fetchMyWave } from "@/services/recommender";
import type { MyWaveState } from "@/services/recommender/types";
import type { AddedAt } from "@/services/recommender/wavePlaylist";

export const MY_WAVE_QUERY_KEY = ["recommender", "mine"];
// Playback waits for the answer, so a service that is off can't hold it long.
const ANSWER_WITHIN_MS = 2_500;

export const addedAtOf = (state: MyWaveState | null | undefined): AddedAt =>
  new Map(
    state?.tracks.map(({ navidrome_id, added }) => [
      navidrome_id,
      added * 1000,
    ]),
  );

// When each track became new for the wave. Without an answer the last one is
// used, and with none at all every track played before counts as heard.
export async function readAddedAt(): Promise<AddedAt> {
  const answer = fetchMyWave()
    .then((state) => {
      queryClient.setQueryData(MY_WAVE_QUERY_KEY, state);
      return state;
    })
    .catch(() => null);
  const late = backgroundSleep(ANSWER_WITHIN_MS).then(() => null);
  const state = await Promise.race([answer, late]);
  return addedAtOf(
    state ?? queryClient.getQueryData<MyWaveState>(MY_WAVE_QUERY_KEY),
  );
}
