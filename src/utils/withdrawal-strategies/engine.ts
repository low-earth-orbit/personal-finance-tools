import { generateAssetPaths, generateHistoricalPaths } from "@/utils/swr/engine";
import { DEFAULTS as SWR_DEFAULTS, SWR_HORIZONS } from "@/utils/swr/presets";
import type { SwrInput, SwrReturnModel } from "@/utils/swr/types";
import {
  DEFAULT_OPTIONS,
  POOR_MARKET_PERCENTILE,
  SAFE_RATE_MAX,
  SAFE_RATE_MIN,
  WITHDRAWAL_PATHS,
} from "./presets";
import type {
  IncomeBands,
  RanStrategy,
  StrategyKey,
  StrategyMetrics,
  StrategyResult,
  StrategyRule,
  WithdrawalInput,
  WithdrawalOptions,
  WithdrawalResult,
} from "./types";

/**
 * Withdrawal strategies compared over the same markets: constant dollar, floor and ceiling,
 * dynamic spending, guardrails and variable percentage. Constant dollar, floor and ceiling and
 * guardrails are a port of `analysis/retirement/withdrawal_strategies.py`; see
 * `docs/withdrawal-strategies/methodology.md`.
 *
 * Everything is in real (inflation-adjusted) dollars per $1 of starting portfolio. Every strategy
 * takes `rate` in year 1. The balance recursion is the mid-year one of the SWR engines:
 * B' = B(1 + r) - W(1 + r/2). A market fails when the balance reaches zero: the last, partial
 * withdrawal is paid and income is zero from then on. Variable percentage is the exception in its
 * last year, when it takes whatever is left: using up the portfolio is the plan. A year that loses
 * everything (a return of -100% or worse, which the simulated model can draw at high volatility)
 * leaves nothing to pay from and fails the market for every method.
 */

const TOLERANCE = 1e-9;
const SAFE_RATE_ITERATIONS = 26;
/** Range searched for the real return behind a variable-percentage starting rate. */
const RETURN_MIN = -0.9;
const RETURN_MAX = 3;
/** The simulated model is drawn over the SWR table's longest horizon; see `generatePortfolioPaths`. */
const SIMULATED_YEARS = Math.max(...SWR_HORIZONS);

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
 * Vanguard's dynamic spending: `rate x balance`, but no more than `yearlyCut` below or
 * `yearlyRaise` above last year's amount. The limits move with income, so cuts can add up.
 */
