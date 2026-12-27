/**
 * Glide-path recommender engine — TypeScript port of `analysis/glide_path/recommender.py`.
 *
 * Optimizes the equity weight at each interval step by Monte Carlo coordinate ascent under
 * common random numbers, maximizing expected discounted CRRA utility of retirement
 * consumption. Real (today's) dollars; nominal geometric curve means are converted to real
 * arithmetic means before sampling; mid-year cash flow earns a half-year; a depleted
 * portfolio absorbs at zero.
 *
 * Spending: the first year withdraws `withdrawalRate` of the balance the path reaches at
 * retirement. Later years follow the withdrawal-strategies tool's floor-and-ceiling rule, which
 * at the default limits (0 and 0) repeats the first year's real amount. Income is the withdrawal
 * plus guaranteed income from `guaranteedStartAge`; inside u(c), a year before it (a bridge)
 * counts for no less than `MIN_GUARANTEED_INCOME`, so running out then has a finite cost. An optional bequest term θ·u(final balance + k)
 * uses the same γ. Supports leverage (equity weight > 1, borrowing at a real cost).
 *
 * Two sampling modes:
 *   "iid-mc" — iid normal returns from the forward-CMA curve (default; the no-recovery
 *     baseline — see docs/glide-path/methodology.md §3 and §3d).
 *   "forward-block" — stationary block bootstrap from JST pooled history rescaled to
 *     forward-CMA marginals (the historical-sequencing scenario).
 *
 * One simulation kernel (`simulatePaths`) serves the optimizer and the outcome stats; the
 * optimizer resumes it from a checkpoint so the years before the step being scanned are
 * simulated once per scan, not once per candidate. Intended to run inside a Web Worker.
 */

import { fillNormals } from "../rng";
import { sampleBlockPaths } from "@/utils/jst/blockBootstrap";
import { floorCeilingWithdrawal } from "@/utils/withdrawal-strategies/engine";
import {
  BEQUEST_OFFSET,
  DEFAULT_ALLOC_CURVE,
  GRID_STEP,
  MIN_GUARANTEED_INCOME,
  withUnusedFieldsDefaulted,
  type AllocAnchor,
} from "./presets";
import { realArithmeticFromNominalGeometric } from "@/utils/returns";
import type {
  GlidePathInput,
  GlidePathResult,
  GlidePathReturnMode,
  ScheduleBlock,
  SlopeDir,
} from "./types";

const FLOOR = 1.0; // numerical floor on consumption (real $); a numerical guard, not a
// spending-floor assumption (bridge years use floorArr instead)
const FLAT_BAND = 0.1; // |Δ equity| within this is "Flat"
const TENT_WINDOW = 15; // years either side of retirement searched for the tent bottom
const SEED = 0x9e3779b9;
const STATS_SEED = 0x85ebca6b;
const SELECT_SEED = 0xc2b2ae35;
const MIN_OPT_PATHS = 200;
export const MAX_OPT_PATHS = 50000;
const MAX_STATS_PATHS = 8000;
const BAD_CASE = 0.05; // percentile of average retirement income reported as the bad case

// ── small numeric helpers ─────────────────────────────────────────────────────
/** Linear interpolation on ascending `xs`, clamped at the endpoints. */
function interp(x: number, xs: number[], ys: number[]): number {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let hi = 1;
  while (hi < n && xs[hi] < x) hi++;
  const lo = hi - 1;
  const t = (x - xs[lo]) / (xs[hi] - xs[lo]);
  return ys[lo] + t * (ys[hi] - ys[lo]);
}

function ceFromUtil(u: number, gamma: number): number {
  if (Math.abs(gamma - 1) < 1e-9) return Math.exp(u);
  const x = (1 - gamma) * u;
  // Only reachable when a bequest gain pushes utility past the CRRA bound.
  if (x <= 0) return Infinity;
  return Math.pow(x, 1 / (1 - gamma));
}

/**
 * CRRA utility of consumption `c` at risk aversion `gamma`. A whole-number γ up to 10 multiplies
 * instead of calling Math.pow, which dominates the run time once spending varies from year to
 * year.
 */
export function crraUtility(gamma: number): (c: number) => number {
  if (Math.abs(gamma - 1) < 1e-9) return Math.log;
  const power = gamma - 1;
  if (Number.isInteger(power) && power >= 1 && power <= 9) {
    return (c) => {
      let product = c;
      for (let i = 1; i < power; i++) product *= c;
      return -1 / (power * product);
    };
  }
  const inverse = 1 / (1 - gamma);
  return (c) => Math.pow(c, 1 - gamma) * inverse;
}

