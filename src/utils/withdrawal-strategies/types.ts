import type { DEFAULTS } from "./presets";

export type WithdrawalInputKey = keyof typeof DEFAULTS;

/**
 * Numeric inputs. Typed as numbers, but form fields may transiently hold "" while editing (mirrors
 * the other tools); validation flags those before the engine runs.
 */
export type WithdrawalInput = Record<WithdrawalInputKey, number>;

export type WithdrawalErrors = Partial<Record<WithdrawalInputKey, string>>;

/**
 * "safe": each strategy starts at its own safe rate. "same": every strategy starts at the
 * `startRate` input.
 */
export type RateMode = "safe" | "same";

/** The non-numeric settings. */
export interface WithdrawalOptions {
  rateMode: RateMode;
  /** Guardrails: skip the inflation raise after a year of losses (Guyton-Klinger). */
  skipInflationRaise: boolean;
}

export type StrategyKey = "constant" | "floorCeiling" | "guardrails";

/** A withdrawal rule; every fraction is of the first-year amount or the starting rate. */
export type StrategyRule =
  | { kind: "constant" }
  | { kind: "floorCeiling"; floor: number; ceiling: number }
  | {
      kind: "guardrails";
      band: number;
      step: number;
      skipInflationRaise: boolean;
      noCutLastYears: number;
      /** Deepest total cut below the first-year amount; null for no limit. */
      cutLimit: number | null;
    };

/**
 * Summary numbers for one strategy at one starting rate. Money is a fraction of the starting
 * portfolio (multiply by the portfolio for dollars); shares and changes are fractions. "Poor" and
 * "strong" are the 10th and 90th percentile markets.
 */
export interface StrategyMetrics {
  /** Share of markets in which the money lasts the whole retirement. */
  success: number;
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
  /** Highest first-year rate at which the money lasts in the target share of markets. */
  safeRate: number;
  /** The first-year rate the metrics and bands are for. */
  rate: number;
  metrics: StrategyMetrics;
  income: IncomeBands;
}

export interface WithdrawalResult {
  /** Echo of the inputs the result was computed for. */
  years: number;
  equityPct: number;
  successRate: number;
  rateMode: RateMode;
  strategies: StrategyResult[];
  /** Years of history whose rescaled return was floored at -100% (see the SWR engine). */
  flooredYears: number;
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
