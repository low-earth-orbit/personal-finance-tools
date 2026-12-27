import { sampleBlockIndices } from "@/utils/jst/blockBootstrap";
import { JST_BOND, JST_EQUITY } from "@/utils/jst/jstData";
import { realArithmeticFromNominalGeometric } from "@/utils/returns";
import { fillNormals } from "@/utils/rng";
import { SWR_HORIZONS, SWR_PATHS } from "./presets";
import type { SwrAllocation, SwrInput, SwrResult, SwrReturnModel } from "./types";

const VR_LAG = 10;
const PHI_LIMIT = 0.95;
const MAX_INNOVATION_CORRELATION = 0.99;
const YEARS = Math.max(...SWR_HORIZONS);
const ASSET_SEEDS = { stock: 20_241_001, bond: 20_241_002 };
const HISTORY_SEED = 20_241_003;

/** Variance ratio at lag q of an AR(1) process with coefficient phi (unit-variance stationary). */
export function vrFromPhi(phi: number, q: number = VR_LAG): number {
  let sum = 0;
  for (let k = 1; k < q; k++) sum += (1 - k / q) * phi ** k;
  return 1 + 2 * sum;
}

/** Inverts `vrFromPhi` by bisection on [-0.95, 0.95]; out-of-range ratios clamp to the ends. */
export function phiFromVr(vr: number, q: number = VR_LAG): number {
  let lo = -PHI_LIMIT;
  let hi = PHI_LIMIT;
  if (vr <= vrFromPhi(lo, q)) return lo;
  if (vr >= vrFromPhi(hi, q)) return hi;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (vrFromPhi(mid, q) < vr) lo = mid;
    else hi = mid;
  }
  const phi = (lo + hi) / 2;
  return Math.abs(phi) < 1e-9 ? 0 : phi;
}

/**
 * Correlation the two assets' yearly shocks need so that the same-year returns correlate at
 * `rho` once each follows its own AR(1). Equal to `rho` when both phis are 0. Capped at +/-0.99.
 */
export function innovationCorrelation(
  rho: number,
  phiStock: number,
  phiBond: number,
): { value: number; clamped: boolean } {
  const raw =
    (rho * (1 - phiStock * phiBond)) / Math.sqrt((1 - phiStock ** 2) * (1 - phiBond ** 2));
  const value = Math.max(-MAX_INNOVATION_CORRELATION, Math.min(MAX_INNOVATION_CORRELATION, raw));
  return { value, clamped: Math.abs(raw) > MAX_INNOVATION_CORRELATION };
}

export interface ReturnPaths {
  /** Real stock returns, indexed [path * years + t]. */
  stock: Float64Array;
  /** Real bond returns, same layout. */
  bond: Float64Array;
  years: number;
  paths: number;
}

export interface HistoricalPaths extends ReturnPaths {
  /** Years of the pooled history (stocks and bonds counted together) floored at -100%. */
  flooredYears: number;
}

export interface AssetPaths extends ReturnPaths {
  phiStock: number;
  phiBond: number;
  innovationCorrelation: number;
  correlationClamped: boolean;
}

/**
 * Draw real stock and bond return paths. Each asset's deviation from its mean follows
 * d_t = phi * d_{t-1} + sqrt(1 - phi^2) * sigma * eps_t, which keeps the one-year volatility at
 * sigma; the first deviation is drawn from the stationary distribution (sigma * eps_0). The same
 * paths feed every allocation (common random numbers).
 *
 * `order` lays out both the random draws and the returns: "path" (the default) at
 * [path * years + year], "year" at [year * paths + path]. The glide-path tool, whose number of
 * years follows its inputs, uses "year" so that a longer plan keeps the draws of the years it
 * already had. It also passes its own `seeds`.
 */