/**
 * Index of the maximum; among (near-)exact ties, the middle one. When the allocation cannot
 * matter (no savings at all) every weight scores identically, and a first-wins argmax would then
 * report 0% equity.
 */
export function tieMiddleArgmax(values: ArrayLike<number>, rtol = 1e-12): number {
  let best = -Infinity;
  for (let i = 0; i < values.length; i++) if (values[i] > best) best = values[i];
  const tied: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (values[i] >= best - rtol * Math.abs(best)) tied.push(i);
  }
  return tied[Math.floor(tied.length / 2)];
}

// ── return curve → per-grid (real arithmetic mean, vol) ───────────────────────
/**
 * Precompute (real mean, vol) for every grid weight. For w > 1 (leverage): borrow (w-1)
 * at the real `borrowCostPct` to hold w in the all-equity portfolio — real mean
 * w·eq − (w−1)·borrow, vol w·eqVol.
 */
function buildGridStats(
  grid: Float64Array,
  curve: AllocAnchor[],
  inflationPct: number,
  borrowCostPct: number,
): {
  gridMean: Float64Array;
  gridVol: Float64Array;
} {
  const sorted = [...curve].sort((a, b) => a[0] - b[0]);
  const cw = sorted.map((t) => t[0]);
  const stats = sorted.map((t) => realArithmeticFromNominalGeometric(t[1], t[2], inflationPct));
  const cmReal = stats.map((s) => s.mean);
  const cv = stats.map((s) => s.vol);
  const eqMean = interp(1, cw, cmReal);
  const eqVol = interp(1, cw, cv);
  const borrowReal = borrowCostPct / 100;

  const gridMean = new Float64Array(grid.length);
  const gridVol = new Float64Array(grid.length);
  for (let g = 0; g < grid.length; g++) {
    const w = grid[g];
    if (w > 1) {
      gridMean[g] = w * eqMean - (w - 1) * borrowReal;
      gridVol[g] = w * eqVol;
    } else {
      gridMean[g] = interp(w, cw, cmReal);
      gridVol[g] = interp(w, cw, cv);
    }
  }
  return { gridMean, gridVol };
}

// ── simulation context ────────────────────────────────────────────────────────
interface SimCtx {
  /** Sampling mode: "iid" = normal draws from curve; "block" = historical block paths. */
  mode: "iid" | "block";
  // iid mode — per-grid precomputed (mean, vol)
  gridMean: Float64Array;
  gridVol: Float64Array;
  // block mode — equity weights per grid index + realized return paths
  grid: Float64Array;
  eqPaths: Float32Array; // [nYears * nPaths] row-major
  bdPaths: Float32Array; // [nYears * nPaths] row-major
  borrowReal: number; // real cost of leverage (fraction)
  // common
  accumYears: number;
  retireYears: number;
  disc: Float64Array; // beta^t, length retireYears
  guarArr: Float64Array; // guaranteed income per retirement year (0 before it starts)
  floorArr: Float64Array; // lowest income u(c) counts before guaranteed income starts, then 0
  /** Guaranteed income, and the retirement year it starts in. */
  guaranteed: number;
  guaranteedDelay: number;
  /** βᵗ·u(income without a withdrawal) per retirement year: the years after a portfolio runs out. */
  noDrawU: Float64Array;
  bequestWeight: number; // θ; 0 = money left at death is worth nothing
  bequestOffset: number; // k > 0 in u(final balance + k)
  wr: number; // first-year withdrawal rate (fraction)
  cut: number; // floor: largest fall below the first-year withdrawal (fraction)
  raise: number; // ceiling: largest rise above it (fraction)
  contrib: number;
  startSavings: number;
  crra: (c: number) => number;
}

/** Real portfolio return in simulation year `i` on path `p` for grid index `idx`. */
function portfolioReturn(
  ctx: SimCtx,
  idx: number,
  i: number,
  n: number,
  p: number,
  Z: Float64Array,
): number {
  if (ctx.mode === "block") {
    const w = ctx.grid[idx];
    const ep = ctx.eqPaths[i * n + p];
    return w > 1 ? w * ep - (w - 1) * ctx.borrowReal : w * ep + (1 - w) * ctx.bdPaths[i * n + p];
  }
  return ctx.gridMean[idx] + ctx.gridVol[idx] * Z[i * n + p];
}