export function dynamicSpendingWithdrawal(
  previous: number,
  balance: number,
  rate: number,
  yearlyCut: number,
  yearlyRaise: number,
): number {
  return Math.min(
    Math.max(rate * balance, (1 - yearlyCut) * previous),
    (1 + yearlyRaise) * previous,
  );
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

/**
 * Variable percentage: the level mid-year payment, as a share of the balance, that empties the
 * portfolio over `yearsLeft` years at the real return `growth`. From B' = B(1 + g) - W(1 + g/2)
 * with nothing left at the end: W / B = g / ((1 + g/2)(1 - (1 + g)^-n)), and 1/n at g = 0.
 */
export function amortizationRate(growth: number, yearsLeft: number): number {
  if (Math.abs(growth) < 1e-9) return 1 / yearsLeft;
  return growth / ((1 + growth / 2) * (1 - (1 + growth) ** -yearsLeft));
}

/** Inverts `amortizationRate` in the return by bisection; out-of-range rates clamp to the ends. */
export function impliedReturn(rate: number, years: number): number {
  let lo = RETURN_MIN;
  let hi = RETURN_MAX;
  if (rate <= amortizationRate(lo, years)) return lo;
  if (rate >= amortizationRate(hi, years)) return hi;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (amortizationRate(mid, years) < rate) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * The share of the balance variable percentage takes in each year when it starts at `rate`: the
 * amortization rates for the years left, at the one return that makes the first of them `rate`.
 * A higher starting rate therefore plans on a higher return, and its shares rise more slowly.
 */
export function variablePercentageSchedule(rate: number, years: number): Float64Array {
  const growth = impliedReturn(rate, years);
  const schedule = new Float64Array(years);
  for (let t = 0; t < years; t++) schedule[t] = amortizationRate(growth, years - t);
  schedule[0] = rate;
  return schedule;
}

/** What a rule needs worked out once per starting rate, before the markets are run. */
function prepareSchedule(rule: StrategyRule, rate: number, years: number): Float64Array | null {
  return rule.kind === "variablePercentage" ? variablePercentageSchedule(rate, years) : null;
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
  schedule: Float64Array | null,
): number {
  if (rule.kind === "constant") return previous;
  if (rule.kind === "variablePercentage") return schedule![t] * balance;
  if (rule.kind === "floorCeiling") {
    return floorCeilingWithdrawal(balance, rate, rate, rule.floor, rule.ceiling);
  }
  if (rule.kind === "dynamicSpending") {
    return dynamicSpendingWithdrawal(previous, balance, rate, rule.yearlyCut, rule.yearlyRaise);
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
  const schedule = prepareSchedule(rule, rate, years);
  const spendsDown = rule.kind === "variablePercentage";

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
          schedule,
        );
      }
      // Nothing is affordable after a total loss; below -200% the ratio would turn positive.
      const affordable = r > -1 ? (balance * (1 + r)) / (1 + r / 2) : 0;
      if (spendsDown && t === years - 1 && affordable > 0) {
        // Variable percentage plans to use up the portfolio, so its last year takes what is left.
        spending[base + t] = affordable;
        balance = 0;
        funded++;
      } else if (planned < affordable) {
        // Paid in full only if something is left afterwards; otherwise the path fails here.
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

/**
 * Share of paths in which the money lasts and, with `maxCut`, income never falls more than that
 * fraction below the first-year amount. The same recursion as `simulate`, nothing stored.
 */
export function successShare(
  portfolio: PortfolioPaths,
  rule: StrategyRule,
  rate: number,
  inflation: number,
  maxCut: number | null = null,
): number {
  const { returns, years, paths } = portfolio;
  const schedule = prepareSchedule(rule, rate, years);
  const spendsDown = rule.kind === "variablePercentage";
  // Below any income when there is no cut limit.
  const lowestAllowed = maxCut == null ? -Infinity : (1 - maxCut) * rate * (1 - TOLERANCE);
  let lasted = 0;
  for (let p = 0; p < paths; p++) {
    const base = p * years;
    let balance = 1;
    let planned = rate;
    let ok = true;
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
          schedule,
        );
      }
      // Nothing is affordable after a total loss; below -200% the ratio would turn positive.
      const affordable = r > -1 ? (balance * (1 + r)) / (1 + r / 2) : 0;
      let paid: number;
      if (spendsDown && t === years - 1 && affordable > 0) {
        paid = affordable;
        balance = 0;
      } else if (planned < affordable) {
        paid = planned;
        balance = balance * (1 + r) - planned * (1 + r / 2);
      } else {
        ok = false;
        break;
      }
      if (paid < lowestAllowed) {
        ok = false;
        break;
      }
    }
    if (ok) lasted++;
  }
  return lasted / paths;
}

/**
 * Highest first-year rate at which the money lasts in `successRate` of the paths (bisection).
 * With `maxCut` it is the cut-limited safe rate: a path also fails when income falls more than
 * that fraction below the first-year amount.
 *
 * Null when even the lowest rate searched misses the target. That is common for the cut-limited
 * rate of a flexible rule: its cuts follow the market whatever the start, so the share of markets
 * that stay within the cut levels off below 100% as the rate goes to zero. A rule that meets the
 * target at every rate searched comes back at the top of the range.
 */
