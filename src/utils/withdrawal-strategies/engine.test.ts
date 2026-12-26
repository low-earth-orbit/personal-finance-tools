import { describe, expect, it } from "vitest";
import {
  amortizationRate,
  buildRules,
  computeWithdrawalComparison,
  dynamicSpendingWithdrawal,
  floorCeilingWithdrawal,
  generatePortfolioPaths,
  guardrailsWithdrawal,
  hasRun,
  impliedReturn,
  incomeBands,
  medianCompoundReturn,
  percentile,
  safeRate,
  simulate,
  successShare,
  summarize,
  variablePercentageSchedule,
  type PortfolioPaths,
} from "./engine";
import { DEFAULT_OPTIONS, DEFAULTS } from "./presets";
import type {
  RanStrategy,
  StrategyKey,
  StrategyRule,
  WithdrawalInput,
  WithdrawalOptions,
} from "./types";
import {
  SWR_ALLOCATIONS,
  computeSwrTable,
  generateHistoricalPaths,
  swrFromPaths,
} from "@/utils/swr/engine";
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
const VARIABLE: StrategyRule = { kind: "variablePercentage" };
const DYNAMIC: StrategyRule = { kind: "dynamicSpending", yearlyCut: 0.025, yearlyRaise: 0.05 };

/** One market with the same real return every year. */
const flat = (years: number, value = 0): PortfolioPaths => ({
  returns: new Float64Array(years).fill(value),
  years,
  paths: 1,
});

type Comparison = ReturnType<typeof computeWithdrawalComparison>;
/** A strategy with both safe rates found and a run to read. */
type Found = RanStrategy & { safeRate: number; incomeSafeRate: number };

/** The strategy by key; throws when it has no rate, which most tests do not expect. */
const strategy = (result: Comparison, key: StrategyKey): Found => {
  const s = result.strategies.find((x) => x.key === key)!;
  if (!hasRun(s) || s.safeRate == null || s.incomeSafeRate == null) {
    throw new Error(`${key} has no rate`);
  }
  return s as Found;
};
const every = (result: Comparison): Found[] =>
  result.strategies.map((s) => strategy(result, s.key));