/**
 * Grow `bal` on path `p` through working years `[fromYear, toYear)`: mid-year contributions; a
 * negative balance floors at 0.
 */
function accumulate(
  yearIdx: Int32Array,
  ctx: SimCtx,
  Z: Float64Array,
  n: number,
  p: number,
  bal: number,
  fromYear: number,
  toYear: number,
) {
  for (let i = fromYear; i < toYear; i++) {
    const r = portfolioReturn(ctx, yearIdx[i], i, n, p, Z);
    const grown = bal * (1 + r);
    bal = (grown < 0 ? 0 : grown) + ctx.contrib * (1 + r / 2);
  }
  return bal;
}

/** Per-path state at the start of simulation year `year`, for resuming the kernel mid-path. */
interface Checkpoint {
  year: number;
  bal: Float64Array;
  /** First-year withdrawal, once `year` is past the first retirement year. */
  first: Float64Array;
  /** Discounted consumption utility accrued before `year`. */
  u: Float64Array;
}

interface PathTotals {
  /** Σ over paths of total utility (discounted consumption utility + bequest term). */
  utility: number;
  /** Σ over paths of discounted consumption utility only. */
  consUtility: number;
  /** Paths with an income shortfall (a year the portfolio can't pay the planned withdrawal). */
  shortfalls: number;
}

/** Per-path outcomes, filled when a caller asks for them. */
interface PathOutcomes {
  /** Average yearly retirement income (guaranteed income plus withdrawals). */
  income: Float64Array;
  retirementBalance: Float64Array;
  finalBalance: Float64Array;
}

/**
 * The single simulation kernel: run `n` paths of one per-year allocation (grid indices) from
 * today and sum their outcomes.
 *
 * The first retirement year plans to withdraw wr × the balance at retirement; later years follow
 * `floorCeilingWithdrawal` on the start-of-year balance. Each withdrawal is capped at what the
 * portfolio can afford; consumption = guaranteed income + withdrawal (floored at the bridge
 * floor before guaranteed income starts), scored by CRRA, plus θ·u(final balance + k).
 *
 * The optimizer splits a run in two. `until` stops at the start of year `until.year`, writes
 * each path's state there and returns empty totals. `from` resumes from such a checkpoint and
 * gives the same utility totals as a run from year 0 (the per-path arithmetic is the same
 * sequence); its shortfall count and `outcomes` cover the resumed years only.
 */
function simulatePaths(
  yearIdx: Int32Array,
  ctx: SimCtx,
  Z: Float64Array,
  n: number,
  outcomes: PathOutcomes | null = null,
  from: Checkpoint | null = null,
  until: Checkpoint | null = null,
): PathTotals {
  const { accumYears, retireYears, disc, guarArr, floorArr, noDrawU, wr, cut, raise } = ctx;
  const { guaranteed, guaranteedDelay } = ctx;
  const { crra, bequestWeight, bequestOffset } = ctx;
  const plannedWithdrawal = floorCeilingWithdrawal; // local: called once per path-year
  // Constant dollars: a path's income is the same in every fully funded year, so its utility is
  // computed once per path (twice with a bridge) instead of once per path-year.
  const constantDollar = cut === 0 && raise === 0;
  const firstYear = from ? from.year : 0;
  const endYear = until ? until.year : accumYears + retireYears;
  const accumEnd = endYear < accumYears ? endYear : accumYears;
  const retireFrom = firstYear > accumYears ? firstYear : accumYears;
  let utilitySum = 0;
  let consSum = 0;
  let shortfalls = 0;
  for (let p = 0; p < n; p++) {
    let u = from ? from.u[p] : 0;
    let bal = from ? from.bal[p] : ctx.startSavings;
    bal = accumulate(yearIdx, ctx, Z, n, p, bal, firstYear, accumEnd);
    const first = firstYear > accumYears ? from!.first[p] : wr * bal;
    let bridgeU = 0;
    let fullU = 0;
    if (constantDollar && retireFrom < endYear) {
      if (retireFrom - accumYears < guaranteedDelay) {
        bridgeU = crra(Math.max(first, floorArr[0], FLOOR));
      }
      fullU = crra(Math.max(guaranteed + first, FLOOR));
    }
    if (outcomes) outcomes.retirementBalance[p] = bal;
    let sumIncome = 0;
    // A portfolio wiped out before retirement plans to withdraw nothing: a shortfall from year one.
    let shortfall = first <= 0;
    for (let i = retireFrom; i < endYear; i++) {
      const t = i - accumYears;
      const r = portfolioReturn(ctx, yearIdx[i], i, n, p, Z);
      let grown = bal * (1 + r);
      if (grown < 0) grown = 0;
      const planned = constantDollar ? first : plannedWithdrawal(bal, first, wr, cut, raise);
      const cost = planned * (1 + r / 2); // the withdrawal and the half-year return it forgoes
      let wdr = planned;
      if (cost <= grown) {
        bal = grown - cost;
      } else {
        wdr = grown / (1 + r / 2);
        bal = 0;
        shortfall = true;
      }
      if (constantDollar && wdr === planned) {
        u += disc[t] * (t < guaranteedDelay ? bridgeU : fullU);
      } else if (wdr === 0) {
        u += noDrawU[t];
      } else {
        let c = guarArr[t] + wdr;
        if (c < floorArr[t]) c = floorArr[t];
        if (c < FLOOR) c = FLOOR;
        u += disc[t] * crra(c);
      }
      sumIncome += guarArr[t] + wdr;
    }
    if (until) {
      until.bal[p] = bal;
      until.first[p] = first;
      until.u[p] = u;
      continue;
    }
    consSum += u;
    utilitySum += bequestWeight > 0 ? u + bequestWeight * crra(bal + bequestOffset) : u;
    if (outcomes) {
      outcomes.income[p] = sumIncome / retireYears;
      outcomes.finalBalance[p] = bal;
    }
    if (shortfall) shortfalls++;
  }
  return { utility: utilitySum, consUtility: consSum, shortfalls };
}

