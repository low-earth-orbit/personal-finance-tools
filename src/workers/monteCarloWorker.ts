import { createMonteCarloHandler } from "./monteCarloHandler";
import type { MonteCarloRequest } from "../types";

// `self` is the DedicatedWorkerGlobalScope inside a Web Worker.
const ctx = self as unknown as Worker;

const handle = createMonteCarloHandler((message) => ctx.postMessage(message));
ctx.onmessage = (event: MessageEvent<MonteCarloRequest>) => handle(event.data);
