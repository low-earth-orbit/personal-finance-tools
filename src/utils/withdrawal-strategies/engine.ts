import { generateHistoricalPaths } from "@/utils/swr/engine";
import { DEFAULTS as SWR_DEFAULTS } from "@/utils/swr/presets";
import { POOR_MARKET_PERCENTILE, WITHDRAWAL_PATHS } from "./presets";
import type {
  IncomeBands,
  StrategyKey,
  StrategyMetrics,
  StrategyResult,
  StrategyRule,
  WithdrawalInput,
  WithdrawalOptions,
  WithdrawalResult,
} from "./types";

/**
 * Withdrawal strategies compared over the same markets: constant dollar, floor and ceiling, and
 * guardrails. A port of `analysis/retirement/withdrawal_strategies.py`; see
 * `docs/withdrawal-strategies/methodology.md`.
 *
 * Everything is in real (inflation-adjusted) dollars per $1 of starting portfolio. Every strategy
 * takes `rate` in year 1. The balance recursion is the mid-year one of the SWR engines:
 * B' = B(1 + r) - W(1 + r/2). A market fails when the balance reaches zero: the last, partial
 * withdrawal is paid and income is zero from then on.
 */

const TOLERANCE = 1e-9;
const SAFE_RATE_MIN = 0.001;
const SAFE_RATE_MAX = 0.5;
const SAFE_RATE_ITERATIONS = 26;

/** Real returns of the stock/bond mix, indexed [path * years + t]. */
export interface PortfolioPaths {
  returns: Float64Array;
  years: number;
  paths: number;
}

/** `rate x balance`, kept within `[-floor, +ceiling]` of the first-year amount. */
export function floorCeilingWithdrawal(
  balance: number,
  first: number,
  rate: number,
  floor: number,
  ceiling: number,
): number {
  return Math.min(Math.max(rate * balance, (1 - floor) * first), (1 + ceiling) * first);
}

/**
 * Last year's amount, cut or raised by `step` when its share of the balance has drifted more than
 * `band` (as a fraction of `rate`) above or below the starting rate. Amounts are compared, not
 * shares, so an empty portfolio needs no division.
 */
export function guardrailsWithdrawal(
  previous: number,
  balance: number,
  rate: number,
  band: number,
  step: number,
  allowCut: boolean = true,
): number {
  if (previous > (1 + band) * rate * balance) return allowCut ? previous * (1 - step) : previous;
  if (previous < (1 - band) * rate * balance) return previous * (1 + step);
  return previous;
}

/** The amount a rule plans to take in year `t` (0-based, t >= 1). */
function plannedWithdrawal(
  rule: StrategyRule,
  previous: number,
  balance: number,
  rate: number,
  t: number,
  years: number,
  previousReturn: number,
  inflation: number,
): number {
  if (rule.kind === "constant") return previous;
  if (rule.kind === "floorCeiling") {
    return floorCeilingWithdrawal(balance, rate, rate, rule.floor, rule.ceiling);
  }
  let planned = previous;
  // Guyton-Klinger inflation rule: no raise after a nominal loss while the withdrawal is above
  // the starting rate. In real dollars a skipped raise is a cut by the inflation rate.
  if (
    rule.skipInflationRaise &&
    (1 + previousReturn) * (1 + inflation) < 1 &&
    planned > rate * balance
  ) {
    planned /= 1 + inflation;
  }
  planned = guardrailsWithdrawal(
    planned,
    balance,
    rate,
    rule.band,
    rule.step,
    t < years - rule.noCutLastYears,
  );
  if (rule.cutLimit != null) planned = Math.max(planned, (1 - rule.cutLimit) * rate);
  return planned;
}

export interface SimulationRun {
  rate: number;
  years: number;
  paths: number;
  /** Real withdrawal paid, indexed [path * years + t]. */
  spending: Float64Array;
  /** Per path, the number of years paid in full; equal to `years` when the money lasted. */
  fundedYears: Int32Array;
  /** Per path, the real ending balance. */
  balance: Float64Array;
}

/** Run one rule at one starting rate over every path. */
export function simulate(
  portfolio: PortfolioPaths,
  rule: StrategyRule,
  rate: number,
  inflation: number,
): SimulationRun {
  const { returns, years, paths } = portfolio;
  const spending = new Float64Array(paths * years);
  const fundedYears = new Int32Array(paths);
  const ending = new Float64Array(paths);

  for (let p = 0; p < paths; p++) {
    const base = p * years;
    let balance = 1;
    let planned = rate;
    let funded = 0;
    for (let t = 0; t < years; t++) {
      const r = returns[base + t];
      if (t > 0) {
        planned = plannedWithdrawal(
          rule,
          planned,
          balance,
          rate,
          t,
          years,
          returns[base + t - 1],
          inflation,
        );
      }
      const affordable = (balance * (1 + r)) / (1 + r / 2);
      // Paid in full only if something is left afterwards; otherwise the path fails here.
      if (planned < affordable) {
        spending[base + t] = planned;
        balance = balance * (1 + r) - planned * (1 + r / 2);
        funded++;
      } else {
        spending[base + t] = Math.max(affordable, 0);
        balance = 0;
        break;
      }
    }
    fundedYears[p] = funded;
    ending[p] = balance;
  }

  return { rate, years, paths, spending, fundedYears, balance: ending };
}

