import { describe, expect, it } from "vitest";
import { DEFAULTS, MIN_GUARANTEED_INCOME } from "./presets";
import {
  buildEquityGrid,
  crraUtility,
  describeShape,
  recommendGlidePath,
  tieMiddleArgmax,
  type MarketAssumptions,
} from "./engine";
import type { GlidePathInput } from "./types";
import { floorCeilingWithdrawal } from "@/utils/withdrawal-strategies/engine";

// Fast settings for tests: few paths; the default glide-step interval is 5 years.
const base = (overrides: Partial<GlidePathInput> = {}): GlidePathInput => ({
  ...DEFAULTS,
  numPaths: 200,
  ...overrides,
});

describe("recommendGlidePath", () => {
  it("stays on the 5% grid without exceeding a max-equity cap", () => {
    const grid = Array.from(buildEquityGrid(1.18));

    expect(grid.at(-1)).toBe(1.15);
    expect(Math.max(...grid)).toBe(1.15);
  });

  it("returns a coherent schedule covering the full horizon", () => {
    const input = base();
    const r = recommendGlidePath(input);
    const nYears = input.planningAge - input.startAge;

    expect(r.equityByYear).toHaveLength(nYears);
    expect(r.schedule[0].ageStart).toBe(input.startAge);
    expect(r.schedule.at(-1)!.yearEnd).toBe(nYears - 1);
    // Phases labelled by the block's first year.
    expect(r.schedule[0].phase).toBe("accum");
    expect(r.schedule.at(-1)!.phase).toBe("retire");
    expect(r.params.interval).toBe(5);
    // Every weight is on the grid and within [0, maxLeverage].
    for (const w of r.equityByYear) {
      expect(w).toBeGreaterThanOrEqual(0);
      expect(w).toBeLessThanOrEqual(r.params.maxLeverage + 1e-9);
    }
  });

  it("uses the requested whole-year glide-step interval", () => {
    const r = recommendGlidePath(base({ interval: 2 }));

    expect(r.params.interval).toBe(2);
    expect(r.schedule[0]).toMatchObject({ yearStart: 0, yearEnd: 1 });
  });

  it("reports sane outcome stats", () => {
    const r = recommendGlidePath(base());
    expect(r.ceIncome).toBeGreaterThan(0);
    expect(r.depletion).toBeGreaterThanOrEqual(0);
    expect(r.depletion).toBeLessThanOrEqual(1);
    expect(r.flatDepletion).toBeGreaterThanOrEqual(0);
    expect(r.flatDepletion).toBeLessThanOrEqual(1);
    expect(r.medianRetirementBalance).toBeGreaterThan(0);
    expect(r.flatMedianRetirementBalance).toBeGreaterThan(0);
    expect(r.badCaseIncome).toBeGreaterThan(DEFAULTS.guaranteedIncome);
    expect(r.medianIncome).toBeGreaterThan(r.badCaseIncome);
    expect(r.flatMedianIncome).toBeGreaterThan(r.flatBadCaseIncome);
  });

  it("withdraws a share of the balance at retirement, so shortfall ignores the amount saved", () => {
    // Every plan scales with its savings: none is over- or under-funded. One constant weight in
    // both runs (max equity 5% leaves 0% and 5%) keeps the comparison to the spending rule.
    const plan = { maxEquityPct: 5, withdrawalRate: 5 };
    const small = recommendGlidePath(base({ ...plan, annualContribution: 1000 }));
    const large = recommendGlidePath(base({ ...plan, annualContribution: 100000 }));
    expect(small.flatEquityPct).toBe(large.flatEquityPct);
    expect(small.flatDepletion).toBeGreaterThan(0);
    expect(large.flatDepletion).toBe(small.flatDepletion);
    expect(large.flatMedianRetirementBalance / small.flatMedianRetirementBalance).toBeCloseTo(
      100,
      1,
    );
  });

  it("reports a best constant allocation the glide path barely beats", () => {
    const r = recommendGlidePath(base());
    // Flat weight is on the grid, within [0, maxLeverage].
    expect(r.flatEquityPct).toBeGreaterThanOrEqual(0);
    expect(r.flatEquityPct).toBeLessThanOrEqual(r.params.maxLeverage * 100 + 1e-9);
    expect(r.flatCeIncome).toBeGreaterThan(0);
    // The glide path is optimized over a superset of constant paths, so its
    // in-sample edge is real but small — within a few % of the flat CE income.
    expect(r.ceIncome).toBeGreaterThanOrEqual(r.flatCeIncome * 0.98);
  });

  it("keeps the raw optimized glide even when the flat edge is marginal", () => {
    const r = recommendGlidePath(base());
    expect(new Set(r.equityByYear).size).toBeGreaterThan(1);
  });

  it("is deterministic for identical inputs (seeded)", () => {
    const a = recommendGlidePath(base());
    const b = recommendGlidePath(base());
    expect(a.equityByYear).toEqual(b.equityByYear);
    expect(a.ceIncome).toBe(b.ceIncome);
  });

  it("re-rolls to a new draw per seed while staying deterministic for that seed", () => {
    const a = recommendGlidePath(base()); // seed 0 (canonical)
    const b = recommendGlidePath(base(), undefined, 1);
    const c = recommendGlidePath(base(), undefined, 1);
    // Same seed → identical result.
    expect(b.equityByYear).toEqual(c.equityByYear);
    expect(b.ceIncome).toBe(c.ceIncome);
    // The default (no seed) equals an explicit seed 0.
    expect(recommendGlidePath(base(), undefined, 0).equityByYear).toEqual(a.equityByYear);
    // A different seed is a genuinely different draw (moves at least one reported figure).
    const differs =
      a.ceIncome !== b.ceIncome ||
      a.depletion !== b.depletion ||
      JSON.stringify(a.equityByYear) !== JSON.stringify(b.equityByYear);
    expect(differs).toBe(true);
  });

  it("falls back to a bounded path count for invalid direct engine calls", () => {
    const bounded = recommendGlidePath(base({ numPaths: Number.POSITIVE_INFINITY }));
    const minimum = recommendGlidePath(base({ numPaths: 200 }));
    expect(bounded.equityByYear).toEqual(minimum.equityByYear);
    expect(bounded.ceIncome).toBe(minimum.ceIncome);
  });

  it("pays guaranteed income from retirement when it starts at or before retirement", () => {
    const r = recommendGlidePath(
      base({
        retirementAge: 55,
        guaranteedStartAge: 50,
        planningAge: 95,
        guaranteedIncome: 25000,
      }),
    );
    expect(r.params.accumYears).toBe(30);
    expect(r.params.retireYears).toBe(40);
    expect(r.params.guaranteed).toBeCloseTo(25000, 0);
    expect(r.params.guaranteedDelay).toBe(0);
  });

  it("lowers income during a guaranteed-income bridge", () => {
    const noBridge = recommendGlidePath(base({ retirementAge: 60, guaranteedStartAge: 60 }));
    const bridge = recommendGlidePath(base({ retirementAge: 60, guaranteedStartAge: 65 }));
    expect(bridge.params.guaranteedDelay).toBe(5);
    // The withdrawal does not grow to fill the bridge.
    expect(bridge.medianIncome).toBeLessThan(noBridge.medianIncome);
    expect(bridge.ceIncome).toBeLessThan(noBridge.ceIncome);
  });

  it("scores the years before guaranteed income on what they pay", () => {
    // About $12,000 a year from 55, then $40,000 more from 70.
    const plan = { retirementAge: 55, guaranteedStartAge: 70, guaranteedIncome: 40_000 };
    const r = recommendGlidePath(base({ ...plan, annualContribution: 5_000 }));
    expect(r.ceIncome).toBeLessThan(r.badCaseIncome);
  });

  it("keeps a finite score when portfolios run out before guaranteed income starts", () => {
    const r = recommendGlidePath(
      base({ retirementAge: 45, guaranteedStartAge: 65, withdrawalRate: 6 }),
      undefined,
      0,
      "forward-block",
    );
    expect(r.depletion).toBeGreaterThan(0.2);
    expect(r.ceIncome).toBeGreaterThan(MIN_GUARANTEED_INCOME);
  });

  it("reports welfare CE equal to CE income without a bequest weight", () => {
    const r = recommendGlidePath(base());
    expect(r.params.bequestWeight).toBe(0);
    expect(r.welfareCe).toBeCloseTo(r.ceIncome, 6);
    expect(r.medianBequest).toBeGreaterThan(0);
  });

  it("adds the bequest term to welfare CE when a bequest weight is set", () => {
    const r = recommendGlidePath(base({ bequestWeight: 0.5 }));
    expect(r.params.bequestWeight).toBe(0.5);
    expect(r.welfareCe).not.toBeNull();
    expect(r.welfareCe!).toBeGreaterThan(r.ceIncome);
  });

  it("uses the guaranteed income amount directly", () => {
    const r = recommendGlidePath(base({ guaranteedIncome: 36000 }));
    expect(r.params.guaranteed).toBeCloseTo(36000, 0);
  });

  it("lowers recommended equity as risk aversion rises", () => {
    const cautious = recommendGlidePath(base({ gamma: 8 }));
    const aggressive = recommendGlidePath(base({ gamma: 1 }));
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(avg(cautious.equityByYear)).toBeLessThan(avg(aggressive.equityByYear));
  });

  it("allows leverage (>100% equity) under low risk aversion and cheap borrowing", () => {
    const r = recommendGlidePath(base({ gamma: 1.5, maxEquityPct: 150, borrowCost: 0.5 }));
    expect(r.params.maxLeverage).toBeCloseTo(1.5, 6);
    expect(Math.max(...r.equityByYear)).toBeGreaterThan(1.0);
  });

  it("never exceeds a max-equity cap between grid steps", () => {
    const r = recommendGlidePath(base({ gamma: 1.5, maxEquityPct: 118, borrowCost: 0.5 }));

    expect(Math.max(...r.equityByYear)).toBeLessThanOrEqual(1.15);
    expect(r.flatEquityPct).toBeLessThanOrEqual(115);
  });

  it("keeps equity at/below 100% with no leverage", () => {
    const r = recommendGlidePath(base({ maxEquityPct: 100 }));
    expect(Math.max(...r.equityByYear)).toBeLessThanOrEqual(1.0 + 1e-9);
  });

  it("applies the retirement ceiling without limiting working years", () => {
    const input = base({
      retirementAge: 62, // intentionally splits the normal five-year cadence
      planningAge: 82,
      gamma: 1.5,
      maxEquityPct: 150,
      retirementMaxEquityPct: 50,
      borrowCost: 0.5,
    });
    const r = recommendGlidePath(input);
    const retireStart = input.retirementAge - input.startAge;
    expect(Math.max(...r.equityByYear.slice(retireStart))).toBeLessThanOrEqual(0.5 + 1e-9);
    expect(Math.max(...r.equityByYear.slice(0, retireStart))).toBeGreaterThan(0.5);
    expect(r.schedule.find((block) => block.yearStart === retireStart)?.phase).toBe("retire");
    expect(r.params.retirementMaxLeverage).toBe(0.5);
    // The two-number allocation has the same two ceilings.
    expect(r.twoNumber.workingPct).toBeGreaterThan(50);
    expect(r.twoNumber.retirementPct).toBeLessThanOrEqual(50);
  });
});

