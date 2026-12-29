import { orderChanged } from "@/services/queueAutoUpdate/mergeUpcoming";
import { reorderWave, type ServedWave } from "@/services/recommender";
import useQueue from "@/stores/queue";
import { logError } from "@/utils/log";

let lastSent = "";

// Gives the wave's playlist the order the listener gave the queue. The service
// tells by it which tracks were passed over, and after a restart the queue is
// matched to it again. `served` is the wave as the server has it now.
export function sendWaveOrder(wave: ServedWave, served: string[]): void {
  const { queue, shuffle } = useQueue.getState();
  if (shuffle) return;
  const inWave = new Set(served);
  const queued = [
    ...new Set(
      queue.filter((track) => !track.offlineReserve).map(({ id }) => id),
    ),
  ].filter((id) => inWave.has(id));
  if (!orderChanged(served, queued)) {
    lastSent = "";
    return;
  }
  const order = `${wave}:${queued.join()}`;
  if (order === lastSent) return;
  lastSent = order;
  reorderWave(wave, queued).catch((error) => {
    lastSent = "";
    logError("[recommender] sending the wave's order failed:", error);
  });
}
