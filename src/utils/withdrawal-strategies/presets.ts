import { CMA } from "@/utils/allocations";
import { SUCCESS_RATE_PRESETS } from "@/utils/retirement/presets";
import { DEFAULTS as SWR_DEFAULTS } from "@/utils/swr/presets";
import type { StrategyKey, WithdrawalOptions } from "./types";

export { SUCCESS_RATE_PRESETS };

/** Simulated markets per run, shared by every strategy (common random numbers). */
export const WITHDRAWAL_PATHS = 10_000;

/**
 * First-year rates searched for a safe rate. A method that misses the target even at the lowest
 * has no safe rate; one that meets it at the highest is reported at that cap.
 */
export const SAFE_RATE_MIN = 0.001;
export const SAFE_RATE_MAX = 0.5;

/** Percentile used for the "poor market" figures; the "strong market" one mirrors it. */
export const POOR_MARKET_PERCENTILE = 10;

/**
 * Default numeric inputs. Rule parameters are percentages. Returns and volatilities are nominal
 * geometric (compound) percentages, as in the Safe Withdrawal Rates tool.
 */
export const DEFAULTS = {
  /** Stock share of a yearly rebalanced stock/bond mix, %. */
  equityPct: 60,
  /** Retirement length in years. */
  years: 30,
  /** Starting portfolio in today's dollars; only scales the dollar figures. */
  portfolio: 1_000_000,
  /** Target % of simulated markets in which the money must last. */
  successRate: 90,
  /** First-year withdrawal rate used when every strategy starts at the same rate, %. */
  startRate: 4,
  /**
   * Deepest fall in income below the first-year amount that still counts as safe, %. A yardstick
   * for the cut-limited safe rate, not part of any rule.
   */
  maxCutPct: 20,
  /** Floor and ceiling: lowest income, as a % cut from the first-year amount. */
  floorPct: 15,
  /** Floor and ceiling: highest income, as a % raise on the first-year amount. */
  ceilingPct: 20,
  /** Dynamic spending: largest raise from one year to the next, % (Vanguard uses 5). */
  dynamicRaisePct: 5,
  /** Dynamic spending: largest cut from one year to the next, % (Vanguard uses 2.5). */
  dynamicCutPct: 2.5,
  /** Guardrails: how far the withdrawal's share of the portfolio may drift from the start, %. */
  guardBandPct: 20,
  /** Guardrails: size of each cut or raise, %. */
  guardStepPct: 10,
  /** Guardrails: no cuts this close to the end of the retirement (Guyton-Klinger uses 15). */
  guardNoCutYears: 15,
  /** Guardrails: income never falls further than this below the first year, %. 100 = no limit. */
  guardCutLimitPct: 100,
  stockReturn: CMA.stockReturn,
  stockVol: CMA.stockVol,
  bondReturn: CMA.bondReturn,
  bondVol: CMA.bondVol,
  inflationRate: 2.1,
  /** Simulated model only: same-year stock-bond correlation and 10-year variance ratios. */
  correlation: SWR_DEFAULTS.correlation,
  stockVr: SWR_DEFAULTS.stockVr,
  bondVr: SWR_DEFAULTS.bondVr,
} as const;

export const DEFAULT_OPTIONS: WithdrawalOptions = {
  rateMode: "safe",
  skipInflationRaise: true,
  // The default of the Safe Withdrawal Rates tool, so the two pages agree out of the box.
  returnModel: "simulated",
};

/** Display names, in the order the strategies are computed and shown. */
export const STRATEGY_LABELS: Record<StrategyKey, string> = {
  constant: "Constant dollar",
  floorCeiling: "Floor and ceiling",
  dynamicSpending: "Dynamic spending",
  guardrails: "Guardrails",
  variablePercentage: "Variable percentage",
};