describe("recommendGlidePath (simulated memory)", () => {
  const run = (stockVr: number, bondVr: number) =>
    recommendGlidePath(base({ numPaths: 1000, stockVr, bondVr }));

  it("scores mean reversion above independent years, and those above persistence", () => {
    const [reverting, independent, persistent] = [run(0.5, 1), run(1, 1), run(2, 1)];
    expect(reverting.flatCeIncome).toBeGreaterThan(independent.flatCeIncome * 1.02);
    expect(independent.flatCeIncome).toBeGreaterThan(persistent.flatCeIncome * 1.02);
    expect(reverting.badCaseIncome).toBeGreaterThan(persistent.badCaseIncome);
    expect(persistent.params).toMatchObject({ returnMode: "simulated", stockVr: 2, bondVr: 1 });
  });

  it("draws the same working years whatever age the plan runs to", () => {
    // Equity is 0% or 5%, so the allocation cannot move the balance.
    const balance = (planningAge: number) =>
      recommendGlidePath(base({ planningAge, maxEquityPct: 5 })).flatMedianRetirementBalance;
    expect(balance(94)).toBe(balance(95));
    expect(balance(96)).toBe(balance(95));
  });

  it("holds more stocks at retirement when bond returns persist", () => {
    const atRetirement = (bondVr: number) => run(1, bondVr).equityByYear[40];
    expect(atRetirement(3)).toBeGreaterThan(atRetirement(1));
  });
});