export function generateAssetPaths(
  input: Omit<SwrInput, "successRate">,
  paths: number = SWR_PATHS,
  years: number = YEARS,
  seeds: { stock: number; bond: number } = ASSET_SEEDS,
  order: "path" | "year" = "path",
): AssetPaths {
  const stock = realArithmeticFromNominalGeometric(
    input.stockReturn,
    input.stockVol,
    input.inflationRate,
  );
  const bond = realArithmeticFromNominalGeometric(
    input.bondReturn,
    input.bondVol,
    input.inflationRate,
  );
  const phiStock = phiFromVr(input.stockVr);
  const phiBond = phiFromVr(input.bondVr);
  const rho = input.correlation;
  const { value: rhoEps, clamped } = innovationCorrelation(rho, phiStock, phiBond);

  const n = paths * years;
  const zStock = fillNormals(seeds.stock, n);
  const zBond = fillNormals(seeds.bond, n);
  const rStock = new Float64Array(n);
  const rBond = new Float64Array(n);
  const kStock = Math.sqrt(1 - phiStock ** 2) * stock.vol;
  const kBond = Math.sqrt(1 - phiBond ** 2) * bond.vol;
  const orthStationary = Math.sqrt(1 - rho ** 2);
  const orthInnovation = Math.sqrt(1 - rhoEps ** 2);

  const [pathStride, yearStride] = order === "path" ? [years, 1] : [1, paths];
  for (let p = 0; p < paths; p++) {
    const base = p * pathStride;
    // Stationary first year: the same-year correlation is rho itself.
    const e0s = zStock[base];
    const e0b = rho * e0s + orthStationary * zBond[base];
    let dStock = stock.vol * e0s;
    let dBond = bond.vol * e0b;
    rStock[base] = stock.mean + dStock;
    rBond[base] = bond.mean + dBond;
    for (let t = 1; t < years; t++) {
      const k = base + t * yearStride;
      const es = zStock[k];
      const eb = rhoEps * es + orthInnovation * zBond[k];
      dStock = phiStock * dStock + kStock * es;
      dBond = phiBond * dBond + kBond * eb;
      rStock[k] = stock.mean + dStock;
      rBond[k] = bond.mean + dBond;
    }
  }

  return {
    stock: rStock,
    bond: rBond,
    years,
    paths,
    phiStock,
    phiBond,
    innovationCorrelation: rhoEps,
    correlationClamped: clamped,
  };
}

/** Population mean and standard deviation, the convention of the Python rescale. */
function moments(values: Float32Array): { mean: number; sd: number } {
  let sum = 0;
  for (const v of values) sum += v;
  const mean = sum / values.length;
  let squares = 0;
  for (const v of values) squares += (v - mean) ** 2;
  return { mean, sd: Math.sqrt(squares / values.length) };
}

const STOCK_HISTORY = moments(JST_EQUITY);
const BOND_HISTORY = moments(JST_BOND);

/**
 * Draw real return paths by stationary block bootstrap of the pooled JST history (16 countries,
 * 1871-2020; blocks of 10 years on average that never cross a country boundary). Stocks and bonds
 * come from the same country-year. Each asset is rescaled to the user's real arithmetic mean and
 * volatility, r' = m + (sigma / sd) * (r - mean). The map is affine, so it keeps the order of years,
 * each asset's memory and the stock-bond correlation of history; the correlation and VR inputs
 * are not used. The same paths feed every allocation.
 *
 * The stretch can push a tail year past a total loss, which no long-only asset can suffer, so each
 * rescaled return is floored at -100%. `flooredYears` counts the history's years that hit the floor.
 */
export function generateHistoricalPaths(
  input: SwrInput,
  paths: number = SWR_PATHS,
  years: number = YEARS,
): HistoricalPaths {
  const stock = realArithmeticFromNominalGeometric(
    input.stockReturn,
    input.stockVol,
    input.inflationRate,
  );
  const bond = realArithmeticFromNominalGeometric(
    input.bondReturn,
    input.bondVol,
    input.inflationRate,
  );
  const stockScale = stock.vol / STOCK_HISTORY.sd;
  const bondScale = bond.vol / BOND_HISTORY.sd;

  const rescaleStock = (r: number) => stock.mean + stockScale * (r - STOCK_HISTORY.mean);
  const rescaleBond = (r: number) => bond.mean + bondScale * (r - BOND_HISTORY.mean);
  let flooredYears = 0;
  for (let i = 0; i < JST_EQUITY.length; i++) {
    if (rescaleStock(JST_EQUITY[i]) < -1) flooredYears++;
  }
  for (let i = 0; i < JST_BOND.length; i++) {
    if (rescaleBond(JST_BOND[i]) < -1) flooredYears++;
  }

  // The sampler is year-major (index = t * paths + p); the paths here are path-major.
  const indices = sampleBlockIndices(years, paths, HISTORY_SEED);
  const rStock = new Float64Array(paths * years);
  const rBond = new Float64Array(paths * years);
  for (let t = 0; t < years; t++) {
    const row = t * paths;
    for (let p = 0; p < paths; p++) {
      const idx = indices[row + p];
      const k = p * years + t;
      rStock[k] = Math.max(-1, rescaleStock(JST_EQUITY[idx]));
      rBond[k] = Math.max(-1, rescaleBond(JST_BOND[idx]));
    }
  }

  return { stock: rStock, bond: rBond, years, paths, flooredYears };
}