/** Mean total utility (consumption + bequest) — the optimizer's objective. */
function meanUtility(yearIdx: Int32Array, ctx: SimCtx, Z: Float64Array, n: number): number {
  return simulatePaths(yearIdx, ctx, Z, n).utility / n;
}

interface PathStats {
  ceIncome: number;
  /** CE including the bequest gain over leaving nothing (= ceIncome when θ = 0). */
  welfareCe: number;
  /** Fraction of paths with an income shortfall. */
  depletion: number;
  medianIncome: number;
  badCaseIncome: number;
  medianRetirementBalance: number;
  medianBequest: number;
}

/** Linearly interpolated percentile (`q` in 0..1) of `values`, which it sorts in place. */
function percentile(values: Float64Array, q: number): number {
  values.sort();
  const at = q * (values.length - 1);
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return values[lo] + (at - lo) * (values[hi] - values[lo]);
}

/** Out-of-sample outcome stats for a fixed per-year path, simulated from today. */
function computeStats(
  yearIdx: Int32Array,
  ctx: SimCtx,
  Z: Float64Array,
  n: number,
  gamma: number,
): PathStats {
  const outcomes: PathOutcomes = {
    income: new Float64Array(n),
    retirementBalance: new Float64Array(n),
    finalBalance: new Float64Array(n),
  };
  const totals = simulatePaths(yearIdx, ctx, Z, n, outcomes);
  let discSum = 0;
  for (let t = 0; t < ctx.retireYears; t++) discSum += ctx.disc[t];
  const { bequestWeight: theta, bequestOffset: k } = ctx;
  const leaveNothing = theta > 0 ? theta * ctx.crra(k) : 0;
  return {
    ceIncome: ceFromUtil(totals.consUtility / n / discSum, gamma),
    welfareCe: ceFromUtil((totals.utility / n - leaveNothing) / discSum, gamma),
    depletion: totals.shortfalls / n,
    medianIncome: percentile(outcomes.income, 0.5),
    badCaseIncome: percentile(outcomes.income, BAD_CASE),
    medianRetirementBalance: percentile(outcomes.retirementBalance, 0.5),
    medianBequest: percentile(outcomes.finalBalance, 0.5),
  };
}