describe("recommendGlidePath (forward-block)", () => {
  const run = (overrides: Partial<GlidePathInput> = {}, seed = 0) =>
    recommendGlidePath(base(overrides), undefined, seed, "forward-block");

  it("is deterministic per seed and reports the mode", () => {
    const a = run();
    const b = run();
    expect(a).toEqual(b);
    expect(a.params.returnMode).toBe("forward-block");
    expect(run({}, 1)).not.toEqual(a);
  });

  it("does not use the VR inputs", () => {
    const hidden = run({ stockVr: "" as unknown as number, bondVr: 3 });
    expect(hidden).toEqual(run());
    expect(hidden.params).toMatchObject({ stockVr: null, bondVr: null });
  });

  it("samples different paths from the simulated model but the same kind of result", () => {
    const block = run();
    const simulated = recommendGlidePath(base());
    expect(block.ceIncome).not.toBe(simulated.ceIncome);
    expect(block.equityByYear).toHaveLength(simulated.equityByYear.length);
    expect(block.ceIncome).toBeGreaterThan(DEFAULTS.guaranteedIncome);
    expect(block.ceIncome).toBeLessThan(block.medianIncome);
    for (const w of block.equityByYear) {
      expect(w).toBeGreaterThanOrEqual(0);
      expect(w).toBeLessThanOrEqual(1);
    }
  });

  it("reaches about the same median balance as the assumptions the history is rescaled to", () => {
    const plan = { maxEquityPct: 5, numPaths: 2000 };
    const block = run(plan);
    const simulated = recommendGlidePath(base(plan));
    const ratio = block.flatMedianRetirementBalance / simulated.flatMedianRetirementBalance;
    expect(ratio).toBeGreaterThan(0.8);
    expect(ratio).toBeLessThan(1.25);
  });

  it("borrows at the real borrowing cost above 100% equity", () => {
    const r = run({ gamma: 1.5, maxEquityPct: 150, borrowCost: 0.5 });
    expect(Math.max(...r.equityByYear)).toBeGreaterThan(1);
    expect(Math.max(...r.equityByYear)).toBeLessThanOrEqual(1.5);
  });
});

