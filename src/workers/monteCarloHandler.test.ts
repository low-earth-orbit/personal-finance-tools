import { describe, expect, it } from "vitest";
import { createMonteCarloHandler } from "./monteCarloHandler";
import { DEFAULTS } from "@/utils/presets";
import type { MonteCarloResponse } from "@/types";

/** A manual task queue standing in for setTimeout, so the test controls when steps run. */
function setup() {
  const posted: MonteCarloResponse[] = [];
  const queue: (() => void)[] = [];
  const handle = createMonteCarloHandler(
    (m) => posted.push(m),
    (task) => queue.push(task),
  );
  const drain = () => {
    while (queue.length) queue.shift()!();
  };
  return { posted, handle, drain };
}

const request = (requestId: number, monthlyRent = DEFAULTS.monthlyRent) => ({
  userInput: { ...DEFAULTS, monthlyRent },
  numSimulations: 200,
  requestId,
});

describe("Monte Carlo worker handler", () => {
  it("posts the chart, then the tie, for the same request", () => {
    const { posted, handle, drain } = setup();
    handle(request(1));
    drain();
    expect(posted.map((m) => [m.requestId, "result" in m ? "result" : "breakEven"])).toEqual([
      [1, "result"],
      [1, "breakEven"],
    ]);
  });

  it("skips requests superseded before they start", () => {
    const { posted, handle, drain } = setup();
    handle(request(1));
    handle(request(2, 4000));
    drain();
    expect(posted.every((m) => m.requestId === 2)).toBe(true);
    expect(posted).toHaveLength(2);
  });

  it("drops the tie solve of a request superseded after its chart", () => {
    const posted: MonteCarloResponse[] = [];
    const queue: (() => void)[] = [];
    const handle = createMonteCarloHandler(
      (m) => posted.push(m),
      (task) => queue.push(task),
    );
    handle(request(1));
    queue.shift()!(); // request 1's chart; its tie is now queued
    handle(request(2, 4000));
    while (queue.length) queue.shift()!();
    expect(posted.map((m) => [m.requestId, "result" in m])).toEqual([
      [1, true],
      [2, true],
      [2, false],
    ]);
  });
});
