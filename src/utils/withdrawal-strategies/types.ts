import type { SwrReturnModel } from "@/utils/swr/types";
import type { DEFAULTS } from "./presets";

export type WithdrawalInputKey = keyof typeof DEFAULTS;

/**
 * Numeric inputs. Typed as numbers, but form fields may transiently hold "" while editing (mirrors
 * the other tools); validation flags those before the engine runs.
 */
export type WithdrawalInput = Record<WithdrawalInputKey, number>;

export type WithdrawalErrors = Partial<Record<WithdrawalInputKey, string>>;

/**
 * "safe": each strategy starts at its own safe rate. "incomeSafe": each starts at its own
 * cut-limited safe rate. "same": every strategy starts at the `startRate` input.
 */
export type RateMode = "safe" | "incomeSafe" | "same";

/** The non-numeric settings. */
export interface WithdrawalOptions {
  rateMode: RateMode;
  /** Guardrails: skip the inflation raise after a year of losses (Guyton-Klinger). */
  skipInflationRaise: boolean;
  /**
   * How the markets are generated; the two models of the Safe Withdrawal Rates tool. "simulated":
   * per-asset AR(1) from the correlation and VR(10) inputs. "historical": JST block bootstrap.
   */
  returnModel: SwrReturnModel;
}

export type StrategyKey =
  | "constant"
  | "floorCeiling"
  | "dynamicSpending"
  | "guardrails"
  | "variablePercentage";

/**
 * A withdrawal rule. Fractions are of the first-year amount or the starting rate, except dynamic
 * spending's, which are of last year's amount.
 */
export type StrategyRule =
  | { kind: "constant" }
  | { kind: "floorCeiling"; floor: number; ceiling: number }
  /** `rate x balance`, moved no more than these fractions from last year's amount. */
  | { kind: "dynamicSpending"; yearlyCut: number; yearlyRaise: number }
  | {
      kind: "guardrails";
      band: number;
      step: number;
      skipInflationRaise: boolean;
      noCutLastYears: number;
      /** Deepest total cut below the first-year amount; null for no limit. */
      cutLimit: number | null;
    }
  /** The level payment that would empty the portfolio over the years left, set again each year. */
  | { kind: "variablePercentage" };

/**
 * Summary numbers for one strategy at one starting rate. Money is a fraction of the starting
 * portfolio (multiply by the portfolio for dollars); shares and changes are fractions. "Poor" and
 * "strong" are the 10th and 90th percentile markets.
 */
export interface StrategyMetrics {
  /** Share of markets in which the money lasts the whole retirement. */
  success: number;
  /** Share in which it lasts and income never falls further than the acceptable cut. */
  withinCut: number;
  avgIncomeMedian: number;
  avgIncomePoor: number;
  avgIncomeStrong: number;
  /** Lowest fully paid year, in the median and the poor market. */
  lowestIncomeMedian: number;
  lowestIncomePoor: number;
  finalIncomeMedian: number;
  finalIncomePoor: number;
  /** Share of years in which income fell, or rose, from the year before. */
  cutYears: number;
  raiseYears: number;
  /** Share of years with income below the first-year amount. */
  belowFirstYears: number;
  /** Longest run of consecutive years below the first-year amount. */
  longestBelowMedian: number;
  longestBelowPoor: number;
  /** Share of markets in which income is at some point this far below the first year. */
  everDown10: number;
  everDown20: number;
  everDown30: number;
  /** Mean absolute year-to-year change. */
  meanAbsChange: number;
  /** Largest one-year fall in the poor market (zero or negative). */
  biggestDropPoor: number;
  /** Standard deviation / mean of income within a market, median across markets. */
  variationMedian: number;
  leftMedian: number;
  leftPoor: number;
  leftStrong: number;
}

/** Income by year of retirement across markets, as fractions of the starting portfolio. */
export interface IncomeBands {
  p10: number[];
  p50: number[];
  p90: number[];
}

export interface StrategyResult {
  key: StrategyKey;
  /**
   * Highest first-year rate at which the money lasts in the target share of markets. Variable
   * percentage cannot run out, so its rate is the one the method gives for the retirement length
   * at the median market's return (`safeRateSetByMethod`).
   */
  safeRate: number;
  safeRateSetByMethod: boolean;
  /**
   * Cut-limited safe rate: the highest first-year rate at which, in the target share of markets,
   * the money lasts and income never falls further than the acceptable cut below the first year.
   */
  incomeSafeRate: number;
  /** The first-year rate the metrics and bands are for. */
  rate: number;
  /** Variable percentage: the real return its percentages are built on at `rate`; else null. */
  assumedReturn: number | null;
  metrics: StrategyMetrics;
  income: IncomeBands;
}

export interface WithdrawalResult {
  /** Echo of the inputs the result was computed for. */
  years: number;
  equityPct: number;
  successRate: number;
  rateMode: RateMode;
  /** The acceptable cut, %, behind the cut-limited safe rates and `withinCut`. */
  maxCutPct: number;
  /** Compound real return of the mix in the median market. */
  medianReturn: number;
  /** The return model the markets were generated with. */
  returnModel: SwrReturnModel;
  strategies: StrategyResult[];
  /** Historical mode: years of history whose rescaled return was floored at -100%; else 0. */
  flooredYears: number;
  /** Simulated mode: the yearly shock correlation had to be capped at +/-0.99 (see the SWR engine). */
  correlationClamped: boolean;
}

export interface WithdrawalWorkerRequest {
  requestId: number;
  input: WithdrawalInput;
  options: WithdrawalOptions;
}

export interface WithdrawalWorkerResponse {
  requestId: number;
  result: WithdrawalResult;
}