describe("spending rule", () => {
  /** One certain return on stocks and bonds, so each path is the same known schedule. */
  const certain = (nominalPct: number): MarketAssumptions => ({
    stockReturn: nominalPct,
    stockVol: 0,
    bondReturn: nominalPct,
    bondVol: 0,
    correlation: 0,
  });

  it.each([
    ["the first year's amount every year", 0, 0, 0],
    ["a cut that stops at the floor", 0, 15, 20],
    ["a raise that stops at the ceiling", 16, 15, 20],
    ["the current balance within wide limits", 0, 90, 200],
  ])("follows the withdrawal-strategies floor and ceiling: %s", (_name, returnPct, cut, raise) => {
    const plan = base({ withdrawalRate: 6, floorPct: cut, ceilingPct: raise, startAge: 45 });
    const result = recommendGlidePath(plan, certain(returnPct));

    // The engine keeps returns in single precision.
    const r = Math.fround((1 + returnPct / 100) / (1 + plan.inflation / 100) - 1);
    let balance = 0;
    for (let year = 0; year < 20; year++) {
      balance = balance * (1 + r) + plan.annualContribution * (1 + r / 2);
    }
    // Reported figures are rounded to the dollar.
    expect(result.medianRetirementBalance).toBeCloseTo(balance, 0);
    const first = 0.06 * balance;
    let total = 0;
    let short = false;
    for (let year = 0; year < 30; year++) {
      const planned = floorCeilingWithdrawal(balance, first, 0.06, cut / 100, raise / 100);
      const paid = Math.min(planned, (balance * (1 + r)) / (1 + r / 2));
      if (paid < planned) short = true;
      balance = Math.max(balance * (1 + r) - paid * (1 + r / 2), 0);
      total += plan.guaranteedIncome + paid;
    }
    expect(result.medianIncome).toBeCloseTo(total / 30, 0);
    expect(result.badCaseIncome).toBeCloseTo(total / 30, 0);
    expect(result.medianBequest).toBeCloseTo(balance, 0);
    expect(result.depletion).toBe(short ? 1 : 0);
  });

  it("counts a portfolio wiped out before retirement as a shortfall", () => {
    const plan = base({ startSavings: 100_000, annualContribution: 0 });
    const result = recommendGlidePath(plan, certain(-100));
    expect(result.medianRetirementBalance).toBe(0);
    expect(result.medianIncome).toBe(plan.guaranteedIncome);
    expect(result.depletion).toBe(1);
  });

  it("gives constant dollars the same result as negligible limits", () => {
    // Limits of 0 read a paid year's utility once per path; any other limits compute it per
    // path-year. A 1e-10% raise is the same plan.
    const exact = recommendGlidePath(base());
    const general = recommendGlidePath(base({ ceilingPct: 1e-10 }));
    expect(general.equityByYear).toEqual(exact.equityByYear);
    expect(general.ceIncome).toBeCloseTo(exact.ceIncome, 4);
    expect(general.flatEquityPct).toBe(exact.flatEquityPct);
    expect(general.depletion).toBe(exact.depletion);
  });

  it("trades a lower shortfall for the cuts the user allows", () => {
    const fixed = recommendGlidePath(base());
    const flexible = recommendGlidePath(base({ floorPct: 30 }));
    expect(flexible.flatDepletion).toBeLessThan(fixed.flatDepletion);
  });
});

