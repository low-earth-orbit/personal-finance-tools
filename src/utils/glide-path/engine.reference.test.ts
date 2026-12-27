import { describe, expect, it } from "vitest";
import { recommendGlidePath } from "./engine";
import { DEFAULTS, MIN_GUARANTEED_INCOME } from "./presets";
import type { GlidePathInput, GlidePathReturnMode } from "./types";
import { CMA } from "@/utils/allocations";
import { sampleBlockPaths } from "@/utils/jst/blockBootstrap";
import { fillNormals } from "@/utils/rng";

/*
 * The engine splits runs at checkpoints and reuses per-path utilities for speed. This file writes
 * the same model the slow, obvious way and compares every reported figure on the same draws.
 */

const PATHS = 200; // the fewest the engine optimizes on
const STATS_PATHS = 8000;
const STEP = 5; // equity grid, % points

/** Real portfolio return at an equity weight, in a simulation year, on a path. */
type Returns = (weight: number, year: number, path: number) => number;

/** Arithmetic real mean and volatility from a nominal compound return and volatility in %. */
function realMoments(returnPct: number, volPct: number) {
  const growth = (1 + returnPct / 100) ** 2;
  const vol = volPct / 100;
  // Solve (1 + geometric) = m / sqrt(1 + (vol / m)²) for the arithmetic growth factor m.
  const m = Math.sqrt((growth + Math.sqrt(growth ** 2 + 4 * growth * vol ** 2)) / 2);
  const inflation = 1 + DEFAULTS.inflation / 100;
  return { mean: m / inflation - 1, vol: vol / inflation };
}

/**
 * The year-to-year correlation at which ten years' returns spread `ratio` times as widely (in
 * variance) as ten independent years: the sum of the 10 × 10 correlation matrix, over 10.
 */
function yearlyCorrelation(ratio: number) {
  let [low, high] = [-0.95, 0.95];
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    let sum = 0;
    for (let a = 0; a < 10; a++) for (let b = 0; b < 10; b++) sum += middle ** Math.abs(a - b);
    if (sum / 10 < ratio) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

function drawReturns(input: GlidePathInput, mode: GlidePathReturnMode, seed: number, n: number) {
  const years = input.planningAge - input.startAge;
  const borrow = input.borrowCost / 100;
  const mix = (equity: (k: number) => number, bond: (k: number) => number): Returns => {
    return (w, year, path) => {
      const k = year * n + path;
      return w * equity(k) + (1 - w) * (w > 1 ? borrow : bond(k));
    };
  };
  if (mode === "forward-block") {
    const { eqPaths, bdPaths } = sampleBlockPaths(years, n, seed >>> 0);
    return mix(
      (k) => eqPaths[k],
      (k) => bdPaths[k],
    );
  }
  const stock = realMoments(CMA.stockReturn, CMA.stockVol);
  const bond = realMoments(CMA.bondReturn, CMA.bondVol);
  const [a, b] = [yearlyCorrelation(input.stockVr), yearlyCorrelation(input.bondVr)];
  const [stockLeft, bondLeft] = [Math.sqrt(1 - a * a), Math.sqrt(1 - b * b)];
  // Shocks correlate more than returns do when the two assets' memories differ.
  const shock = (CMA.correlation * (1 - a * b)) / (stockLeft * bondLeft);
  // Each year takes `n` consecutive numbers from its asset's stream, one per path.
  const z1 = fillNormals(seed >>> 0, years * n);
  const z2 = fillNormals((seed ^ 0x1b873593) >>> 0, years * n);
  const equities = new Float64Array(years * n);
  const bonds = new Float64Array(years * n);
  for (let path = 0; path < n; path++) {
    let [x, y] = [0, 0]; // each asset's standardized distance from its mean
    for (let year = 0; year < years; year++) {
      const [e1, e2] = [z1[year * n + path], z2[year * n + path]];
      const rho = year === 0 ? CMA.correlation : shock;
      const e = rho * e1 + Math.sqrt(1 - rho * rho) * e2;
      x = year === 0 ? e1 : a * x + stockLeft * e1;
      y = year === 0 ? e : b * y + bondLeft * e;
      equities[year * n + path] = stock.mean + stock.vol * x;
      bonds[year * n + path] = bond.mean + bond.vol * y;
    }
  }
  return mix(
    (k) => equities[k],
    (k) => bonds[k],
  );
}

function percentile(values: number[], q: number) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = q * (sorted.length - 1);
  const low = Math.floor(at);
  const high = Math.min(low + 1, sorted.length - 1);
  return sorted[low] + (at - low) * (sorted[high] - sorted[low]);
}

