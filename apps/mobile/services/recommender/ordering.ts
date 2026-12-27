import axios from "axios";
import { backgroundSleep } from "@/services/backgroundTimer";
import type { PortionOrdered } from "@/services/recommender/types";

// With the 15 s an unanswered request takes, a bit over a minute in all.
const RETRY_AFTER_MS = [5_000, 20_000];

export const newRequestId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

// The service answered and won't do it, as opposed to not having been reached
// or being out of order for the moment.
export function isRefusal(error: unknown): boolean {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  return status != null && status >= 400 && status < 500 && status !== 408;
}

export class OrderUnconfirmedError extends Error {
  constructor() {
    super("The recommendation service did not confirm the order");
    this.name = "OrderUnconfirmedError";
  }
}

// Sends an order until the service confirms it. `send` has to pass the same
// request id each time: an answer that got lost may belong to an order the
// service has taken, and the id keeps it from being carried out twice.
export async function placeOrder(
  send: () => Promise<PortionOrdered>,
  stillWanted: () => boolean = () => true,
): Promise<PortionOrdered> {
  for (let attempt = 0; ; attempt++) {
    try {
      const answer = await send();
      if (!answer?.id) throw new OrderUnconfirmedError();
      return answer;
    } catch (error) {
      const pause = RETRY_AFTER_MS[attempt];
      if (pause == null || isRefusal(error) || !stillWanted()) throw error;
      await backgroundSleep(pause);
      if (!stillWanted()) throw error;
    }
  }
}
