/**
 * Which allocation the glide-path tool recommends: the optimized glide or its best constant
 * weight. Both come from the same simulation; the rule only adds a simplicity bias inside the
 * model's own uncertainty (see docs/glide-path/methodology.md §1.5).
 */
import type { GlidePathInput, GlidePathResult } from "./types";

// Simplicity rule: recommend the constant weight unless the glide beats it by more than 1% on
// CE income or by more than 1 point on shortfall. A bequest weight enters the
// objective that picks both allocations, but the gate compares spending CE only: welfare CE
// inverts u near the CRRA bound for well-funded plans, where tiny utility gaps (and Monte Carlo
// noise) become large CE gaps.
// Calibration (methodology §1.5, 2026-12): a 96-plan grid (independent years and historical
// sequences; withdrawal 3%, 3.5%, 4%, 5%; limits 0/0, -15/+20, -90/+200; γ 3/6; guaranteed income
// $20k/$40k; two seeds each). With historical sequences the glide's edge was at most 0.5%, so the
// constant always wins; under independent years with fixed withdrawals the edge was 0.3-5.2%
// (median 1.5%). CE moved by up to 1.2% between seeds, the edge by up to 0.42 points, and 2 of the
// 96 picks changed with the seed. The simulated defaults (VR(10) 0.9 / 1.5) behave much the same:
// edge 0.2-4.1% (median 0.9%), the glide picked in 23 of 32 fixed-withdrawal runs.
export const SIMPLICITY_CE_THRESHOLD = 0.01;
export const SIMPLICITY_SHORTFALL_THRESHOLD = 0.01;
/** Shortfall at or above this is flagged, and no allocation is shown as preferred. */
export const SHORTFALL_HIGHLIGHT_THRESHOLD = 0.15;

/** Guaranteed income below this (real $/yr) leaves consumption free to hit the numerical floor. */
const DEGENERATE_CE_FLOOR = 1000;

/**
 * A CE income this far below the median income is the FLOOR=1 / CRRA artifact (the certainty-equivalent
 * collapses toward zero when consumption hits the floor in a meaningful share of paths), not a
 * real planning figure. We use it to suppress percentage comparisons against a degenerate
 * denominator; the shortfall rate is the pass/fail signal.
 *
 * The artifact needs guaranteed income near zero. With a real guaranteed income, consumption
 * counts for at least that much (before it starts, for at least that or $10,000, whichever is
 * lower), so a low CE is a real figure for a plan that mostly lives on that income. The web app requires at least $10,000, so this guards direct
 * engine callers.
 */
export function ceIsDegenerate(
  ceIncome: number,
  medianIncome: number,
  guaranteedIncome: number,
): boolean {
  if (guaranteedIncome >= DEGENERATE_CE_FLOOR) return false;
  return ceIncome < Math.max(DEGENERATE_CE_FLOOR, 0.05 * medianIncome);
}

export interface Recommendation {
  preferConstant: boolean;
  inconclusive: boolean;
  glideBad: boolean;
  flatBad: boolean;
}

/**
 * Decide which allocation to recommend. The constant weight is the default; the glide is
 * recommended only when it is clearly better (above either simplicity threshold). When both CE
 * scores are tail-dominated the comparison is inconclusive; when only one is, prefer the
 * allocation that avoids the near-zero-income tail.
 */
export function pickRecommendation(input: GlidePathInput, result: GlidePathResult): Recommendation {
  const { guaranteedIncome } = input;
  const glideBad = ceIsDegenerate(result.ceIncome, result.medianIncome, guaranteedIncome);
  const flatBad = ceIsDegenerate(result.flatCeIncome, result.flatMedianIncome, guaranteedIncome);
  if (glideBad && flatBad) {
    return { preferConstant: false, inconclusive: true, glideBad, flatBad };
  }
  if (glideBad || flatBad) {
    return { preferConstant: glideBad, inconclusive: false, glideBad, flatBad };
  }

  const glideBetter =
    result.ceIncome > result.flatCeIncome * (1 + SIMPLICITY_CE_THRESHOLD) ||
    result.depletion < result.flatDepletion - SIMPLICITY_SHORTFALL_THRESHOLD;

  return { preferConstant: !glideBetter, inconclusive: false, glideBad, flatBad };
}