/** Every path, every year, no shortcuts. */
function simulate(input: GlidePathInput, weights: number[], returns: Returns, n: number) {
  const saving = input.retirementAge - input.startAge;
  const retired = input.planningAge - input.retirementAge;
  const rate = input.withdrawalRate / 100;
  const income: number[] = [];
  const atRetirement: number[] = [];
  const atEnd: number[] = [];
  let utility = 0;
  let short = 0;
  for (let path = 0; path < n; path++) {
    let balance = input.startSavings;
    for (let year = 0; year < saving; year++) {
      const r = returns(weights[year], year, path);
      balance = Math.max(balance * (1 + r), 0) + input.annualContribution * (1 + r / 2);
    }
    atRetirement.push(balance);
    const first = rate * balance;
    const least = first * (1 - input.floorPct / 100);
    const most = first * (1 + input.ceilingPct / 100);
    let paidSoFar = 0;
    let ranShort = first <= 0;
    for (let t = 0; t < retired; t++) {
      const r = returns(weights[saving + t], saving + t, path);
      const planned = Math.min(Math.max(rate * balance, least), most);
      const affordable = Math.max(balance * (1 + r), 0) / (1 + r / 2);
      const paid = Math.min(planned, affordable);
      if (planned > affordable) ranShort = true;
      balance = planned > affordable ? 0 : balance * (1 + r) - paid * (1 + r / 2);
      const started = input.retirementAge + t >= input.guaranteedStartAge;
      const received = paid + (started ? input.guaranteedIncome : 0);
      const lowest = Math.min(input.guaranteedIncome, MIN_GUARANTEED_INCOME);
      const scored = started ? received : Math.max(received, lowest);
      utility += (input.beta ** t * scored ** (1 - input.gamma)) / (1 - input.gamma);
      paidSoFar += received;
    }
    income.push(paidSoFar / retired);
    atEnd.push(balance);
    if (ranShort) short++;
  }
  let discount = 0;
  for (let t = 0; t < retired; t++) discount += input.beta ** t;
  const perYear = utility / n / discount;
  return {
    utility,
    ce: ((1 - input.gamma) * perYear) ** (1 / (1 - input.gamma)),
    shortfall: short / n,
    medianIncome: percentile(income, 0.5),
    badCaseIncome: percentile(income, 0.05),
    retirementBalance: percentile(atRetirement, 0.5),
    finalBalance: percentile(atEnd, 0.5),
  };
}

/** Index of the highest score. */
const best = (scores: number[]) => scores.indexOf(Math.max(...scores));

function bestConstant(input: GlidePathInput, returns: Returns, n: number) {
  const years = input.planningAge - input.startAge;
  const scores: number[] = [];
  for (let pct = 0; pct <= input.maxEquityPct; pct += STEP) {
    scores.push(simulate(input, Array(years).fill(pct / 100), returns, n).utility);
  }
  return best(scores) * STEP;
}

/** Per-year weights of a two-number allocation given in %. */
function phases(input: GlidePathInput, working: number, retirement: number) {
  return [
    ...Array<number>(input.retirementAge - input.startAge).fill(working / 100),
    ...Array<number>(input.planningAge - input.retirementAge).fill(retirement / 100),
  ];
}

/** Coordinate ascent over the pair, from the best constant weight, simulating the whole life. */
function bestPair(input: GlidePathInput, returns: Returns, n: number, constantPct: number) {
  const pair = [constantPct, constantPct];
  for (let pass = 0; pass < 6; pass++) {
    const before = pair.join();
    for (const phase of pass % 2 ? [1, 0] : [0, 1]) {
      const scores: number[] = [];
      for (let pct = 0; pct <= input.maxEquityPct; pct += STEP) {
        pair[phase] = pct;
        scores.push(simulate(input, phases(input, pair[0], pair[1]), returns, n).utility);
      }
      pair[phase] = best(scores) * STEP;
    }
    if (pair.join() === before) break;
  }
  return pair;
}

/** Coordinate ascent from the best constant weight, simulating the whole life at each try. */
function bestGlide(input: GlidePathInput, returns: Returns) {
  const saving = input.retirementAge - input.startAge;
  const years = input.planningAge - input.startAge;
  const steps: number[] = []; // length in years of each glide step
  for (let year = 0; year < years; year += steps[steps.length - 1]) {
    steps.push(Math.min(input.interval, (year < saving ? saving : years) - year));
  }
  const chosen: number[] = steps.map(() => bestConstant(input, returns, PATHS));
  const weights = () => steps.flatMap((length, s) => Array<number>(length).fill(chosen[s] / 100));
  for (let pass = 0; pass < 6; pass++) {
    const before = chosen.join();
    for (let k = 0; k < steps.length; k++) {
      const s = pass % 2 ? steps.length - 1 - k : k; // passes alternate direction
      const scores: number[] = [];
      for (let pct = 0; pct <= input.maxEquityPct; pct += STEP) {
        chosen[s] = pct;
        scores.push(simulate(input, weights(), returns, PATHS).utility);
      }
      chosen[s] = best(scores) * STEP;
    }
    if (chosen.join() === before) break;
  }
  return weights();
}

