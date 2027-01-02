/**
 * Which allocation the glide-path tool recommends: the best constant weight, the best two-number
 * allocation (one weight while working, one in retirement) or the optimized glide. All come from
 * the same simulation; the rule only adds a simplicity bias inside the model's own uncertainty
 * (see docs/glide-path/methodology.md §1.5).
 */
import type { AllocationKind, AllocationOutcomes, GlidePathInput, GlidePathResult } from "./types";

// Simplicity rule: recommend the simplest allocation that no more detailed one beats by more than
// 1% on CE income or by more than 2 points on shortfall. A bequest weight enters the objective that
// picks all three, but the gate compares spending CE only: welfare CE inverts u near the CRRA
// bound for well-funded plans, where tiny utility gaps (and Monte Carlo noise) become large CE
// gaps.
// Calibration (methodology §1.5, 2026-12): a 96-plan grid (independent years and historical
// sequences; withdrawal 3%, 3.5%, 4%, 5%; limits 0/0, -15/+20, -90/+200; γ 3/6; guaranteed income
// $20k/$40k; two seeds each). With historical sequences the glide's edge over the constant was at
// most 0.5%, so the constant always wins; under independent years with fixed withdrawals it was
// 0.3-5.2% (median 1.5%). CE moved by up to 1.2% between seeds, that edge by up to 0.42 points.
// Both limits are about three times the largest seed-to-seed standard deviation of the edge they
// gate (2027-01, six seeds: 0.3 points of CE, 0.66 points of shortfall). A 1-point shortfall limit
// let the seed decide more picks, the default plan's included.
// The simulated defaults (VR(10) 0.9 / 1.5) behave much the same: edge 0.2-4.1% (median 0.9%).
// Where the glide clearly beats the constant, the two-number allocation is usually close enough to
// it to be picked: over six seeds, in 66 of 69 runs at the simulated defaults and 113 of 116 with
// independent years.
export const SIMPLICITY_CE_THRESHOLD = 0.01;
export const SIMPLICITY_SHORTFALL_THRESHOLD = 0.02;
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

/** Simplest first. */
export const ALLOCATION_KINDS: readonly AllocationKind[] = ["constant", "twoNumber", "glide"];

export interface Recommendation {
  /** The allocation to recommend; null when every CE score is tail-dominated. */
  pick: AllocationKind | null;
  /** Allocations whose CE score is tail-dominated, which are never recommended. */
  tailDominated: Record<AllocationKind, boolean>;
}

/** Outcomes of each allocation in a result. */
export function outcomesByKind(
  result: GlidePathResult,
): Record<AllocationKind, AllocationOutcomes> {
  return {
    constant: {
      ceIncome: result.flatCeIncome,
      welfareCe: result.flatWelfareCe,
      medianBequest: result.flatMedianBequest,
      medianIncome: result.flatMedianIncome,
      badCaseIncome: result.flatBadCaseIncome,
      depletion: result.flatDepletion,
      medianRetirementBalance: result.flatMedianRetirementBalance,
    },
    twoNumber: result.twoNumber,
    glide: result,
  };
}

/**
 * Decide which allocation to recommend: the simplest one that no more detailed allocation clearly
 * beats (above either simplicity threshold). Allocations with a tail-dominated CE score are left
 * out; if that is all of them, the comparison is inconclusive.
 */
export function pickRecommendation(input: GlidePathInput, result: GlidePathResult): Recommendation {
  const outcomes = outcomesByKind(result);
  const isTailDominated = (kind: AllocationKind) =>
    ceIsDegenerate(outcomes[kind].ceIncome, outcomes[kind].medianIncome, input.guaranteedIncome);
  const clearlyBeats = (a: AllocationKind, b: AllocationKind) =>
    outcomes[a].ceIncome > outcomes[b].ceIncome * (1 + SIMPLICITY_CE_THRESHOLD) ||
    // In basis points, the precision of a result, so that a lead of exactly 2 points never counts.
    Math.round((outcomes[b].depletion - outcomes[a].depletion) * 1e4) >
      SIMPLICITY_SHORTFALL_THRESHOLD * 1e4;

  const usable = ALLOCATION_KINDS.filter((kind) => !isTailDominated(kind));
  const pick = usable.find(
    (kind, i) => !usable.slice(i + 1).some((detailed) => clearlyBeats(detailed, kind)),
  );
  return {
    pick: pick ?? null,
    tailDominated: {
      constant: isTailDominated("constant"),
      twoNumber: isTailDominated("twoNumber"),
      glide: isTailDominated("glide"),
    },
  };
}
