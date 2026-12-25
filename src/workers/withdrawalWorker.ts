import { computeWithdrawalComparison } from "../utils/withdrawal-strategies/engine";
import type { WithdrawalWorkerRequest } from "../utils/withdrawal-strategies/types";

// `self` is the DedicatedWorkerGlobalScope inside a Web Worker.
const ctx = self as unknown as Worker;

// Each run finds three safe rates by bisection over 10,000 markets (~250 ms at 30 years), so it
// runs here rather than on the main thread, where it would stall typing.
ctx.onmessage = (event: MessageEvent<WithdrawalWorkerRequest>) => {
  const { requestId, input, options } = event.data;
  ctx.postMessage({ requestId, result: computeWithdrawalComparison(input, options) });
};