describe("recommendGlidePath against a plain simulation of the same draws", () => {
  // All retire before guaranteed income starts, and all run out on some paths.
  const early = { startAge: 50, retirementAge: 60, guaranteedStartAge: 65, planningAge: 85 };
  const cases: [string, Partial<GlidePathInput>, GlidePathReturnMode, number][] = [
    ["constant dollars, simulated", { ...early, withdrawalRate: 5 }, "simulated", 0],
    [
      "guaranteed income below the app's minimum, independent years",
      {
        ...early,
        withdrawalRate: 5,
        guaranteedIncome: 5_000,
        startSavings: 0,
        stockVr: 1,
        bondVr: 1,
      },
      "simulated",
      0,
    ],
    [
      "leverage with persistent stocks and mean-reverting bonds",
      { ...early, withdrawalRate: 6, maxEquityPct: 150, gamma: 2, stockVr: 1.6, bondVr: 0.6 },
      "simulated",
      1,
    ],
    [
      "floor and ceiling with leverage, historical sequences, re-rolled",
      {
        ...early,
        guaranteedStartAge: 72, // late enough that some paths run out first
        withdrawalRate: 8,
        floorPct: 15,
        ceilingPct: 20,
        maxEquityPct: 150,
        gamma: 3,
      },
      "forward-block",
      3, // a draw whose selection and reporting samples prefer different constant weights
    ],
  ];

  it.each(cases)(
    "%s",
    (_name, overrides, mode, seed) => {
      const input: GlidePathInput = {
        ...DEFAULTS,
        startSavings: 300_000,
        numPaths: PATHS,
        ...overrides,
        retirementMaxEquityPct: overrides.maxEquityPct ?? DEFAULTS.maxEquityPct,
      };
      const result = recommendGlidePath(input, undefined, seed, mode);

      // Three separate samples: to optimize, to pick the constant weight, and to report.
      const draw = (base: number, step: number, n: number) =>
        drawReturns(input, mode, base + Math.imul(seed, step), n);
      const glide = bestGlide(input, draw(0x9e3779b9, 0x9e3779b9, PATHS));
      const selection = draw(0xc2b2ae35, 0x27d4eb2f, STATS_PATHS);
      const constantPct = bestConstant(input, selection, STATS_PATHS);
      const pair = bestPair(input, selection, STATS_PATHS, constantPct);
      const reported = draw(0x85ebca6b, 0x85ebca6b, STATS_PATHS);

      expect(result.equityByYear.map((w) => Math.round(w * 100))).toEqual(
        glide.map((w) => Math.round(w * 100)),
      );
      expect(result.flatEquityPct).toBe(constantPct);
      expect([result.twoNumber.workingPct, result.twoNumber.retirementPct]).toEqual(pair);

      const g = simulate(input, glide, reported, STATS_PATHS);
      const c = simulate(
        input,
        glide.map(() => constantPct / 100),
        reported,
        STATS_PATHS,
      );
      const two = simulate(input, phases(input, pair[0], pair[1]), reported, STATS_PATHS);
      expect(g.shortfall).toBeGreaterThan(0);
      // The engine rounds dollars to $1 and shortfall to 0.01 points.
      const dollars: [number, number][] = [
        [result.ceIncome, g.ce],
        [result.medianIncome, g.medianIncome],
        [result.badCaseIncome, g.badCaseIncome],
        [result.medianRetirementBalance, g.retirementBalance],
        [result.medianBequest, g.finalBalance],
        [result.flatCeIncome, c.ce],
        [result.flatMedianIncome, c.medianIncome],
        [result.flatBadCaseIncome, c.badCaseIncome],
        [result.flatMedianRetirementBalance, c.retirementBalance],
        [result.flatMedianBequest, c.finalBalance],
        [result.twoNumber.ceIncome, two.ce],
        [result.twoNumber.medianIncome, two.medianIncome],
        [result.twoNumber.badCaseIncome, two.badCaseIncome],
        [result.twoNumber.medianRetirementBalance, two.retirementBalance],
        [result.twoNumber.medianBequest, two.finalBalance],
      ];
      for (const [engine, plain] of dollars) expect(Math.abs(engine - plain)).toBeLessThan(0.51);
      // One path in 8,000 is 0.0125 points, so a share can sit exactly between two rounded values.
      expect(Math.abs(result.depletion - g.shortfall)).toBeLessThan(0.000051);
      expect(Math.abs(result.flatDepletion - c.shortfall)).toBeLessThan(0.000051);
      expect(Math.abs(result.twoNumber.depletion - two.shortfall)).toBeLessThan(0.000051);
      // The plans differ, so a figure copied from one to another would be caught.
      expect(new Set([g.ce, c.ce, two.ce]).size).toBe(3);
    },
    60_000,
  );
});