// ── coordinate ascent ─────────────────────────────────────────────────────────
function optimize(
  ctx: SimCtx,
  Z: Float64Array,
  n: number,
  blockStart: Int32Array,
  blockEnd: Int32Array,
  blockOfYear: Int32Array,
  maxGridByBlock: Int32Array,
  maxPasses: number,
): Int32Array {
  const nYears = ctx.accumYears + ctx.retireYears;
  const nBlocks = blockStart.length;
  const yearIdx = new Int32Array(nYears);

  // Flat init: the best single weight applied to every year (shape-neutral start); exact
  // ties take the middle tied weight.
  const maxFlatG = Math.min(...Array.from(maxGridByBlock));
  const flatU = new Float64Array(maxFlatG + 1);
  for (let g = 0; g <= maxFlatG; g++) {
    yearIdx.fill(g);
    flatU[g] = meanUtility(yearIdx, ctx, Z, n);
  }
  const bestFlatG = tieMiddleArgmax(flatU);
  const blockIdx = new Int32Array(nBlocks).fill(bestFlatG);
  for (let i = 0; i < nYears; i++) yearIdx[i] = blockIdx[blockOfYear[i]];

  const checkpoint: Checkpoint = {
    year: 0,
    bal: new Float64Array(n),
    first: new Float64Array(n),
    u: new Float64Array(n),
  };
  const candidateU = new Float64Array(Math.max(...Array.from(maxGridByBlock)) + 1);
  for (let pass = 0; pass < maxPasses; pass++) {
    const forward = pass % 2 === 0;
    let changed = false;
    for (let k = 0; k < nBlocks; k++) {
      const b = forward ? k : nBlocks - 1 - k;
      const s = blockStart[b];
      const e = blockEnd[b];
      const currentG = blockIdx[b];
      // The years before this block do not change during its scan: simulate them once and
      // resume every candidate from that checkpoint.
      let from: Checkpoint | null = null;
      if (s > 0) {
        checkpoint.year = s;
        simulatePaths(yearIdx, ctx, Z, n, null, null, checkpoint);
        from = checkpoint;
      }
      for (let g = 0; g <= maxGridByBlock[b]; g++) {
        for (let i = s; i < e; i++) yearIdx[i] = g;
        candidateU[g] = simulatePaths(yearIdx, ctx, Z, n, null, from).utility / n;
      }
      const currentU = candidateU[currentG];
      const tol = 1e-12 * Math.abs(currentU); // relative: CRRA utilities can be ~1e-14
      let bestU = currentU;
      let bestG = currentG;
      for (let g = 0; g <= maxGridByBlock[b]; g++) {
        if (candidateU[g] > bestU + tol) {
          bestU = candidateU[g];
          bestG = g;
        }
      }
      for (let i = s; i < e; i++) yearIdx[i] = bestG;
      if (bestG !== blockIdx[b]) {
        blockIdx[b] = bestG;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return blockIdx;
}

function expand(blockIdx: Int32Array, blockOfYear: Int32Array, nYears: number): Int32Array {
  const yearIdx = new Int32Array(nYears);
  for (let i = 0; i < nYears; i++) yearIdx[i] = blockIdx[blockOfYear[i]];
  return yearIdx;
}

function classify(d: number): SlopeDir {
  return d > FLAT_BAND ? "Rising" : d < -FLAT_BAND ? "Falling" : "Flat";
}

/**
 * Shape descriptors of a per-year equity path whose steps start at `blockStart`: the slope of
 * each phase (first-to-last change) and the tent year (index from the start of the plan).
 *
 * The final retirement step is left out of the retirement slope and the tent when at least two
 * steps remain. It is a fixed-horizon optimum that mostly changes what is left behind, not what
 * is spent. The tent is the lowest weight within TENT_WINDOW years either side of
 * retirement; ties go to the retirement side, then to the year nearest retirement.
 */
export function describeShape(
  weights: ArrayLike<number>,
  blockStart: ArrayLike<number>,
  accumYears: number,
): { accumDir: SlopeDir; retireDir: SlopeDir; tentYear: number } {
  const nYears = weights.length;
  const nBlocks = blockStart.length;
  let retireBlocks = 0;
  for (let b = 0; b < nBlocks; b++) if (blockStart[b] >= accumYears) retireBlocks++;
  const shapeEnd = retireBlocks >= 3 ? blockStart[nBlocks - 1] : nYears;

  let tentYear = accumYears;
  const tentEnd = Math.min(accumYears + TENT_WINDOW, shapeEnd);
  for (let i = accumYears + 1; i < tentEnd; i++) if (weights[i] < weights[tentYear]) tentYear = i;
  for (let i = accumYears - 1; i >= Math.max(0, accumYears - TENT_WINDOW); i--) {
    if (weights[i] < weights[tentYear]) tentYear = i;
  }

  const slope = (from: number, to: number): SlopeDir =>
    to - from >= 2 ? classify(weights[to - 1] - weights[from]) : "n/a";
  return { accumDir: slope(0, accumYears), retireDir: slope(accumYears, shapeEnd), tentYear };
}

function clampPathCount(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Regular search grid that never exceeds the requested cap. */
export function buildEquityGrid(maxLeverage: number): Float64Array {
  const fullSteps = Math.floor((maxLeverage + 1e-9) / GRID_STEP);
  const grid = new Float64Array(fullSteps + 1);

  for (let g = 0; g <= fullSteps; g++) grid[g] = Math.round(g * GRID_STEP * 1e6) / 1e6;

  return grid;
}

// ── public entry point ────────────────────────────────────────────────────────
/**
 * Recommend the welfare-maximizing equity glide path for the given inputs. Pure and
 * deterministic for a given `seed`. `seed = 0` is the canonical draw; bumping it reseeds the
 * Monte Carlo to a different-but-reproducible draw (the opt-in "re-roll"). Runs the optimizer
 * and the out-of-sample stats. Intended to be called from the Web Worker.
 *
 * `returnMode`:
 *   "iid-mc" (default) — iid normal draws from the forward-CMA curve. The conservative
 *     no-recovery baseline; forward-block's flat-100% depends on the full-sample joint
 *     sequence structure (see methodology §3c–§3d for the era cuts and CE regret).
 *   "forward-block" — stationary block bootstrap from JST pooled history rescaled to
 *     forward-CMA marginals. Captures sequence risk (mean reversion, bond persistence)
 *     while honoring the user's return assumptions — the historical-sequencing scenario.
 */
export function recommendGlidePath(
  rawInput: GlidePathInput,
  curve: AllocAnchor[] = DEFAULT_ALLOC_CURVE,
  seed = 0,
  returnMode: GlidePathReturnMode = "iid-mc",
): GlidePathResult {
  // Hidden form fields may hold stale or invalid values; they must not reach the maths.
  const input = withUnusedFieldsDefaulted(rawInput);
  const accumYears = Math.max(1, Math.round(input.retirementAge - input.startAge));
  const retireYears = Math.max(1, Math.round(input.planningAge - input.retirementAge));
  const nYears = accumYears + retireYears;
  // The UI accepts whole years; normalize defensively for callers that bypass form validation.
  const interval = Math.min(10, Math.max(1, Math.round(input.interval)));
  const gamma = input.gamma;
  const maxLeverage = Math.max(GRID_STEP, input.maxEquityPct / 100);
  const retirementMaxLeverage = Math.min(
    maxLeverage,
    Math.max(0, (input.retirementMaxEquityPct ?? input.maxEquityPct) / 100),
  );

  // Grid of candidate equity weights 0..maxLeverage (weights > 1 are leveraged).
  const grid = buildEquityGrid(maxLeverage);
  const G = grid.length;
  const { gridMean, gridVol } = buildGridStats(grid, curve, input.inflation, input.borrowCost);

  // Guaranteed income starts `guaranteedDelay` years into retirement; income before then is the
  // withdrawal alone. Inside u(c), those bridge years count for at least the lowest guaranteed
  // income the app accepts: at $0 a few paths that run out early would decide the whole score.
  const guaranteed = input.guaranteedIncome;
  const guaranteedDelay = Math.max(
    0,
    Math.round((input.guaranteedStartAge ?? input.retirementAge) - input.retirementAge),
  );
  const guarArr = new Float64Array(retireYears);
  const floorArr = new Float64Array(retireYears);
  for (let t = 0; t < retireYears; t++) {
    const started = t >= guaranteedDelay;
    guarArr[t] = started ? guaranteed : 0;
    floorArr[t] = started ? 0 : Math.min(guaranteed, MIN_GUARANTEED_INCOME);
  }
  const bequestWeight = Math.max(0, input.bequestWeight ?? 0);
  const disc = new Float64Array(retireYears);
  for (let t = 0; t < retireYears; t++) disc[t] = Math.pow(input.beta, t);

  // Block layout: equity is constant within each interval block; the last absorbs the remainder.
  // Do not let a 5-year block straddle retirement: the retirement ceiling applies to
  // every retirement year, without unnecessarily limiting the preceding working years.
  const starts: number[] = [];
  const ends: number[] = [];
  for (let start = 0; start < nYears; ) {
    const phaseEnd = start < accumYears ? accumYears : nYears;
    const end = Math.min(start + interval, phaseEnd);
    starts.push(start);
    ends.push(end);
    start = end;
  }
  const nBlocks = starts.length;
  const blockOfYear = new Int32Array(nYears);
  const blockStart = Int32Array.from(starts);
  const blockEnd = Int32Array.from(ends);
  const retirementMaxGrid = Math.floor((retirementMaxLeverage + 1e-9) / GRID_STEP);
  const maxGridByBlock = new Int32Array(nBlocks);
  for (let b = 0; b < nBlocks; b++) {
    maxGridByBlock[b] = blockStart[b] < accumYears ? G - 1 : retirementMaxGrid;
    for (let year = blockStart[b]; year < blockEnd[b]; year++) blockOfYear[year] = b;
  }

  const nOpt = clampPathCount(input.numPaths, MIN_OPT_PATHS, MAX_OPT_PATHS);
  const nStats = MAX_STATS_PATHS;
  const passes = 6;
  // Offset all seeds by the re-roll nonce so a new draw is independent yet reproducible.
  // seed = 0 leaves the base seeds untouched (the canonical draw).
  const optSeed = (SEED + Math.imul(seed, 0x9e3779b9)) >>> 0;
  const statsSeed = (STATS_SEED + Math.imul(seed, 0x85ebca6b)) >>> 0;
  const selectSeed = (SELECT_SEED + Math.imul(seed, 0x27d4eb2f)) >>> 0;

  // Build mode-specific samples for optimization, stats, and flat-comparator selection.
  // iid: Box-Muller normals; block: stationary bootstrap from pre-rescaled JST history.
  const isBlock = returnMode === "forward-block";
  const borrowReal = input.borrowCost / 100;
  let Z: Float64Array;
  let Zf: Float64Array;
  let Zs: Float64Array;
  let optEqPaths: Float32Array;
  let optBdPaths: Float32Array;
  let stEqPaths: Float32Array;
  let stBdPaths: Float32Array;
  let selEqPaths: Float32Array;
  let selBdPaths: Float32Array;

  if (isBlock) {
    Z = new Float64Array(0);
    Zf = new Float64Array(0);
    Zs = new Float64Array(0);
    ({ eqPaths: optEqPaths, bdPaths: optBdPaths } = sampleBlockPaths(nYears, nOpt, optSeed));
    ({ eqPaths: stEqPaths, bdPaths: stBdPaths } = sampleBlockPaths(nYears, nStats, statsSeed));
    ({ eqPaths: selEqPaths, bdPaths: selBdPaths } = sampleBlockPaths(nYears, nStats, selectSeed));
  } else {
    Z = fillNormals(optSeed, nYears * nOpt);
    Zf = fillNormals(statsSeed, nYears * nStats);
    Zs = fillNormals(selectSeed, nYears * nStats);
    optEqPaths = new Float32Array(0);
    optBdPaths = new Float32Array(0);
    stEqPaths = new Float32Array(0);
    stBdPaths = new Float32Array(0);
    selEqPaths = new Float32Array(0);
    selBdPaths = new Float32Array(0);
  }

  const crra = crraUtility(gamma);
  const noDrawU = disc.map((d, t) => d * crra(Math.max(guarArr[t], floorArr[t], FLOOR)));

  // Build the optimization context (opt paths), stats context (stats paths), and the
  // flat-selection context. The three share everything except the sampled paths.
  const ctxBase = {
    mode: isBlock ? ("block" as const) : ("iid" as const),
    gridMean,
    gridVol,
    grid,
    borrowReal,
    accumYears,
    retireYears,
    disc,
    guarArr,
    floorArr,
    guaranteed,
    guaranteedDelay,
    noDrawU,
    bequestWeight,
    bequestOffset: BEQUEST_OFFSET,
    wr: input.withdrawalRate / 100,
    cut: input.floorPct / 100,
    raise: input.ceilingPct / 100,
    contrib: input.annualContribution,
    startSavings: input.startSavings,
    crra,
  };
  const ctx: SimCtx = {
    ...ctxBase,
    eqPaths: optEqPaths,
    bdPaths: optBdPaths,
  };
  const ctxStats: SimCtx = {
    ...ctxBase,
    eqPaths: stEqPaths,
    bdPaths: stBdPaths,
  };
  const ctxSelect: SimCtx = {
    ...ctxBase,
    eqPaths: selEqPaths,
    bdPaths: selBdPaths,
  };

  // ── optimization + out-of-sample stats ───────────────────────────────────────
  const blockIdx = optimize(
    ctx,
    Z,
    nOpt,
    blockStart,
    blockEnd,
    blockOfYear,
    maxGridByBlock,
    passes,
  );
  const yearIdx = expand(blockIdx, blockOfYear, nYears);
  const weights: number[] = [];
  for (let i = 0; i < nYears; i++) weights.push(grid[yearIdx[i]]);

  const st = computeStats(yearIdx, ctxStats, Zf, nStats, gamma);

  // ── best single constant (flat) equity weight ────────────────────────────────
  // The glide path's edge over the best *constant* allocation is typically tiny, so we
  // report that simpler alternative for the UI to quantify the gap and recommend the
  // behaviorally-stickier flat weight. Choose it on its own selection sample, independent
  // of both the optimization sample (tail-sensitive utility plus leverage can overfit
  // rare bad paths and pick a fragile constant weight) and the stats sample (an argmax
  // over candidates on the scoring draw would hand the flat comparator a selection
  // advantage over the fixed glide). The winner is then scored on the same stats sample
  // as the glide. The raw optimized glide is still returned and charted; the UI can
  // recommend this flatter comparator when it is materially better.
  const flatIdx = new Int32Array(nYears);
  const flatU = new Float64Array(retirementMaxGrid + 1);
  for (let g = 0; g <= retirementMaxGrid; g++) {
    flatIdx.fill(g);
    flatU[g] = meanUtility(flatIdx, ctxSelect, Zs, nStats);
  }
  const bestFlatG = tieMiddleArgmax(flatU);
  flatIdx.fill(bestFlatG);
  const flatStats = computeStats(flatIdx, ctxStats, Zf, nStats, gamma);

  // ── schedule + shape descriptors ─────────────────────────────────────────────
  const schedule: ScheduleBlock[] = [];
  for (let b = 0; b < nBlocks; b++) {
    const yearStart = blockStart[b];
    const yearEnd = blockEnd[b] - 1;
    schedule.push({
      step: b,
      yearStart,
      yearEnd,
      ageStart: input.startAge + yearStart,
      phase: yearStart < accumYears ? "accum" : "retire",
      equityPct: Math.round(grid[blockIdx[b]] * 1000) / 10,
    });
  }

  const { accumDir, retireDir, tentYear } = describeShape(weights, blockStart, accumYears);

  return {
    schedule,
    equityByYear: weights.map((w) => Math.round(w * 1e4) / 1e4),
    accumDir,
    retireDir,
    tentPct: Math.round(weights[tentYear] * 1000) / 10,
    tentAge: input.startAge + tentYear,
    ceIncome: Math.round(st.ceIncome),
    flatEquityPct: Math.round(grid[bestFlatG] * 1000) / 10,
    flatCeIncome: Math.round(flatStats.ceIncome),
    welfareCe: Number.isFinite(st.welfareCe) ? Math.round(st.welfareCe) : null,
    flatWelfareCe: Number.isFinite(flatStats.welfareCe) ? Math.round(flatStats.welfareCe) : null,
    medianBequest: Math.round(st.medianBequest),
    flatMedianBequest: Math.round(flatStats.medianBequest),
    medianIncome: Math.round(st.medianIncome),
    badCaseIncome: Math.round(st.badCaseIncome),
    flatMedianIncome: Math.round(flatStats.medianIncome),
    flatBadCaseIncome: Math.round(flatStats.badCaseIncome),
    depletion: Math.round(st.depletion * 1e4) / 1e4,
    flatDepletion: Math.round(flatStats.depletion * 1e4) / 1e4,
    medianRetirementBalance: Math.round(st.medianRetirementBalance),
    flatMedianRetirementBalance: Math.round(flatStats.medianRetirementBalance),
    params: {
      accumYears,
      retireYears,
      guaranteed,
      guaranteedDelay,
      withdrawalRate: input.withdrawalRate,
      floorPct: input.floorPct,
      ceilingPct: input.ceilingPct,
      bequestWeight,
      maxLeverage,
      retirementMaxLeverage,
      borrowCost: input.borrowCost,
      gamma,
      interval,
      returnMode,
    },
  };
}