describe("crraUtility", () => {
  it.each([2, 4, 8, 2.5])("matches c^(1-γ)/(1-γ) at γ = %s", (gamma) => {
    const utility = crraUtility(gamma);
    for (const c of [1, 20000, 61234.5]) {
      const expected = Math.pow(c, 1 - gamma) / (1 - gamma);
      expect(utility(c) / expected).toBeCloseTo(1, 12);
    }
  });

  it("is the logarithm at γ = 1", () => {
    expect(crraUtility(1)(50000)).toBe(Math.log(50000));
  });
});

describe("describeShape", () => {
  // 10 working years then 20 retirement years in 5-year steps.
  const blockStart = [0, 5, 10, 15, 20, 25];
  const path = (steps: number[]) => steps.flatMap((w) => Array<number>(5).fill(w));

  it("leaves the final retirement step out of the retirement slope", () => {
    const shape = describeShape(path([1, 1, 1, 1, 1, 0.2]), blockStart, 10);
    expect(shape.retireDir).toBe("Flat");
    expect(describeShape(path([1, 1, 0.5, 0.8, 1, 0.2]), blockStart, 10).retireDir).toBe("Rising");
  });

  it("keeps the final step when fewer than three retirement steps exist", () => {
    // 10 working years + 10 retirement years: two retirement steps, nothing to trim.
    const shape = describeShape(path([1, 1, 1, 0.5]), [0, 5, 10, 15], 10);
    expect(shape.retireDir).toBe("Falling");
  });

  it("finds a tent bottom before retirement", () => {
    const shape = describeShape(path([1, 0.6, 0.9, 1, 1, 1]), blockStart, 10);
    // Lowest within 15 years either side of retirement; among ties, the year nearest it.
    expect(shape.tentYear).toBe(9);
    expect(shape.accumDir).toBe("Falling");
  });

  it("prefers the retirement side on a tie and ignores the final step", () => {
    expect(describeShape(path([1, 1, 1, 1, 1, 1]), blockStart, 10).tentYear).toBe(10);
    expect(describeShape(path([0.7, 0.7, 0.7, 1, 1, 0]), blockStart, 10).tentYear).toBe(10);
  });

  it("looks no further than 15 years from retirement", () => {
    // Retirement at year 22; the 30% years (0-4) end more than 15 years before it.
    const weights = [...Array<number>(5).fill(0.3), ...Array<number>(35).fill(0.8), 0.9, 0.9];
    expect(describeShape(weights, [0, 5, 22, 30, 40], 22).tentYear).toBe(22);
    // Moved inside the window, the same dip is the tent.
    const near = [
      ...Array<number>(10).fill(0.8),
      ...Array<number>(5).fill(0.3),
      ...weights.slice(15),
    ];
    expect(describeShape(near, [0, 10, 15, 22, 30, 40], 22).tentYear).toBe(14);
  });
});

describe("tieMiddleArgmax", () => {
  it("returns the unique maximum", () => {
    expect(tieMiddleArgmax([1, 3, 2])).toBe(1);
  });
  it("takes the middle of a tied run", () => {
    expect(tieMiddleArgmax([5, 5, 5, 5, 5])).toBe(2);
    expect(tieMiddleArgmax([1, 4, 4, 4, 4])).toBe(3);
  });
});

describe("hidden form fields", () => {
  it("does not let an invalid unused borrow cost reach the engine", () => {
    const clean = { ...DEFAULTS, maxEquityPct: 100, numPaths: 200 };
    const dirty = { ...clean, borrowCost: Number.NaN };
    expect(recommendGlidePath(dirty)).toEqual(recommendGlidePath(clean));
  });
});