describe("withdrawal rules", () => {
  // $2 million at 3.5% is $70,000 in year one; amounts are in real dollars.
  const FIRST = 70_000;
  const RATE = 0.035;

  it("floor and ceiling takes the rate within the limits", () => {
    expect(floorCeilingWithdrawal(1_900_000, FIRST, RATE, 0.15, 0.2)).toBeCloseTo(66_500, 6);
    expect(floorCeilingWithdrawal(1_600_000, FIRST, RATE, 0.15, 0.2)).toBeCloseTo(59_500, 6);
    expect(floorCeilingWithdrawal(3_000_000, FIRST, RATE, 0.15, 0.2)).toBeCloseTo(84_000, 6);
  });

  it("dynamic spending takes the rate within the limits on last year's amount", () => {
    // 3.5% of the portfolio, held to 2.5% below and 5% above last year's $70,000.
    expect(dynamicSpendingWithdrawal(FIRST, 2_040_000, RATE, 0.025, 0.05)).toBeCloseTo(71_400, 6);
    expect(dynamicSpendingWithdrawal(FIRST, 1_600_000, RATE, 0.025, 0.05)).toBeCloseTo(68_250, 6);
    expect(dynamicSpendingWithdrawal(FIRST, 3_000_000, RATE, 0.025, 0.05)).toBeCloseTo(73_500, 6);
    // The limits follow income: a second bad year cuts from the lower amount.
    expect(dynamicSpendingWithdrawal(68_250, 1_500_000, RATE, 0.025, 0.05)).toBeCloseTo(
      66_543.75,
      6,
    );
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

describe("variable percentage", () => {
  it("takes an equal share of the years left when it plans on no growth", () => {
    expect(amortizationRate(0, 30)).toBeCloseTo(1 / 30, 12);
    expect(amortizationRate(0, 1)).toBe(1);
    // Continuous through zero.
    expect(amortizationRate(1e-7, 30)).toBeCloseTo(1 / 30, 6);
  });

  it("plans a higher share for a higher return and for fewer years", () => {
    expect(amortizationRate(0.03, 30)).toBeGreaterThan(amortizationRate(0.01, 30));
    expect(amortizationRate(0.03, 20)).toBeGreaterThan(amortizationRate(0.03, 30));
    // One year left: everything, allowing for the mid-year withdrawal.
    expect(amortizationRate(0.03, 1)).toBeCloseTo(1.03 / 1.015, 12);
  });

  it("recovers the return behind a starting rate", () => {
    for (const growth of [-0.02, 0, 0.0333, 0.08]) {
      expect(impliedReturn(amortizationRate(growth, 30), 30)).toBeCloseTo(growth, 7);
    }
    const schedule = variablePercentageSchedule(0.04, 30);
    expect(schedule).toHaveLength(30);
    expect(schedule[0]).toBe(0.04);
    const growth = impliedReturn(0.04, 30);
    expect(schedule[10]).toBeCloseTo(amortizationRate(growth, 20), 12);
    for (let t = 1; t < 30; t++) expect(schedule[t]).toBeGreaterThan(schedule[t - 1]);
  });

  it("pays a level income and uses up the portfolio when the market gives the planned return", () => {
    const run = simulate(flat(20, 0.03), VARIABLE, amortizationRate(0.03, 20), 0.021);
    for (const paid of run.spending) expect(paid).toBeCloseTo(run.rate, 9);
    expect(run.fundedYears[0]).toBe(20);
    expect(run.balance[0]).toBeCloseTo(0, 9);
  });

  it("follows the market and takes what is left in the last year without failing", () => {
    const falling = simulate(flat(10, -0.1), VARIABLE, 0.08, 0.021);
    for (let t = 1; t < 9; t++) expect(falling.spending[t]).toBeLessThan(falling.spending[t - 1]);
    expect(falling.fundedYears[0]).toBe(10);
    expect(falling.balance[0]).toBe(0);
    expect(falling.spending[9]).toBeGreaterThan(0);
    expect(successShare(flat(10, -0.1), VARIABLE, 0.08, 0.021)).toBe(1);

    // A market better than planned leaves nothing behind either.
    const rising = simulate(flat(10, 0.2), VARIABLE, 0.08, 0.021);
    for (let t = 1; t < 10; t++) expect(rising.spending[t]).toBeGreaterThan(rising.spending[t - 1]);
    expect(rising.balance[0]).toBe(0);
  });

  it("lasts in every market, whatever the starting rate", () => {
    const portfolio = generatePortfolioPaths(input, 400);
    for (const rate of [0.02, 0.05, 0.15]) {
      expect(successShare(portfolio, VARIABLE, rate, 0.021)).toBe(1);
    }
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

  it("agrees with successShare on which markets last, with and without a cut limit", () => {
    const portfolio = generatePortfolioPaths(input, 400);
    for (const rule of [CONSTANT, FLOOR_CEILING, GUARDRAILS, GUARDRAILS_FULL, VARIABLE]) {
      const run = simulate(portfolio, rule, 0.045, 0.021);
      const lasted = Array.from(run.fundedYears).filter((y) => y === portfolio.years).length;
      expect(successShare(portfolio, rule, 0.045, 0.021)).toBe(lasted / portfolio.paths);
      for (const maxCut of [0.1, 0.2, 0.4]) {
        expect(successShare(portfolio, rule, 0.045, 0.021, maxCut)).toBe(
          summarize(run, maxCut).withinCut,
        );
      }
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
    const m = summarize(simulate(generatePortfolioPaths(input, 400), CONSTANT, 0.03, 0.021), 0.2);
    expect(m.cutYears).toBe(0);
    expect(m.raiseYears).toBe(0);
    expect(m.belowFirstYears).toBe(0);
    expect(m.longestBelowPoor).toBe(0);
    expect(m.variationMedian).toBeCloseTo(0, 12);
    expect(m.lowestIncomePoor).toBeCloseTo(0.03, 12);
    expect(m.biggestDropPoor).toBe(0);
  });

  it("counts cuts and years below the first year", () => {
    const m = summarize(simulate(flat(10, -0.12), GUARDRAILS, 0.04, 0.021), 0.2);
    expect(m.cutYears).toBeGreaterThan(0.7);
    expect(m.raiseYears).toBe(0);
    expect(m.everDown30).toBe(1);
    expect(m.longestBelowMedian).toBeGreaterThanOrEqual(7);
    expect(m.biggestDropPoor).toBeCloseTo(-0.1, 10);
  });

  it("counts a market as within the cut only if the money lasts and income holds", () => {
    // Guardrails in a falling market: three 10% cuts take income 27% below the first year.
    const run = simulate(flat(10, -0.12), GUARDRAILS, 0.04, 0.021);
    expect(run.fundedYears[0]).toBe(10);
    const lowest = Math.min(...run.spending) / 0.04 - 1;
    expect(summarize(run, -lowest + 0.01).withinCut).toBe(1);
    expect(summarize(run, -lowest - 0.01).withinCut).toBe(0);
    // Constant dollar never cuts, but a market in which it runs out is not within any cut.
    expect(summarize(simulate(flat(25), CONSTANT, 0.05, 0.021), 0.9).withinCut).toBe(0);
    expect(summarize(simulate(flat(25), CONSTANT, 0.03, 0.021), 0.05).withinCut).toBe(1);
  });

  it("does not read a failed market's last payment as a cut", () => {
    const run = simulate(flat(25), CONSTANT, 0.05, 0.021);
    const m = summarize(run, 0.2);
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

describe("dynamic spending", () => {
  const markets = generatePortfolioPaths(input, 400);

  it("is constant dollar when the amount may not move", () => {
    const frozen: StrategyRule = { kind: "dynamicSpending", yearlyCut: 0, yearlyRaise: 0 };
    const run = simulate(markets, frozen, 0.045, 0.021);
    const constant = simulate(markets, CONSTANT, 0.045, 0.021);
    expect(Array.from(run.spending)).toEqual(Array.from(constant.spending));
    expect(Array.from(run.fundedYears)).toEqual(Array.from(constant.fundedYears));
  });

  it("is a fixed percentage of the portfolio when the limits never bind", () => {
    const free: StrategyRule = { kind: "dynamicSpending", yearlyCut: 1, yearlyRaise: 1e6 };
    const fixed: StrategyRule = { kind: "floorCeiling", floor: 1, ceiling: 1e6 };
    const run = simulate(markets, free, 0.045, 0.021);
    const reference = simulate(markets, fixed, 0.045, 0.021);
    for (let i = 0; i < run.spending.length; i++) {
      expect(run.spending[i]).toBeCloseTo(reference.spending[i], 12);
    }
  });

  it("never moves income further than the limits in a year it pays in full", () => {
    const run = simulate(markets, DYNAMIC, 0.05, 0.021);
    let cuts = 0;
    let raises = 0;
    for (let p = 0; p < run.paths; p++) {
      for (let t = 1; t < run.fundedYears[p]; t++) {
        const change = run.spending[p * run.years + t] / run.spending[p * run.years + t - 1] - 1;
        expect(change).toBeGreaterThan(-0.025 - 1e-12);
        expect(change).toBeLessThan(0.05 + 1e-12);
        if (change < -0.0249) cuts++;
        if (change > 0.0499) raises++;
      }
    }
    // Both limits bind somewhere.
    expect(cuts).toBeGreaterThan(0);
    expect(raises).toBeGreaterThan(0);
    expect(summarize(run, 0.2).biggestDropPoor).toBeCloseTo(-0.025, 9);
  });

  it("agrees between the stored run and the success count, with and without a cut limit", () => {
    for (const rate of [0.03, 0.05, 0.07]) {
      const metrics = summarize(simulate(markets, DYNAMIC, rate, 0.021), 0.2);
      expect(successShare(markets, DYNAMIC, rate, 0.021)).toBe(metrics.success);
      expect(successShare(markets, DYNAMIC, rate, 0.021, 0.2)).toBe(metrics.withinCut);
    }
  });
});

describe("buildRules", () => {
  it("turns the percent inputs into fractions and 100% into no cut limit", () => {
    const rules = buildRules(input, DEFAULT_OPTIONS);
    expect(rules.map((r) => r.key)).toEqual([
      "constant",
      "floorCeiling",
      "dynamicSpending",
      "guardrails",
      "variablePercentage",
    ]);
    const [constant, floorCeiling, dynamic, guardrails, variable] = rules;
    expect(dynamic.rule).toEqual({ kind: "dynamicSpending", yearlyCut: 0.025, yearlyRaise: 0.05 });
    expect(variable.rule).toEqual({ kind: "variablePercentage" });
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
    const limited = buildRules({ ...input, guardCutLimitPct: 25 }, DEFAULT_OPTIONS).find(
      (r) => r.key === "guardrails",
    )!.rule;
    expect(limited).toMatchObject({ cutLimit: 0.25 });
  });
});

describe("generatePortfolioPaths", () => {
  it.each(["simulated", "historical"] as const)(
    "reuses the first years of the same %s markets for a shorter retirement",
    (returnModel) => {
      const long = generatePortfolioPaths({ ...input, years: 30 }, 50, returnModel);
      const short = generatePortfolioPaths({ ...input, years: 12 }, 50, returnModel);
      expect(short.returns).toHaveLength(50 * 12);
      for (let p = 0; p < 50; p++) {
        expect(Array.from(short.returns.subarray(p * 12, p * 12 + 12))).toEqual(
          Array.from(long.returns.subarray(p * 30, p * 30 + 12)),
        );
      }
    },
  );

  it("uses the correlation and VR(10) inputs in the simulated model only", () => {
    const changed = { ...input, correlation: -0.2, stockVr: 1.4, bondVr: 0.8 };
    expect(generatePortfolioPaths(changed, 50, "historical").returns).toEqual(
      generatePortfolioPaths(input, 50, "historical").returns,
    );
    expect(generatePortfolioPaths(changed, 50, "simulated").returns).not.toEqual(
      generatePortfolioPaths(input, 50, "simulated").returns,
    );
  });

  it("reports what each model had to adjust", () => {
    const simulated = generatePortfolioPaths(input, 50, "simulated");
    expect(simulated.flooredYears).toBe(0);
    expect(simulated.correlationClamped).toBe(false);
    // A correlation these variance ratios cannot reach caps the shock correlation.
    const extreme = { ...input, correlation: 0.9, stockVr: 0.5, bondVr: 3 };
    expect(generatePortfolioPaths(extreme, 50, "simulated").correlationClamped).toBe(true);
    const stretched = generatePortfolioPaths({ ...input, stockVol: 40 }, 50, "historical");
    expect(stretched.flooredYears).toBeGreaterThan(0);
    expect(stretched.correlationClamped).toBe(false);
  });
});

describe("computeWithdrawalComparison", () => {
  const HISTORICAL: WithdrawalOptions = { ...DEFAULT_OPTIONS, returnModel: "historical" };
  // The default model is the simulated one.
  const result = computeWithdrawalComparison(input, DEFAULT_OPTIONS);
  const history = computeWithdrawalComparison(input, HISTORICAL);
  const simple: WithdrawalOptions = { ...DEFAULT_OPTIONS, skipInflationRaise: false };

  it("reproduces the Python comparison on historical sequences", () => {
    // analysis/retirement/withdrawal_strategies.py, 20,000 paths: 3.79 / 4.35 / 5.81.
    expect(history.returnModel).toBe("historical");
    expect(strategy(history, "constant").safeRate * 100).toBeCloseTo(3.79, 1);
    expect(strategy(history, "floorCeiling").safeRate * 100).toBeCloseTo(4.35, 1);
    expect(Math.abs(strategy(history, "guardrails").safeRate * 100 - 5.81)).toBeLessThan(0.15);
    for (const s of every(history)) {
      expect(s.rate).toBe(s.safeRate);
      expect(s.income.p50).toHaveLength(30);
      // Variable percentage has no rate to search for; the others sit on the target.
      if (s.safeRateSetByMethod) continue;
      expect(s.metrics.success).toBeGreaterThanOrEqual(0.9);
      expect(s.metrics.success).toBeLessThan(0.902);
    }
  });

  it("reproduces the Python cut-limited safe rates", () => {
    // The same script: money lasts, and income is never more than 20% below the first year.
    // Historical sequences 3.79 / 4.35 / 1.70; independent years 3.90 / 4.48 / 1.93.
    expect(history.maxCutPct).toBe(20);
    expect(strategy(history, "constant").incomeSafeRate).toBe(
      strategy(history, "constant").safeRate,
    );
    expect(strategy(history, "floorCeiling").incomeSafeRate).toBe(
      strategy(history, "floorCeiling").safeRate,
    );
    expect(Math.abs(strategy(history, "guardrails").incomeSafeRate * 100 - 1.7)).toBeLessThan(0.15);
    const iid = computeWithdrawalComparison({ ...input, stockVr: 1, bondVr: 1 }, DEFAULT_OPTIONS);
    expect(Math.abs(strategy(iid, "guardrails").incomeSafeRate * 100 - 1.93)).toBeLessThan(0.15);
    // --max-cut 0.3: 2.86.
    const wider = computeWithdrawalComparison({ ...input, maxCutPct: 30 }, HISTORICAL);
    expect(Math.abs(strategy(wider, "guardrails").incomeSafeRate * 100 - 2.86)).toBeLessThan(0.15);
  });

  it("finds cut-limited safe rates that sit on the success target", () => {
    const incomeSafe = computeWithdrawalComparison(input, {
      ...DEFAULT_OPTIONS,
      rateMode: "incomeSafe",
    });
    expect(incomeSafe.rateMode).toBe("incomeSafe");
    for (const s of every(incomeSafe)) {
      expect(s.rate).toBe(s.incomeSafeRate);
      expect(s.incomeSafeRate).toBe(strategy(result, s.key).incomeSafeRate);
      expect(s.metrics.withinCut).toBeGreaterThanOrEqual(0.9);
      expect(s.metrics.withinCut).toBeLessThan(0.902);
    }
    // In the poor market income is held to the cut, for the methods the limit binds on.
    for (const key of ["dynamicSpending", "guardrails", "variablePercentage"] as const) {
      const s = strategy(incomeSafe, key);
      expect(s.incomeSafeRate).toBeLessThan(strategy(result, key).safeRate - 0.01);
      // The 10th percentile is interpolated across the boundary, hence the small allowance.
      expect(s.metrics.lowestIncomePoor / s.rate).toBeGreaterThan(0.799);
    }
  });

  it("gives a rule with its own floor inside the cut the same two safe rates", () => {
    const options = { paths: 2_000 };
    const limited = computeWithdrawalComparison(
      { ...input, guardCutLimitPct: 20 },
      DEFAULT_OPTIONS,
      options,
    );
    expect(strategy(limited, "guardrails").incomeSafeRate).toBe(
      strategy(limited, "guardrails").safeRate,
    );
    // A floor deeper than the acceptable cut is no longer enough.
    const deepFloor = computeWithdrawalComparison(
      { ...input, floorPct: 25 },
      DEFAULT_OPTIONS,
      options,
    );
    expect(strategy(deepFloor, "floorCeiling").incomeSafeRate).toBeLessThan(
      strategy(deepFloor, "floorCeiling").safeRate - 0.01,
    );
    // A wider acceptable cut never lowers a cut-limited rate.
    const wider = computeWithdrawalComparison(
      { ...input, maxCutPct: 40 },
      DEFAULT_OPTIONS,
      options,
    );
    const base = computeWithdrawalComparison(input, DEFAULT_OPTIONS, options);
    for (const s of every(wider)) {
      expect(s.incomeSafeRate).toBeGreaterThanOrEqual(strategy(base, s.key).incomeSafeRate);
    }
  });

  it("places dynamic spending between floor and ceiling and guardrails at the defaults", () => {
    // Web engine only (no Python counterpart): 5.06% simulated, 4.91% on historical sequences.
    for (const [comparison, expected] of [
      [result, 5.06],
      [history, 4.91],
    ] as const) {
      const dynamic = strategy(comparison, "dynamicSpending");
      expect(Math.abs(dynamic.safeRate * 100 - expected)).toBeLessThan(0.05);
      expect(dynamic.safeRate).toBeGreaterThan(strategy(comparison, "floorCeiling").safeRate);
      expect(dynamic.safeRate).toBeLessThan(strategy(comparison, "guardrails").safeRate);
      // Small yearly cuts add up: half the first-year income is gone in a poor market.
      expect(dynamic.metrics.biggestDropPoor).toBeCloseTo(-0.025, 9);
      expect(dynamic.metrics.lowestIncomePoor / dynamic.rate).toBeLessThan(0.55);
      expect(dynamic.incomeSafeRate).toBeLessThan(strategy(comparison, "constant").safeRate);
    }
  });

  it("starts variable percentage at the rate the method gives for the median market", () => {
    const variable = strategy(result, "variablePercentage");
    expect(result.medianReturn).toBe(medianCompoundReturn(generatePortfolioPaths(input)));
    expect(result.medianReturn * 100).toBeCloseTo(3.3, 1);
    expect(variable.safeRateSetByMethod).toBe(true);
    expect(variable.safeRate).toBe(amortizationRate(result.medianReturn, 30));
    expect(variable.assumedReturn).toBeCloseTo(result.medianReturn, 9);
    // It never runs out, spends the portfolio down, and its income moves with the market.
    expect(variable.metrics.success).toBe(1);
    expect(variable.metrics.leftMedian).toBe(0);
    expect(variable.metrics.leftStrong).toBe(0);
    expect(variable.metrics.lowestIncomePoor / variable.rate).toBeLessThan(0.7);
    // Level in the median market, to within a few percent of the first year.
    expect(variable.income.p50[14] / variable.rate).toBeGreaterThan(0.95);
    expect(variable.income.p50[14] / variable.rate).toBeLessThan(1.05);
    for (const s of every(result)) {
      if (s.key !== "variablePercentage") {
        expect(s.safeRateSetByMethod).toBe(false);
        expect(s.assumedReturn).toBeNull();
      }
    }
  });

  it("reproduces the Python comparison with independent years", () => {
    // The same script with --model iid: 3.90 / 4.49 / 6.08. A VR(10) of 1 is no memory.
    const iid = computeWithdrawalComparison({ ...input, stockVr: 1, bondVr: 1 }, DEFAULT_OPTIONS);
    expect(iid.returnModel).toBe("simulated");
    expect(strategy(iid, "constant").safeRate * 100).toBeCloseTo(3.9, 1);
    expect(strategy(iid, "floorCeiling").safeRate * 100).toBeCloseTo(4.49, 1);
    expect(Math.abs(strategy(iid, "guardrails").safeRate * 100 - 6.08)).toBeLessThan(0.15);
  });

  it("matches the SWR tool's historical table for constant dollar", () => {
    const paths = generateHistoricalPaths({ ...SWR_DEFAULTS }, 10_000, 30);
    const row = SWR_ALLOCATIONS.findIndex((a) => a.label === "60/40");
    const swr = swrFromPaths(paths, 0.9, [30])[row][0];
    expect(strategy(history, "constant").safeRate).toBeCloseTo(swr, 4);
  });

  it("matches the SWR tool's simulated table for constant dollar", () => {
    // The table as the SWR page computes it, from its own defaults (the same correlation and VRs).
    const table = computeSwrTable({ ...SWR_DEFAULTS });
    const cell = (label: string, years: number) =>
      table.rates[table.allocations.findIndex((a) => a.label === label)][
        table.horizons.indexOf(years)
      ];
    expect(strategy(result, "constant").safeRate).toBeCloseTo(cell("60/40", 30), 4);
    const other = computeWithdrawalComparison(
      { ...input, equityPct: 80, years: 45 },
      DEFAULT_OPTIONS,
    );
    expect(strategy(other, "constant").safeRate).toBeCloseTo(cell("80/20", 45), 4);
  });

  it("responds to the variance ratios in the simulated model", () => {
    // Persistent bond returns widen long-run outcomes, so an all-bond portfolio supports less.
    const bonds = { ...input, equityPct: 0 };
    const persistent = computeWithdrawalComparison({ ...bonds, bondVr: 2.5 }, DEFAULT_OPTIONS, {
      paths: 2_000,
    });
    const memoryless = computeWithdrawalComparison({ ...bonds, bondVr: 1 }, DEFAULT_OPTIONS, {
      paths: 2_000,
    });
    expect(strategy(persistent, "constant").safeRate).toBeLessThan(
      strategy(memoryless, "constant").safeRate - 0.002,
    );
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
    for (const s of every(same)) expect(s.rate).toBeCloseTo(0.035, 12);
    // Variable percentage starts there too, by planning on the return that gives that rate.
    expect(strategy(same, "variablePercentage").assumedReturn).toBeCloseTo(
      impliedReturn(0.035, 30),
      12,
    );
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
    const rate = safeRate(portfolio, FLOOR_CEILING, 0.9, 0.021)!;
    expect(successShare(portfolio, FLOOR_CEILING, rate, 0.021)).toBeGreaterThanOrEqual(0.9);
    expect(successShare(portfolio, FLOOR_CEILING, rate + 0.001, 0.021)).toBeLessThan(0.9);
  });
});

describe("no rate meets the target", () => {
  const options = { paths: 2_000 };

  it("returns null from the search when even the lowest rate misses", () => {
    const portfolio = generatePortfolioPaths(input, 2_000);
    // The 15% floor is reached whenever the portfolio falls that far, whatever the start.
    expect(successShare(portfolio, FLOOR_CEILING, 0.001, 0.021, 0.05)).toBeLessThan(0.9);
    expect(safeRate(portfolio, FLOOR_CEILING, 0.9, 0.021, 0.05)).toBeNull();
    // The plain safe rate, and a cut the floor is inside, are found as before.
    expect(safeRate(portfolio, FLOOR_CEILING, 0.9, 0.021)).toBeGreaterThan(0.04);
    expect(safeRate(portfolio, FLOOR_CEILING, 0.9, 0.021, 0.15)).toBe(
      safeRate(portfolio, FLOOR_CEILING, 0.9, 0.021),
    );
  });

  it("reports no cut-limited rate, and runs nothing at it", () => {
    const narrow = { ...input, maxCutPct: 5 };
    const safe = computeWithdrawalComparison(narrow, DEFAULT_OPTIONS, options);
    const floorCeiling = safe.strategies.find((s) => s.key === "floorCeiling")!;
    expect(floorCeiling.safeRate).toBeGreaterThan(0.04);
    expect(floorCeiling.incomeSafeRate).toBeNull();
    // At its own safe rate it is still run.
    expect(hasRun(floorCeiling)).toBe(true);

    const limited = computeWithdrawalComparison(
      narrow,
      { ...DEFAULT_OPTIONS, rateMode: "incomeSafe" },
      options,
    );
    const unrun = limited.strategies.find((s) => s.key === "floorCeiling")!;
    expect(unrun.rate).toBeNull();
    expect(unrun.metrics).toBeNull();
    expect(unrun.income).toBeNull();
    expect(hasRun(unrun)).toBe(false);
    // Constant dollar never cuts, so it is unaffected.
    const constant = strategy(limited, "constant");
    expect(constant.rate).toBe(constant.safeRate);
    expect(constant.metrics.withinCut).toBeGreaterThanOrEqual(0.9);
  });

  it("reports no safe rate when a market can lose everything too often", () => {
    // 100% stocks at 40% volatility: more than 1 market in 100 has a year at -100% or worse.
    const wild = computeWithdrawalComparison(
      { ...input, equityPct: 100, stockVol: 40, successRate: 99 },
      DEFAULT_OPTIONS,
      options,
    );
    for (const key of ["constant", "floorCeiling", "dynamicSpending", "guardrails"] as const) {
      const s = wild.strategies.find((x) => x.key === key)!;
      expect(s.safeRate).toBeNull();
      expect(s.incomeSafeRate).toBeNull();
      expect(hasRun(s)).toBe(false);
    }
    // Variable percentage is not searched, and here it runs out in some markets too.
    const variable = wild.strategies.find((s) => s.key === "variablePercentage")!;
    expect(variable.safeRateSetByMethod).toBe(true);
    expect(hasRun(variable) && variable.metrics.success).toBeLessThan(1);
    // Its figure is the method's own rate, so the share it lasts in is reported beside it.
    expect(variable.safeRateSuccess).toBeLessThan(0.99);
    expect(variable.safeRateSuccess).toBe(hasRun(variable) && variable.metrics.success);
  });

  it("reports how often variable percentage lasts at its own rate, and nothing for a search", () => {
    const comparison = computeWithdrawalComparison(input, DEFAULT_OPTIONS, options);
    for (const s of comparison.strategies) {
      if (s.key === "variablePercentage") expect(s.safeRateSuccess).toBe(1);
      else expect(s.safeRateSuccess).toBeNull();
    }
    // It is the share at the method's rate, whatever rate the comparison runs at.
    const same = computeWithdrawalComparison(
      { ...input, equityPct: 100, stockVol: 40, startRate: 15 },
      { ...DEFAULT_OPTIONS, rateMode: "same" },
      options,
    );
    const variable = same.strategies.find((s) => s.key === "variablePercentage")!;
    const markets = generatePortfolioPaths({ ...input, equityPct: 100, stockVol: 40 }, 2_000);
    expect(variable.rate).toBe(0.15);
    expect(variable.safeRateSuccess).toBeLessThan(1);
    expect(variable.safeRateSuccess).toBe(
      successShare(markets, VARIABLE, variable.safeRate!, 0.021),
    );
  });

  it("echoes whether guardrails skips inflation raises", () => {
    const small = { paths: 200 };
    expect(computeWithdrawalComparison(input, DEFAULT_OPTIONS, small).guardrailsSkipsRaises).toBe(
      true,
    );
    expect(
      computeWithdrawalComparison(input, { ...DEFAULT_OPTIONS, skipInflationRaise: false }, small)
        .guardrailsSkipsRaises,
    ).toBe(false);
    // With no inflation there is no raise to skip.
    expect(
      computeWithdrawalComparison({ ...input, inflationRate: 0 }, DEFAULT_OPTIONS, small)
        .guardrailsSkipsRaises,
    ).toBe(false);
  });

  it("echoes whether guardrails has a largest total cut", () => {
    const small = { paths: 200 };
    expect(computeWithdrawalComparison(input, DEFAULT_OPTIONS, small).guardrailsCutLimited).toBe(
      false,
    );
    expect(
      computeWithdrawalComparison({ ...input, guardCutLimitPct: 40 }, DEFAULT_OPTIONS, small)
        .guardrailsCutLimited,
    ).toBe(true);
  });
});

describe("a year that loses everything", () => {
  /** One market: `first` in year 1, then flat. */
  const market = (first: number): PortfolioPaths => {
    const returns = new Float64Array(10);
    returns[0] = first;
    return { returns, years: 10, paths: 1 };
  };

  it.each([-1, -1.5, -2, -2.5, -4])("fails every method at a %s return", (first) => {
    for (const rule of [CONSTANT, FLOOR_CEILING, DYNAMIC, GUARDRAILS_FULL, VARIABLE]) {
      const run = simulate(market(first), rule, 0.04, 0.021);
      expect(run.fundedYears[0]).toBe(0);
      expect(run.balance[0]).toBe(0);
      expect(Array.from(run.spending)).toEqual(new Array(10).fill(0));
      expect(successShare(market(first), rule, 0.04, 0.021)).toBe(0);
    }
  });

  it("still pays from what a heavy loss leaves", () => {
    const run = simulate(market(-0.9), CONSTANT, 0.04, 0.021);
    expect(run.fundedYears[0]).toBeGreaterThan(0);
    expect(run.spending[0]).toBe(0.04);
  });
});

describe("income beyond the acceptable cut", () => {
  const markets = generatePortfolioPaths(input, 1_000);

  it("is strict where the fixed 20% measure is not, so a floor at the cut counts as held", () => {
    const atCut: StrategyRule = { kind: "floorCeiling", floor: 0.2, ceiling: 0.2 };
    const metrics = summarize(simulate(markets, atCut, 0.04, 0.021), 0.2);
    expect(metrics.everDown20).toBeGreaterThan(0.1);
    expect(metrics.beyondCut).toBe(0);
    expect(metrics.withinCut).toBe(metrics.success);
  });

  it("leaves out a market with no year paid in full", () => {
    // Two markets: one flat, one that loses everything in year 1.
    const returns = new Float64Array(20);
    returns[10] = -1;
    const metrics = summarize(
      simulate({ returns, years: 10, paths: 2 }, CONSTANT, 0.04, 0.021),
      0.2,
    );
    expect(metrics.success).toBe(0.5);
    expect(metrics.beyondCut).toBe(0);
    expect(metrics.everDown10).toBe(0);
    expect(metrics.everDown30).toBe(0);
    expect(metrics.withinCut).toBe(0.5);
  });

  it("complements the within-cut share when every market lasts", () => {
    const metrics = summarize(simulate(markets, DYNAMIC, 0.03, 0.021), 0.2);
    expect(metrics.success).toBe(1);
    expect(metrics.beyondCut).toBeGreaterThan(0.1);
    expect(metrics.withinCut + metrics.beyondCut).toBeCloseTo(1, 12);
  });
});
