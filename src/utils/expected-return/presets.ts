import type { ViewWeights } from "./engine";
import type { ExpectedReturnInput, RegionId } from "./types";

export const REGION_IDS: readonly RegionId[] = ["canada", "us", "developed", "emerging"];

export const REGION_LABELS: Record<RegionId, string> = {
  canada: "Canada",
  us: "US",
  developed: "International developed",
  emerging: "Emerging markets",
};

/** Date the market-based defaults were taken; shown beside the inputs. */
export const DEFAULTS_AS_OF = "Nov–Dec 2026";

/**
 * Defaults for a VEQT-like all-equity mix (about 30/45/18/7 Canada/US/developed/emerging).
 *
 * Market data, Nov-Dec 2026:
 * - Dividend yields, before fund fees and withholding tax: trailing 12-month distribution yields of
 *   iShares XIC 1.94%, IVV 1.11% and EEM 1.82% (÷ 0.85 for withholding) plus each fund's fee, and
 *   for developed markets Vanguard VIU 2.28% plus about 0.2% in fees, ÷ 0.9. Withholding comes off
 *   once, under costs. Cross-check: VEQT's own funds (VCN 2.04%, VUN 0.85%, VIU 2.28%, VEE 1.90%)
 *   average 1.5% after fees and tax; these defaults imply about the same.
 * - CAPE: US 40.1 (multpl.com); Canada 27.0, developed 21.2, emerging 20.5 (Research Affiliates,
 *   Nov 30, 2026).
 * - Targets: US 25 sits between its 1950+ (20) and 1990+ (26.5) medians; the others are near their
 *   own long-run medians (19.8, 19.9, 15.5).
 * Growth and buybacks are judgment. Together they set real per-share growth: 2.0% Canada, 2.7% US,
 * 1.7% developed, 2.0% emerging. AQR's 2026 estimates are about 2.7% US, 2.5% developed and 2.6%
 * emerging. Emerging growth is before dilution, which its negative net buyback yield takes off.
 */
export const DEFAULTS: ExpectedReturnInput = {
  regions: {
    canada: {
      weight: 30,
      dividendYield: 2,
      buybackYield: 0.5,
      earningsGrowth: 1.5,
      cape: 27,
      targetCape: 20,
    },
    us: {
      weight: 45,
      dividendYield: 1.1,
      buybackYield: 1,
      earningsGrowth: 1.7,
      cape: 40,
      targetCape: 25,
    },
    developed: {
      weight: 18,
      dividendYield: 2.8,
      buybackYield: 0.5,
      earningsGrowth: 1.2,
      cape: 21,
      targetCape: 20,
    },
    emerging: {
      weight: 7,
      dividendYield: 2.8,
      buybackYield: -1.5,
      earningsGrowth: 3.5,
      cape: 20.5,
      targetCape: 15,
    },
  },
  horizon: 30,
  /** US log CAPE, 1881–2023: AR(1) rho 0.909 (7 yrs), bias-corrected 0.935 (10 yrs). */
  halfLife: 10,
  /** Global stocks since 1900, real, compound (DMS / JST). */
  historyReturn: 5,
  /** US 10-year TIPS yield, 2.90% on Dec 30, 2026 (FRED DFII10). */
  realYield: 2.9,
  /**
   * Compound premium. Damodaran's implied ERP variants for the S&P 500, Nov 1, 2026, run
   * 3.79-4.41%, but discounting expected cash flows gives a roughly arithmetic return, so about a
   * point comes off. That lands near the long-run compound premium over bonds across countries (~3%).
   */
  equityPremium: 3,
  /** Equal: no evidence favours one view enough to weight it more. */
  weightMarket: 20,
  weightValuation: 20,
  weightEarningsYield: 20,
  weightRiskPremium: 20,
  weightHistory: 20,
  mer: 0.2,
  withholding: 0.14,
  inflation: 2.1,
  volatility: 13,
};

export type WeightPresetId = "equal" | "planner" | "manager";

export interface WeightPreset {
  id: WeightPresetId;
  label: string;
  /** Shown under the preset buttons while the preset is selected. */
  description: string;
  weights: ViewWeights;
}

const weights = (
  weightMarket: number,
  weightValuation: number,
  weightEarningsYield: number,
  weightRiskPremium: number,
  weightHistory: number,
): ViewWeights => ({
  weightMarket,
  weightValuation,
  weightEarningsYield,
  weightRiskPremium,
  weightHistory,
});

/**
 * View-weight presets; each sums to 100. Descriptions stay generic (no sources or institutions);
 * the methodology doc says which published approaches each one resembles.
 */
export const WEIGHT_PRESETS: readonly WeightPreset[] = [
  {
    id: "equal",
    label: "Equal",
    description:
      "Every view counts the same. A simple average of several forecasts has tended to beat any single one of them.",
    weights: weights(20, 20, 20, 20, 20),
  },
  {
    id: "planner",
    label: "Planner-style",
    description:
      "Half the long-run record, half today's earnings yield, two inputs Canadian financial planning assumptions draw on. Ignores bond yields and CAPE reversion.",
    weights: weights(0, 0, 50, 0, 50),
  },
  {
    id: "manager",
    label: "Asset-manager-style",
    description:
      "Yield + growth with partial CAPE reversion, the building-block approach common in asset managers' 10-year forecasts. Reacts to valuations; ignores bond yields and history.",
    weights: weights(60, 40, 0, 0, 0),
  },
];

/** The preset whose weights match the input exactly, or undefined for custom weights. */
export function matchWeightPreset(
  input: Record<keyof ViewWeights, unknown>,
): WeightPreset | undefined {
  return WEIGHT_PRESETS.find((preset) =>
    (Object.keys(preset.weights) as (keyof ViewWeights)[]).every(
      (key) => input[key] === preset.weights[key],
    ),
  );
}