export function safeRate(
  portfolio: PortfolioPaths,
  rule: StrategyRule,
  successRate: number,
  inflation: number,
  maxCut: number | null = null,
): number | null {
  if (successShare(portfolio, rule, SAFE_RATE_MIN, inflation, maxCut) < successRate) return null;
  let lo = SAFE_RATE_MIN;
  let hi = SAFE_RATE_MAX;
  for (let i = 0; i < SAFE_RATE_ITERATIONS; i++) {
    const mid = (lo + hi) / 2;
    if (successShare(portfolio, rule, mid, inflation, maxCut) >= successRate) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * True when a rule can never pay less than `maxCut` below the first-year amount in a year it pays
 * in full, so its cut-limited safe rate is its safe rate.
 */
function staysWithinCut(rule: StrategyRule, maxCut: number): boolean {
  if (rule.kind === "constant") return true;
  if (rule.kind === "floorCeiling") return rule.floor <= maxCut;
  if (rule.kind === "dynamicSpending") return rule.yearlyCut === 0;
  if (rule.kind === "guardrails") return rule.cutLimit != null && rule.cutLimit <= maxCut;
  return false;
}

/** Compound real return of the mix in the median market. */
export function medianCompoundReturn(portfolio: PortfolioPaths): number {
  const { returns, years, paths } = portfolio;
  const compound = new Float64Array(paths);
  for (let p = 0; p < paths; p++) {
    let growth = 1;
    for (let t = 0; t < years; t++) growth *= Math.max(1 + returns[p * years + t], 0);
    compound[p] = growth ** (1 / years) - 1;
  }
  return percentile(compound.sort(), 50);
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

/**
 * Summary numbers for one run; see `StrategyMetrics`. `maxCut` is the acceptable cut, as a
 * fraction of the first-year amount, for `withinCut`.
 */
export function summarize(run: SimulationRun, maxCut: number): StrategyMetrics {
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
  let within = 0;
  let beyond = 0;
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

    const heldToCut = lowest[p] >= (1 - maxCut) * rate * (1 - TOLERANCE);
    if (funded === years && heldToCut) within++;
    // A market with no year paid in full has no income to compare; `success` reports it.
    if (funded > 0) {
      if (!heldToCut) beyond++;
      const lowestChange = lowest[p] / rate - 1;
      if (lowestChange <= -0.1 + TOLERANCE) down10++;
      if (lowestChange <= -0.2 + TOLERANCE) down20++;
      if (lowestChange <= -0.3 + TOLERANCE) down30++;
    }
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
    withinCut: within / paths,
    beyondCut: beyond / paths,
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

/** Narrows a strategy to one that was run: its rate, metrics and income bands are present. */
export function hasRun(strategy: StrategyResult): strategy is RanStrategy {
  return strategy.rate != null;
}

/** The rules for the current inputs, in display order. */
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
      key: "dynamicSpending",
      rule: {
        kind: "dynamicSpending",
        yearlyCut: input.dynamicCutPct / 100,
        yearlyRaise: input.dynamicRaisePct / 100,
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
    { key: "variablePercentage", rule: { kind: "variablePercentage" } },
  ];
}

export interface GeneratedPaths extends PortfolioPaths {
  /** Historical mode: years of history whose rescaled return was floored at -100%; else 0. */
  flooredYears: number;
  /** Simulated mode: the yearly shock correlation had to be capped at +/-0.99. */
  correlationClamped: boolean;
}

/**
 * Real returns of the yearly rebalanced mix, from one of the two return models of the SWR tool:
 * "simulated" (`generateAssetPaths`: per-asset AR(1) from the correlation and VR(10) inputs) or
 * "historical" (`generateHistoricalPaths`: JST block bootstrap, each asset rescaled to the inputs,
 * which does not use the correlation and VR inputs).
 *
 * Under both models a shorter retirement is the first years of the same markets, and those are
 * the markets behind the SWR table, so constant dollar reproduces its cell. The historical sampler
 * draws year by year, so it is asked for `years` directly. The simulated one fills each path in
 * turn from one stream, so it is drawn at the table's full length and cut to `years`.
 */
export function generatePortfolioPaths(
  input: WithdrawalInput,
  paths: number = WITHDRAWAL_PATHS,
  returnModel: SwrReturnModel = DEFAULT_OPTIONS.returnModel,
): GeneratedPaths {
  const years = input.years;
  const swrInput: SwrInput = {
    ...SWR_DEFAULTS,
    stockReturn: input.stockReturn,
    stockVol: input.stockVol,
    bondReturn: input.bondReturn,
    bondVol: input.bondVol,
    inflationRate: input.inflationRate,
    correlation: input.correlation,
    stockVr: input.stockVr,
    bondVr: input.bondVr,
  };
  const historical = returnModel === "historical";
  const history = historical ? generateHistoricalPaths(swrInput, paths, years) : null;
  const simulated = historical
    ? null
    : generateAssetPaths(swrInput, paths, Math.max(years, SIMULATED_YEARS));
  const assets = (history ?? simulated)!;

  const equity = input.equityPct / 100;
  const returns = new Float64Array(paths * years);
  for (let p = 0; p < paths; p++) {
    const from = p * assets.years;
    const to = p * years;
    for (let t = 0; t < years; t++) {
      returns[to + t] = equity * assets.stock[from + t] + (1 - equity) * assets.bond[from + t];
    }
  }
  return {
    returns,
    years,
    paths,
    flooredYears: history?.flooredYears ?? 0,
    correlationClamped: simulated?.correlationClamped ?? false,
  };
}

/** The full comparison for the current inputs; deterministic for identical inputs. */
export function computeWithdrawalComparison(
  input: WithdrawalInput,
  options: WithdrawalOptions,
  settings: { paths?: number } = {},
): WithdrawalResult {
  const portfolio = generatePortfolioPaths(
    input,
    settings.paths ?? WITHDRAWAL_PATHS,
    options.returnModel,
  );
  const inflation = input.inflationRate / 100;
  const successRate = input.successRate / 100;
  const maxCut = input.maxCutPct / 100;
  const medianReturn = medianCompoundReturn(portfolio);

  const strategies: StrategyResult[] = buildRules(input, options).map(({ key, rule }) => {
    // Variable percentage takes a share of what is left, so short of a total loss it does not
    // run out and there is no rate to search for: it starts at the rate the method gives for this
    // retirement length at the median market's return.
    const setByMethod = rule.kind === "variablePercentage";
    const safe = setByMethod
      ? amortizationRate(medianReturn, input.years)
      : safeRate(portfolio, rule, successRate, inflation);
    // A searched rule with no safe rate has no cut-limited one either: that test is stricter.
    const incomeSafe =
      safe == null || staysWithinCut(rule, maxCut)
        ? safe
        : safeRate(portfolio, rule, successRate, inflation, maxCut);
    const rate =
      options.rateMode === "same"
        ? input.startRate / 100
        : options.rateMode === "incomeSafe"
          ? incomeSafe
          : safe;
    const run = rate == null ? null : simulate(portfolio, rule, rate, inflation);
    return {
      key,
      safeRate: safe,
      safeRateSetByMethod: setByMethod,
      safeRateSuccess:
        setByMethod && safe != null ? successShare(portfolio, rule, safe, inflation) : null,
      incomeSafeRate: incomeSafe,
      rate,
      assumedReturn: setByMethod && rate != null ? impliedReturn(rate, input.years) : null,
      metrics: run && summarize(run, maxCut),
      income: run && incomeBands(run),
    };
  });

  return {
    years: input.years,
    equityPct: input.equityPct,
    successRate: input.successRate,
    rateMode: options.rateMode,
    maxCutPct: input.maxCutPct,
    medianReturn,
    guardrailsCutLimited: input.guardCutLimitPct < 100,
    guardrailsSkipsRaises: options.skipInflationRaise && input.inflationRate > 0,
    returnModel: options.returnModel,
    strategies,
    flooredYears: portfolio.flooredYears,
    correlationClamped: portfolio.correlationClamped,
  };
}
