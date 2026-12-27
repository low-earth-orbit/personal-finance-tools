import type { DEFAULTS } from "./presets";

export type GlidePathInputKey = keyof typeof DEFAULTS;

/**
 * Glide-path recommender inputs. Typed as numbers; form fields may transiently
 * hold "" while editing (mirrors the other tools), which validation flags before
 * the engine runs.
 */
export type GlidePathInput = Record<GlidePathInputKey, number>;

export type GlidePathErrors = Partial<Record<GlidePathInputKey, string>>;

export type Phase = "accum" | "retire";

/** One block of the recommended schedule (equity is flat within an interval block). */
export interface ScheduleBlock {
  step: number;
  yearStart: number;
  yearEnd: number;
  ageStart: number;
  phase: Phase;
  equityPct: number;
}

/** 'Rising' | 'Flat' | 'Falling' slope of a phase (or 'n/a' when too short). */
export type SlopeDir = "Rising" | "Flat" | "Falling" | "n/a";

/** The three allocations the tool compares, named by how many weights each one has. */
export type AllocationKind = "constant" | "twoNumber" | "glide";

/** Out-of-sample outcomes of one allocation; `GlidePathResult` describes each field. */
export interface AllocationOutcomes {
  ceIncome: number;
  welfareCe: number | null;
  medianBequest: number;
  medianIncome: number;
  badCaseIncome: number;
  depletion: number;
  medianRetirementBalance: number;
}

/** The best pair of equity weights (%): one for every working year, one for retirement. */
export interface TwoNumberAllocation extends AllocationOutcomes {
  workingPct: number;
  retirementPct: number;
}

export interface GlidePathResult {
  /** Per-interval schedule of recommended equity weights. */
  schedule: ScheduleBlock[];
  /** Expanded per-year equity weights (fractions; >1 = leveraged). */
  equityByYear: number[];
  accumDir: SlopeDir;
  retireDir: SlopeDir;
  /**
   * Lowest equity within 15 years either side of retirement (the "tent" bottom), as a %. The
   * final retirement step is left out, as it is for `retireDir`.
   */
  tentPct: number | null;
  /** Age of the tent bottom. */
  tentAge: number | null;
  // ── out-of-sample outcome stats ───────────────────────────
  /** Certainty-equivalent retirement income ($/yr). */
  ceIncome: number;
  /** The best single constant equity weight (%) — the behaviorally simpler alternative. */
  flatEquityPct: number;
  /** CE income of holding `flatEquityPct` equity at all ages ($/yr). */
  flatCeIncome: number;
  /** CE including the bequest term (= ceIncome when bequestWeight is 0); null if unbounded. */
  welfareCe: number | null;
  /** Welfare CE of the best constant allocation. */
  flatWelfareCe: number | null;
  /** Median balance left at the end of the plan (real $). */
  medianBequest: number;
  /** Median balance left at the end of the plan for the best constant allocation. */
  flatMedianBequest: number;
  /**
   * Median over paths of the average yearly retirement income (guaranteed income plus
   * withdrawals, real $).
   */
  medianIncome: number;
  /** 5th percentile of the same average: 1 path in 20 averages less. */
  badCaseIncome: number;
  /** `medianIncome` and `badCaseIncome` for the best constant allocation. */
  flatMedianIncome: number;
  flatBadCaseIncome: number;
  /** Share of paths with a year in which the portfolio cannot pay the planned withdrawal. */
  depletion: number;
  /** The same share for the best constant allocation. */
  flatDepletion: number;
  /** Median balance at retirement (real $), which the first-year withdrawal is a share of. */
  medianRetirementBalance: number;
  /** Median balance at retirement for the best constant allocation. */
  flatMedianRetirementBalance: number;
  /** One weight while working and one in retirement, with its own outcomes. */
  twoNumber: TwoNumberAllocation;
  /** Echo of the resolved inputs / derived values used by the run. */
  params: ResolvedParams;
}

/** Resolved/derived values echoed back for display. */
export interface ResolvedParams {
  accumYears: number;
  retireYears: number;
  guaranteed: number;
  /** Years between retirement and the first guaranteed-income payment. */
  guaranteedDelay: number;
  /** First-year withdrawal, % of the balance at retirement, and the limits on later years. */
  withdrawalRate: number;
  floorPct: number;
  ceilingPct: number;
  bequestWeight: number;
  maxLeverage: number;
  retirementMaxLeverage: number;
  borrowCost: number;
  gamma: number;
  interval: number;
  returnMode: GlidePathReturnMode;
  /** 10-year variance ratios of the simulated model; null under "forward-block". */
  stockVr: number | null;
  bondVr: number | null;
}

/**
 * How yearly returns are generated. "simulated": the SWR tool's model, each asset an AR(1) set by
 * its VR(10) input (1 = independent years). "forward-block": stationary block bootstrap of JST
 * history rescaled to the same returns and volatilities.
 */
export type GlidePathReturnMode = "forward-block" | "simulated";

/** Message sent to the glide-path Web Worker. */
export interface GlidePathRequest {
  input: GlidePathInput;
  requestId: number;
  /** Re-roll nonce: 0 = canonical draw; >0 reseeds the Monte Carlo to a new reproducible draw. */
  seed?: number;
  /** Simulation engine. Defaults to "simulated" when omitted. */
  returnMode?: GlidePathReturnMode;
}

/** Message returned from the glide-path Web Worker. */
export interface GlidePathResponse {
  requestId: number;
  input: GlidePathInput;
  result: GlidePathResult;
}
