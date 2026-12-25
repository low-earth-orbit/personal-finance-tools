import { describe, expect, it } from "vitest";
import {
  buildRules,
  computeWithdrawalComparison,
  floorCeilingWithdrawal,
  generatePortfolioPaths,
  guardrailsWithdrawal,
  incomeBands,
  percentile,
  safeRate,
  simulate,
  successShare,
  summarize,
  type PortfolioPaths,
} from "./engine";
import { DEFAULT_OPTIONS, DEFAULTS } from "./presets";
import type { StrategyKey, StrategyRule, WithdrawalInput, WithdrawalOptions } from "./types";
import { SWR_ALLOCATIONS, generateHistoricalPaths, swrFromPaths } from "@/utils/swr/engine";
import { DEFAULTS as SWR_DEFAULTS } from "@/utils/swr/presets";

const input: WithdrawalInput = { ...DEFAULTS };

const CONSTANT: StrategyRule = { kind: "constant" };
const FLOOR_CEILING: StrategyRule = { kind: "floorCeiling", floor: 0.15, ceiling: 0.2 };
const GUARDRAILS: StrategyRule = {
  kind: "guardrails",
  band: 0.2,
  step: 0.1,
  skipInflationRaise: false,
  noCutLastYears: 0,
  cutLimit: null,
};
const GUARDRAILS_FULL: StrategyRule = {
  ...GUARDRAILS,
  skipInflationRaise: true,
  noCutLastYears: 15,
};

/** One market with the same real return every year. */
const flat = (years: number, value = 0): PortfolioPaths => ({
  returns: new Float64Array(years).fill(value),
  years,
  paths: 1,
});

const strategy = (result: ReturnType<typeof computeWithdrawalComparison>, key: StrategyKey) =>
  result.strategies.find((s) => s.key === key)!;

describe("withdrawal rules", () => {
  // $2 million at 3.5% is $70,000 in year one; amounts are in real dollars.
  const FIRST = 70_000;
  const RATE = 0.035;

  it("floor and ceiling takes the rate within the limits", () => {
    expect(floorCeilingWithdrawal(1_900_000, FIRST, RATE, 0.15, 0.2)).toBeCloseTo(66_500, 6);
    expect(floorCeilingWithdrawal(1_600_000, FIRST, RATE, 0.15, 0.2)).toBeCloseTo(59_500, 6);
    expect(floorCeilingWithdrawal(3_000_000, FIRST, RATE, 0.15, 0.2)).toBeCloseTo(84_000, 6);
  });

  it("guardrails cut, hold and raise", () => {
    // Shares of 4.5% (cut), 3.7% (hold) and 2.7% (raise) against 4.2% and 2.8% guardrails.
    expect(guardrailsWithdrawal(FIRST, FIRST / 0.045, RATE, 0.2, 0.1)).toBeCloseTo(63_000, 6);
    expect(guardrailsWithdrawal(FIRST, FIRST / 0.037, RATE, 0.2, 0.1)).toBeCloseTo(70_000, 6);
    expect(guardrailsWithdrawal(FIRST, FIRST / 0.027, RATE, 0.2, 0.1)).toBeCloseTo(77_000, 6);
  });

  it("guardrails can be told not to cut, and cut an empty portfolio without dividing", () => {
    expect(guardrailsWithdrawal(FIRST, 1_000_000, RATE, 0.2, 0.1, false)).toBe(FIRST);
    expect(guardrailsWithdrawal(1, 0, RATE, 0.2, 0.1)).toBeCloseTo(0.9, 12);
  });
});

