import { DEFAULTS as SWR_DEFAULTS } from "@/utils/swr/presets";

/**
 * Defaults for the glide-path recommender.
 *
 * Ported from `analysis/glide_path/recommender.py`. The engine optimizes the equity weight at
 * each step by Monte Carlo; these are the editable inputs. Returns, volatilities and the
 * stock-bond correlation are the shared `CMA` in `src/utils/allocations.ts`.
 */

/**
 * Default inputs. Rates are percentages; dollars are today's (real) dollars.
 * `numPaths` is exposed because this is a nerds tool. `bequestWeight`, `retirementMaxEquityPct`
 * and `inflation` are engine settings the web app fixes (see `withFixedSettings`); the Python CLI
 * keeps them as research controls.
 */
export const DEFAULTS = {
  // ── About you ─────────────────────────────────────────────
  startAge: 25,
  retirementAge: 65,
  planningAge: 95,
  startSavings: 0,
  annualContribution: 10000,

  // ── Retirement income ─────────────────────────────────────
  /** Guaranteed real annual income (CPP/OAS/DB) once it starts. */
  guaranteedIncome: 20000,
  /**
   * Age guaranteed income starts. Before it (a "bridge" after an earlier retirement) income is
   * the withdrawal alone; an age at or before retirement means from retirement.
   */
  guaranteedStartAge: 65,
  /** First-year withdrawal, as a % of each path's balance at retirement. */
  withdrawalRate: 4,
  /**
   * The floor and ceiling of the withdrawal-strategies tool: how far a year's withdrawal may fall
   * below / rise above the first year's, in %. Both 0 = the first year's amount every year.
   */
  floorPct: 0,
  ceilingPct: 0,

  // ── Preferences ───────────────────────────────────────────
  /** CRRA risk aversion */
  gamma: 4,
  /** Annual time-discount factor. */
  beta: 0.98,
  /** Bequest weight θ on u(money left + `BEQUEST_OFFSET`); 0 = none. */
  bequestWeight: 0,

  // ── Leverage ──────────────────────────────────────────────
  /** Max equity weight as a % (100 = no leverage; 150 = up to 1.5×). */
  maxEquityPct: 100,
  /** Max equity weight during retirement only (may be lower than the all-years cap). */
  retirementMaxEquityPct: 100,
  /** Real annual cost of borrowing (used only when maxEquityPct > 100). */
  borrowCost: 2,

  // ── Return dynamics (simulated model only) ────────────────
  /** 10-year variance ratios, shared with the SWR and withdrawal-strategies tools. */
  stockVr: SWR_DEFAULTS.stockVr,
  bondVr: SWR_DEFAULTS.bondVr,

  // ── Engine / Monte Carlo ──────────────────────────────────
  /** Monte Carlo paths (more = steadier, slower). */
  numPaths: 5000,
  /** Inflation used to deflate returns to real. */
  inflation: 2.1,
  /** Years each recommended equity allocation is held before the next glide step. */
  interval: 5,
} as const;

/** k in the bequest term u(money left + k), real $: keeps the utility of leaving nothing finite. */
export const BEQUEST_OFFSET = 60_000;

/**
 * Lowest guaranteed income the app accepts (real $/yr), and the least a year before guaranteed
 * income starts counts for in the score. Near $0, CRRA utility lets a few paths that run out
 * decide the result.
 */
export const MIN_GUARANTEED_INCOME = 10_000;

/** Discrete grid step for the equity-weight search (fraction of equity). */
export const GRID_STEP = 0.05;

/** Risk-aversion presets surfaced as quick buttons. */
export const GAMMA_PRESETS = [2, 3, 4, 5] as const;

/** Glide-step lengths the app offers, in years. */
export const INTERVAL_OPTIONS = [1, 2, 3, 4, 5] as const;

/**
 * Settings the web app does not expose: no bequest weight, one equity ceiling for all years, and
 * the default inflation (the forward-block bundle is rescaled at that
 * rate, so another value would move only the simulated mode). Applied to every loaded or edited input
 * so a value saved by an older version cannot linger unseen.
 */
export function withFixedSettings<T extends { maxEquityPct: unknown }>(input: T): T {
  return {
    ...input,
    bequestWeight: DEFAULTS.bequestWeight,
    inflation: DEFAULTS.inflation,
    retirementMaxEquityPct: input.maxEquityPct,
  };
}

/**
 * The form hides the borrow cost when the equity cap needs no borrowing. Its value may then be
 * stale or invalid, so validation skips it and the engine replaces it with the default
 * (`withUnusedFieldsDefaulted`), keeping an invalid hidden value out of the maths.
 */
export function isBorrowCostUsed(input: { maxEquityPct: unknown }): boolean {
  return !(typeof input.maxEquityPct === "number" && input.maxEquityPct <= 100);
}

export function withUnusedFieldsDefaulted<T extends { maxEquityPct: unknown; borrowCost: unknown }>(
  input: T,
): T {
  return isBorrowCostUsed(input) ? input : { ...input, borrowCost: DEFAULTS.borrowCost };
}