/** Share of paths in which the money lasts; the same recursion as `simulate`, nothing stored. */
export function successShare(
  portfolio: PortfolioPaths,
  rule: StrategyRule,
  rate: number,
  inflation: number,
): number {
  const { returns, years, paths } = portfolio;
  let lasted = 0;
  for (let p = 0; p < paths; p++) {
    const base = p * years;
    let balance = 1;
    let planned = rate;
    let alive = true;
    for (let t = 0; t < years; t++) {
      const r = returns[base + t];
      if (t > 0) {
        planned = plannedWithdrawal(
          rule,
          planned,
          balance,
          rate,
          t,
          years,
          returns[base + t - 1],
          inflation,
        );
      }
      if (planned < (balance * (1 + r)) / (1 + r / 2)) {
        balance = balance * (1 + r) - planned * (1 + r / 2);
      } else {
        alive = false;
        break;
      }
    }
    if (alive) lasted++;
  }
  return lasted / paths;
}

/** Highest first-year rate at which the money lasts in `successRate` of the paths (bisection). */
export function safeRate(
  portfolio: PortfolioPaths,
  rule: StrategyRule,
  successRate: number,
  inflation: number,
): number {
  let lo = SAFE_RATE_MIN;
  let hi = SAFE_RATE_MAX;
  for (let i = 0; i < SAFE_RATE_ITERATIONS; i++) {
    const mid = (lo + hi) / 2;
    if (successShare(portfolio, rule, mid, inflation) >= successRate) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Percentile with linear interpolation (numpy's default) of an ascending array; `q` in 0-100. */
export function percentile(sorted: ArrayLike<number>, q: number): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  const position = (Math.min(Math.max(q, 0), 100) / 100) * (n - 1);
  const below = Math.floor(position);
  const above = Math.min(below + 1, n - 1);
  return sorted[below] + (sorted[above] - sorted[below]) * (position - below);
}

/** Summary numbers for one run; see `StrategyMetrics`. */
export function summarize(run: SimulationRun): StrategyMetrics {
  const { rate, years, paths, spending, fundedYears, balance } = run;
  const poor = POOR_MARKET_PERCENTILE;
  const strong = 100 - POOR_MARKET_PERCENTILE;

  const average = new Float64Array(paths);
  const lowest = new Float64Array(paths);
  const finalIncome = new Float64Array(paths);
  const longestBelow = new Float64Array(paths);
  const biggestDrop = new Float64Array(paths);
  const variation = new Float64Array(paths);
  let lasted = 0;
  let changes = 0;
  let cuts = 0;
  let raises = 0;
  let absChange = 0;
  let paidYears = 0;
  let belowYears = 0;
  let down10 = 0;
  let down20 = 0;
  let down30 = 0;

  for (let p = 0; p < paths; p++) {
    const base = p * years;
    const funded = fundedYears[p];
    if (funded === years) lasted++;

    let total = 0;
    for (let t = 0; t < years; t++) total += spending[base + t];
    average[p] = total / years;
    finalIncome[p] = spending[base + years - 1];

    // The rest counts fully paid years only, so a failed market's last partial payment and the
    // zeros after it are not read as cuts; the failure itself is reported by `success`.
    let low = Infinity;
    let fundedTotal = 0;
    let streak = 0;
    let longest = 0;
    let drop = 0;
    for (let t = 0; t < funded; t++) {
      const paid = spending[base + t];
      fundedTotal += paid;
      if (paid < low) low = paid;
      if (paid < rate * (1 - TOLERANCE)) {
        belowYears++;
        streak++;
        if (streak > longest) longest = streak;
      } else {
        streak = 0;
      }
      if (t > 0) {
        const change = paid / spending[base + t - 1] - 1;
        changes++;
        absChange += Math.abs(change);
        if (change < -TOLERANCE) cuts++;
        else if (change > TOLERANCE) raises++;
        if (change < drop) drop = change;
      }
    }
    paidYears += funded;
    lowest[p] = funded > 0 ? low : 0;
    longestBelow[p] = longest;
    biggestDrop[p] = drop;

    const mean = funded > 0 ? fundedTotal / funded : 0;
    let squares = 0;
    for (let t = 0; t < funded; t++) squares += (spending[base + t] - mean) ** 2;
    variation[p] = mean > 0 ? Math.sqrt(squares / funded) / mean : 0;

    const lowestChange = lowest[p] / rate - 1;
    if (lowestChange <= -0.1 + TOLERANCE) down10++;
    if (lowestChange <= -0.2 + TOLERANCE) down20++;
    if (lowestChange <= -0.3 + TOLERANCE) down30++;
  }

  average.sort();
  lowest.sort();
  finalIncome.sort();
  longestBelow.sort();
  biggestDrop.sort();
  variation.sort();
  const left = Float64Array.from(balance).sort();

  return {
    success: lasted / paths,
    avgIncomeMedian: percentile(average, 50),
    avgIncomePoor: percentile(average, poor),
    avgIncomeStrong: percentile(average, strong),
    lowestIncomeMedian: percentile(lowest, 50),
    lowestIncomePoor: percentile(lowest, poor),
    finalIncomeMedian: percentile(finalIncome, 50),
    finalIncomePoor: percentile(finalIncome, poor),
    cutYears: cuts / Math.max(changes, 1),
    raiseYears: raises / Math.max(changes, 1),
    belowFirstYears: belowYears / Math.max(paidYears, 1),
    longestBelowMedian: percentile(longestBelow, 50),
    // A long run is the bad outcome, so the poor market is the upper percentile here.
    longestBelowPoor: percentile(longestBelow, strong),
    everDown10: down10 / paths,
    everDown20: down20 / paths,
    everDown30: down30 / paths,
    meanAbsChange: absChange / Math.max(changes, 1),
    biggestDropPoor: percentile(biggestDrop, poor),
    variationMedian: percentile(variation, 50),
    leftMedian: percentile(left, 50),
    leftPoor: percentile(left, poor),
    leftStrong: percentile(left, strong),
  };
}

/** Income in each year of retirement across paths (zeros once a path has run out). */
export function incomeBands(run: SimulationRun): IncomeBands {
  const { years, paths, spending } = run;
  const column = new Float64Array(paths);
  const bands: IncomeBands = { p10: [], p50: [], p90: [] };
  for (let t = 0; t < years; t++) {
    for (let p = 0; p < paths; p++) column[p] = spending[p * years + t];
    column.sort();
    bands.p10.push(percentile(column, POOR_MARKET_PERCENTILE));
    bands.p50.push(percentile(column, 50));
    bands.p90.push(percentile(column, 100 - POOR_MARKET_PERCENTILE));
  }
  return bands;
}

/** The three rules for the current inputs, in display order. */
export function buildRules(
  input: WithdrawalInput,
  options: WithdrawalOptions,
): { key: StrategyKey; rule: StrategyRule }[] {
  return [
    { key: "constant", rule: { kind: "constant" } },
    {
      key: "floorCeiling",
      rule: {
        kind: "floorCeiling",
        floor: input.floorPct / 100,
        ceiling: input.ceilingPct / 100,
      },
    },
    {
      key: "guardrails",
      rule: {
        kind: "guardrails",
        band: input.guardBandPct / 100,
        step: input.guardStepPct / 100,
        skipInflationRaise: options.skipInflationRaise,
        noCutLastYears: input.guardNoCutYears,
        cutLimit: input.guardCutLimitPct >= 100 ? null : input.guardCutLimitPct / 100,
      },
    },
  ];
}

/**
 * Real returns of the yearly rebalanced mix: the historical-sequences model of the SWR tool (JST
 * block bootstrap, each asset rescaled to the inputs). Paths are drawn year by year from one
 * seeded stream, so a shorter retirement reuses the first years of the same markets.
 */
export function generatePortfolioPaths(
  input: WithdrawalInput,
  paths: number = WITHDRAWAL_PATHS,
): PortfolioPaths & { flooredYears: number } {
  const years = input.years;
  const history = generateHistoricalPaths(
    {
      ...SWR_DEFAULTS,
      stockReturn: input.stockReturn,
      stockVol: input.stockVol,
      bondReturn: input.bondReturn,
      bondVol: input.bondVol,
      inflationRate: input.inflationRate,
    },
    paths,
    years,
  );
  const equity = input.equityPct / 100;
  const returns = new Float64Array(paths * years);
  for (let i = 0; i < returns.length; i++) {
    returns[i] = equity * history.stock[i] + (1 - equity) * history.bond[i];
  }
  return { returns, years, paths, flooredYears: history.flooredYears };
}

/** The full comparison for the current inputs; deterministic for identical inputs. */
export function computeWithdrawalComparison(
  input: WithdrawalInput,
  options: WithdrawalOptions,
  settings: { paths?: number } = {},
): WithdrawalResult {
  const portfolio = generatePortfolioPaths(input, settings.paths ?? WITHDRAWAL_PATHS);
  const inflation = input.inflationRate / 100;
  const successRate = input.successRate / 100;

  const strategies: StrategyResult[] = buildRules(input, options).map(({ key, rule }) => {
    const safe = safeRate(portfolio, rule, successRate, inflation);
    const rate = options.rateMode === "same" ? input.startRate / 100 : safe;
    const run = simulate(portfolio, rule, rate, inflation);
    return { key, safeRate: safe, rate, metrics: summarize(run), income: incomeBands(run) };
  });

  return {
    years: input.years,
    equityPct: input.equityPct,
    successRate: input.successRate,
    rateMode: options.rateMode,
    strategies,
    flooredYears: portfolio.flooredYears,
  };
}