describe("simulate", () => {
  it("pays the same real amount under constant dollar", () => {
    const run = simulate(flat(30, 0.02), CONSTANT, 0.03, 0.021);
    expect(Array.from(run.spending).every((paid) => paid === 0.03)).toBe(true);
    expect(run.fundedYears[0]).toBe(30);
  });

  it("runs out on schedule with no growth", () => {
    // 5% a year of a portfolio that earns nothing lasts 20 years exactly, so the 20th
    // withdrawal empties it and counts as a failure.
    const run = simulate(flat(25), CONSTANT, 0.05, 0.021);
    expect(run.fundedYears[0]).toBe(19);
    expect(run.spending[19]).toBeCloseTo(0.05, 10);
    expect(run.spending[20]).toBe(0);
    expect(run.balance[0]).toBe(0);
    expect(run.spending.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
  });

  it("holds the floor in a falling market and the ceiling in a rising one", () => {
    const falling = simulate(flat(10, -0.1), FLOOR_CEILING, 0.04, 0.021);
    // After a 10% loss and a 4% withdrawal the rate alone would cut about 14%.
    expect(falling.spending[1]).toBeCloseTo(0.04 * (0.9 - 0.04 * 0.95), 12);
    expect(falling.spending[9]).toBeCloseTo(0.04 * 0.85, 12);
    const rising = simulate(flat(20, 0.15), FLOOR_CEILING, 0.04, 0.021);
    expect(rising.spending[19]).toBeCloseTo(0.04 * 1.2, 12);
  });

  it("repeats guardrails cuts without limit unless a cut limit is set", () => {
    const run = simulate(flat(10, -0.12), GUARDRAILS, 0.04, 0.021);
    for (let t = 3; t < 10; t++) expect(run.spending[t] / run.spending[t - 1]).toBeCloseTo(0.9, 10);
    expect(run.spending[9]).toBeLessThan(0.04 * 0.5);

    const limited = simulate(flat(10, -0.12), { ...GUARDRAILS, cutLimit: 0.2 }, 0.04, 0.021);
    expect(Math.min(...limited.spending)).toBeCloseTo(0.04 * 0.8, 12);
  });

  it("skips the inflation raise after a loss under the full rule", () => {
    // A small real loss that is still a nominal loss, too small to reach a guardrail.
    const market: PortfolioPaths = { returns: Float64Array.of(-0.05, 0), years: 2, paths: 1 };
    expect(simulate(market, GUARDRAILS, 0.04, 0.02).spending[1]).toBeCloseTo(0.04, 12);
    expect(simulate(market, GUARDRAILS_FULL, 0.04, 0.02).spending[1]).toBeCloseTo(0.04 / 1.02, 12);
  });

  it("makes no cuts near the end under the full rule", () => {
    // 15 years or fewer left: only the skipped inflation raise reduces income.
    const run = simulate(flat(15, -0.1), GUARDRAILS_FULL, 0.04, 0.02);
    for (let t = 1; t < 5; t++) {
      expect(run.spending[t] / run.spending[t - 1]).toBeCloseTo(1 / 1.02, 10);
    }
  });

  it("agrees with successShare on which markets last", () => {
    const portfolio = generatePortfolioPaths(input, 400);
    for (const rule of [CONSTANT, FLOOR_CEILING, GUARDRAILS, GUARDRAILS_FULL]) {
      const run = simulate(portfolio, rule, 0.045, 0.021);
      const lasted = Array.from(run.fundedYears).filter((y) => y === portfolio.years).length;
      expect(successShare(portfolio, rule, 0.045, 0.021)).toBe(lasted / portfolio.paths);
    }
  });
});

describe("percentile", () => {
  it("interpolates like numpy", () => {
    const sorted = [1, 2, 3, 4];
    expect(percentile(sorted, 0)).toBe(1);
    expect(percentile(sorted, 50)).toBe(2.5);
    expect(percentile(sorted, 10)).toBeCloseTo(1.3, 12);
    expect(percentile(sorted, 100)).toBe(4);
  });
});

describe("summarize", () => {
  it("shows no variation for constant dollar", () => {
    const m = summarize(simulate(generatePortfolioPaths(input, 400), CONSTANT, 0.03, 0.021));
    expect(m.cutYears).toBe(0);
    expect(m.raiseYears).toBe(0);
    expect(m.belowFirstYears).toBe(0);
    expect(m.longestBelowPoor).toBe(0);
    expect(m.variationMedian).toBeCloseTo(0, 12);
    expect(m.lowestIncomePoor).toBeCloseTo(0.03, 12);
    expect(m.biggestDropPoor).toBe(0);
  });

  it("counts cuts and years below the first year", () => {
    const m = summarize(simulate(flat(10, -0.12), GUARDRAILS, 0.04, 0.021));
    expect(m.cutYears).toBeGreaterThan(0.7);
    expect(m.raiseYears).toBe(0);
    expect(m.everDown30).toBe(1);
    expect(m.longestBelowMedian).toBeGreaterThanOrEqual(7);
    expect(m.biggestDropPoor).toBeCloseTo(-0.1, 10);
  });

  it("does not read a failed market's last payment as a cut", () => {
    const run = simulate(flat(25), CONSTANT, 0.05, 0.021);
    const m = summarize(run);
    expect(m.success).toBe(0);
    expect(m.cutYears).toBe(0);
    expect(m.lowestIncomeMedian).toBeCloseTo(0.05, 12);
    expect(m.finalIncomeMedian).toBe(0);
    expect(m.avgIncomeMedian).toBeCloseTo(1 / 25, 10);
  });

  it("reports income bands by year, zero once the money is gone", () => {
    const bands = incomeBands(simulate(flat(25), CONSTANT, 0.05, 0.021));
    expect(bands.p50).toHaveLength(25);
    expect(bands.p50[0]).toBeCloseTo(0.05, 12);
    expect(bands.p10[24]).toBe(0);
  });
});

describe("buildRules", () => {
  it("turns the percent inputs into fractions and 100% into no cut limit", () => {
    const [constant, floorCeiling, guardrails] = buildRules(input, DEFAULT_OPTIONS);
    expect(constant).toEqual({ key: "constant", rule: { kind: "constant" } });
    expect(floorCeiling.rule).toEqual({ kind: "floorCeiling", floor: 0.15, ceiling: 0.2 });
    expect(guardrails.rule).toEqual({
      kind: "guardrails",
      band: 0.2,
      step: 0.1,
      skipInflationRaise: true,
      noCutLastYears: 15,
      cutLimit: null,
    });
    const limited = buildRules({ ...input, guardCutLimitPct: 25 }, DEFAULT_OPTIONS)[2].rule;
    expect(limited).toMatchObject({ cutLimit: 0.25 });
  });
});

describe("computeWithdrawalComparison", () => {
  const result = computeWithdrawalComparison(input, DEFAULT_OPTIONS);
  const simple: WithdrawalOptions = { ...DEFAULT_OPTIONS, skipInflationRaise: false };

  it("reproduces the Python comparison at the defaults", () => {
    // analysis/retirement/withdrawal_strategies.py, 20,000 paths: 3.79 / 4.35 / 5.81.
    expect(strategy(result, "constant").safeRate * 100).toBeCloseTo(3.79, 1);
    expect(strategy(result, "floorCeiling").safeRate * 100).toBeCloseTo(4.35, 1);
    expect(Math.abs(strategy(result, "guardrails").safeRate * 100 - 5.81)).toBeLessThan(0.15);
    for (const s of result.strategies) {
      expect(s.rate).toBe(s.safeRate);
      expect(s.metrics.success).toBeGreaterThanOrEqual(0.9);
      expect(s.metrics.success).toBeLessThan(0.902);
      expect(s.income.p50).toHaveLength(30);
    }
  });

  it("matches the SWR tool's historical table for constant dollar", () => {
    const history = generateHistoricalPaths({ ...SWR_DEFAULTS }, 10_000, 30);
    const row = SWR_ALLOCATIONS.findIndex((a) => a.label === "60/40");
    const swr = swrFromPaths(history, 0.9, [30])[row][0];
    expect(strategy(result, "constant").safeRate).toBeCloseTo(swr, 4);
  });

  it("shows the cost of the flexible rules at their safe rates", () => {
    const floorCeiling = strategy(result, "floorCeiling");
    expect(floorCeiling.metrics.lowestIncomePoor / floorCeiling.rate).toBeCloseTo(0.85, 6);
    expect(floorCeiling.metrics.everDown20).toBe(0);
    const guardrails = strategy(result, "guardrails");
    expect(guardrails.metrics.lowestIncomeMedian / guardrails.rate).toBeLessThan(0.75);
    expect(guardrails.metrics.everDown20).toBeGreaterThan(0.5);
  });

  it("gives the simple guardrails rule a far higher rate, and a cut limit a far lower one", () => {
    const noExemption = { ...input, guardNoCutYears: 0 };
    const unlimited = computeWithdrawalComparison(noExemption, simple, { paths: 2_000 });
    expect(strategy(unlimited, "guardrails").safeRate).toBeGreaterThan(0.075);
    const limited = computeWithdrawalComparison({ ...noExemption, guardCutLimitPct: 20 }, simple, {
      paths: 2_000,
    });
    const guardrails = strategy(limited, "guardrails");
    expect(guardrails.safeRate).toBeGreaterThan(strategy(limited, "constant").safeRate + 0.004);
    expect(guardrails.safeRate).toBeLessThan(0.05);
    expect(guardrails.metrics.lowestIncomePoor / guardrails.rate).toBeCloseTo(0.8, 6);
  });

  it("uses the starting rate for every strategy in same-rate mode", () => {
    const same = computeWithdrawalComparison(
      { ...input, startRate: 3.5 },
      { ...DEFAULT_OPTIONS, rateMode: "same" },
      { paths: 2_000 },
    );
    expect(same.rateMode).toBe("same");
    for (const s of same.strategies) expect(s.rate).toBeCloseTo(0.035, 12);
    // Flexibility lowers the failure rate at the same starting point.
    expect(strategy(same, "floorCeiling").metrics.success).toBeGreaterThan(
      strategy(same, "constant").metrics.success,
    );
    expect(strategy(same, "guardrails").safeRate).toBeGreaterThan(0.035);
  });

  it("is deterministic and responds to the allocation and the horizon", () => {
    const again = computeWithdrawalComparison(input, DEFAULT_OPTIONS);
    expect(again).toEqual(result);
    const longer = computeWithdrawalComparison({ ...input, years: 40 }, DEFAULT_OPTIONS, {
      paths: 2_000,
    });
    expect(strategy(longer, "constant").safeRate).toBeLessThan(
      strategy(result, "constant").safeRate,
    );
    const bonds = computeWithdrawalComparison({ ...input, equityPct: 0 }, DEFAULT_OPTIONS, {
      paths: 2_000,
    });
    expect(strategy(bonds, "constant").safeRate).toBeLessThan(
      strategy(result, "constant").safeRate,
    );
    expect(bonds.equityPct).toBe(0);
  });

  it("finds a safe rate that sits on the success target", () => {
    const portfolio = generatePortfolioPaths(input, 2_000);
    const rate = safeRate(portfolio, FLOOR_CEILING, 0.9, 0.021);
    expect(successShare(portfolio, FLOOR_CEILING, rate, 0.021)).toBeGreaterThanOrEqual(0.9);
    expect(successShare(portfolio, FLOOR_CEILING, rate + 0.001, 0.021)).toBeLessThan(0.9);
  });
});