/** Stock weights 100/0 ... 0/100 in steps of 10. */
export const SWR_ALLOCATIONS: SwrAllocation[] = Array.from({ length: 11 }, (_, i) => ({
  label: `${100 - i * 10}/${i * 10}`,
  equity: (10 - i) / 10,
}));

/**
 * Safe withdrawal rate for every allocation x horizon.
 *
 * Withdrawals come mid-year: B' = B(1 + r) - w(1 + r/2). Dividing by the cumulative growth G
 * gives B_H = G_H (1 - w S_H) with S_H = sum_t (1 + r_t/2) / G_{t+1}, so a path lasts H years
 * exactly when w < 1/S_H. The SWR is therefore the (1 - success) quantile of 1/S_H across paths,
 * with no search over w. A path whose portfolio return reaches -100% can fund nothing afterwards
 * (maximum rate 0).
 */
export function swrFromPaths(
  assets: ReturnPaths,
  successRate: number,
  horizons: readonly number[] = SWR_HORIZONS,
  allocations: SwrAllocation[] = SWR_ALLOCATIONS,
): number[][] {
  const { stock, bond, years, paths } = assets;
  const horizonAt = new Map<number, number>(horizons.map((h, i) => [h, i]));
  const quantileIndex = Math.min(paths - 1, Math.max(0, Math.floor((1 - successRate) * paths)));
  const maxRates = horizons.map(() => new Float64Array(paths));

  return allocations.map(({ equity }) => {
    for (let p = 0; p < paths; p++) {
      const base = p * years;
      let growth = 1;
      let s = 0;
      let dead = false;
      for (let t = 0; t < years; t++) {
        let rate = 0;
        if (!dead) {
          const r = equity * stock[base + t] + (1 - equity) * bond[base + t];
          if (1 + r <= 0) {
            dead = true;
          } else {
            growth *= 1 + r;
            s += (1 + r / 2) / growth;
            rate = 1 / s;
          }
        }
        const h = horizonAt.get(t + 1);
        if (h !== undefined) maxRates[h][p] = rate;
      }
    }
    return maxRates.map((values) => {
      const sorted = Float64Array.from(values).sort();
      return sorted[quantileIndex];
    });
  });
}

/** The full table for the current inputs; deterministic for identical inputs. */
export function computeSwrTable(
  input: SwrInput,
  options: { paths?: number; returnModel?: SwrReturnModel } = {},
): SwrResult {
  const paths = options.paths ?? SWR_PATHS;
  const returnModel = options.returnModel ?? "simulated";
  const successRate = input.successRate / 100;
  const table = { returnModel, horizons: SWR_HORIZONS, allocations: SWR_ALLOCATIONS };

  if (returnModel === "historical") {
    const history = generateHistoricalPaths(input, paths);
    return {
      ...table,
      rates: swrFromPaths(history, successRate),
      flooredYears: history.flooredYears,
      phiStock: null,
      phiBond: null,
      innovationCorrelation: null,
      correlationClamped: false,
    };
  }

  const assets = generateAssetPaths(input, paths);
  return {
    ...table,
    rates: swrFromPaths(assets, successRate),
    flooredYears: 0,
    phiStock: assets.phiStock,
    phiBond: assets.phiBond,
    innovationCorrelation: assets.innovationCorrelation,
    correlationClamped: assets.correlationClamped,
  };
}
