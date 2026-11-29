import { drawMarket, findBreakEven, runMonteCarlo } from "../utils/monteCarlo";
import type { MonteCarloRequest, MonteCarloResponse } from "../types";

type Schedule = (task: () => void) => void;

/**
 * Message handler for the Monte Carlo worker. Each step yields to the event loop first, so
 * requests that arrived while the previous one was computing get read; a step whose request has
 * been superseded is skipped instead of computed and thrown away. The chart is posted first and
 * the slower break-even solve (same draws) follows for the same request.
 */
export function createMonteCarloHandler(
  post: (message: MonteCarloResponse) => void,
  schedule: Schedule = (task) => setTimeout(task, 0),
) {
  let latest = -1;
  return ({ userInput, numSimulations, requestId }: MonteCarloRequest) => {
    latest = requestId;
    schedule(() => {
      if (requestId !== latest) return;
      const draws = drawMarket(userInput, numSimulations);
      post({ requestId, result: runMonteCarlo(userInput, numSimulations, draws) });
      schedule(() => {
        if (requestId !== latest) return;
        post({ requestId, breakEven: findBreakEven(userInput, numSimulations, draws) });
      });
    });
  };
}
