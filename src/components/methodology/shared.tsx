import { ALLOCATIONS, CMA } from "@/utils/allocations";
import { geometricToArithmetic, realArithmeticFromNominalGeometric } from "@/utils/returns";
import { fillNormals, mulberry32 } from "@/utils/rng";
import { JST_OBSERVATIONS } from "@/utils/jst/jstData";
import { innovationCorrelation, phiFromVr } from "@/utils/swr/engine";
import { DEFAULTS as SWR_DEFAULTS } from "@/utils/swr/presets";
import { DataTable, Formula, pct, type SectionDef } from "./parts";

/**
 * Sections that several methodology pages need. Each page includes the full text of the ones it
 * uses, so a page can be read, or handed to an AI assistant, on its own.
 */

const INFLATION = SWR_DEFAULTS.inflationRate;

/** Country runs of the pooled history, in the order the sampler numbers them. */
export const HISTORY_RUNS: readonly (readonly [country: string, first: number, last: number])[] = [
  ["Australia", 1900, 2020],
  ["Belgium", 1871, 1913],
  ["Belgium", 1920, 2020],
  ["Switzerland", 1900, 1914],
  ["Switzerland", 1916, 2020],
  ["Germany", 1871, 1943],
  ["Germany", 1949, 2020],
  ["Denmark", 1873, 1914],
  ["Denmark", 1916, 2020],
  ["Spain", 1900, 1936],
  ["Spain", 1941, 2020],
  ["Finland", 1896, 2020],
  ["France", 1871, 2020],
  ["United Kingdom", 1871, 2020],
  ["Italy", 1871, 2020],
  ["Japan", 1886, 1945],
  ["Japan", 1948, 2020],
  ["Netherlands", 1900, 2020],
  ["Norway", 1881, 2020],
  ["Portugal", 1871, 2020],
  ["Sweden", 1871, 2020],
  ["United States", 1872, 2020],
];

export function returnConversion(): SectionDef {
  const row = (name: string, g: number, v: number) => {
    const real = realArithmeticFromNominalGeometric(g, v, INFLATION);
    return [
      name,
      `${g}%`,
      `${v}%`,
      pct(geometricToArithmetic(g / 100, v / 100), 4),
      pct(real.mean, 4),
      pct(real.vol, 4),
    ];
  };
  return {
    id: "return-conversion",
    title: "Converting a return into a yearly average",
    body: (
      <>
        <p>
          Return inputs are nominal compound (geometric) rates: the steady rate that gives the same
          ending value. A simulation draws single years, so it needs the yearly average (arithmetic)
          return, which is higher because ups and downs drag the compound rate below the average.
          Convert first, then take inflation out.
        </p>
        <Formula>
          {`g = nominal compound return, σ = nominal volatility, i = inflation (all as fractions)
q = (1 + g)²
a = √( (q + √(q² + 4 q σ²)) / 2 ) − 1     (nominal average return)
m = (1 + a) / (1 + i) − 1     (real average return)
s = σ / (1 + i)     (real volatility)`}
        </Formula>
        <p>The reverse conversion, from an average return to a compound one, is:</p>
        <Formula>{`g = (1 + a) / √(1 + (σ / (1 + a))²) − 1`}</Formula>
        <DataTable
          caption={`The conversion at the default assumptions and ${INFLATION}% inflation`}
          head={["Asset", "g", "σ", "a", "m", "s"]}
          rows={[
            row("Stocks", CMA.stockReturn, CMA.stockVol),
            row("Bonds", CMA.bondReturn, CMA.bondVol),
          ]}
        />
      </>
    ),
  };
}

export function marketAssumptions(): SectionDef {
  return {
    id: "market-assumptions",
    title: "Return and volatility of a stock/bond mix",
    body: (
      <>
        <p>
          Every mix is built from two assets. Stocks return {CMA.stockReturn}% a year with{" "}
          {CMA.stockVol}% volatility, bonds {CMA.bondReturn}% with {CMA.bondVol}%, and their
          correlation is {CMA.correlation}. Returns are nominal and compound. These are long-run
          planning assumptions, a judgment rather than a fit to one data set.
        </p>
        <p>
          For a mix rebalanced every year with a share w in stocks, blend the average returns, not
          the compound ones, then convert back:
        </p>
        <Formula>
          {`average of an asset with compound return g and volatility σ:
  q = (1 + g)²,  a = √( (q + √(q² + 4 q σ²)) / 2 ) − 1
A = w · a(stocks) + (1 − w) · a(bonds)
V = √( (w σₛ)² + ((1 − w) σ_b)² + 2 ρ w (1 − w) σₛ σ_b )
compound return of the mix = (1 + A) / √(1 + (V / (1 + A))²) − 1`}
        </Formula>
        <p>Preset mixes use these values, in percent, rounded to two decimals:</p>
        <DataTable
          caption="Nominal compound return and volatility by mix (stocks/bonds)"
          head={["Mix", "Return", "Volatility"]}
          rows={Object.entries(ALLOCATIONS).map(([label, { returnPct, volatility }]) => [
            label,
            `${returnPct.toFixed(2)}%`,
            `${volatility.toFixed(2)}%`,
          ])}
        />
      </>
    ),
  };
}

/**
 * `normals`: "pairs" uses both Box–Muller outputs in turn; "single" keeps the cosine one and draws
 * two new uniforms for every normal.
 */
export function randomNumbers(normals: "pairs" | "single"): SectionDef {
  const rand = mulberry32(1);
  const uniforms = [rand(), rand(), rand(), rand()];
  const draws = Array.from(fillNormals(1, 2));
  return {
    id: "random-numbers",
    title: "Random numbers",
    body: (
      <>
        <p>
          Any good random number generator gives the same answers within sampling noise. To match
          the site’s figures digit for digit, use the same generator (mulberry32), the seeds given
          on this page, and the same order of draws. It keeps one 32-bit state, set to the seed. All
          arithmetic is on unsigned 32-bit integers, keeping the low 32 bits of every sum and
          product; “≫” shifts right and fills with zeros.
        </p>
        <Formula>
          {`for each uniform number u:
  state = state + 0x6D2B79F5
  t = (state xor (state ≫ 15)) × (state or 1)
  t = t xor (t + (t xor (t ≫ 7)) × (t or 61))
  u = (t xor (t ≫ 14)) / 2³²`}
        </Formula>
        <p>
          Standard normal numbers come from the Box–Muller transform. Take two uniforms, u₁ (raised
          to 10⁻¹² if smaller) and u₂:
        </p>
        <Formula>
          {normals === "pairs"
            ? `first normal  = √(−2 ln u₁) · cos(2π u₂)
second normal = √(−2 ln u₁) · sin(2π u₂)`
            : `normal = √(−2 ln u₁) · cos(2π u₂)`}
        </Formula>
        <p>
          {normals === "pairs"
            ? "Both are used, in that order, before drawing two more uniforms."
            : "Each normal uses up two uniforms; the matching sine value is not used."}{" "}
          To check your generator: seed 1 gives the uniforms{" "}
          {uniforms.map((u) => u.toFixed(10)).join(", ")}, and its first normal is{" "}
          {draws[0].toFixed(10)}
          {normals === "pairs" ? ` followed by ${draws[1].toFixed(10)}` : ""}.
        </p>
      </>
    ),
  };
}

export function simulatedReturns({
  stockSeed,
  bondSeed,
  order,
}: {
  stockSeed: string;
  bondSeed: string;
  /** Plain-language order in which the normals fill years and markets. */
  order: string;
}): SectionDef {
  const phiStock = phiFromVr(SWR_DEFAULTS.stockVr);
  const phiBond = phiFromVr(SWR_DEFAULTS.bondVr);
  const shock = innovationCorrelation(SWR_DEFAULTS.correlation, phiStock, phiBond).value;
  return {
    id: "simulated-returns",
    title: "Return model 1: simulated",
    body: (
      <>
        <p>
          Stocks and bonds are drawn separately, year by year, in real terms. Each asset’s distance
          from its average return carries over in part into the next year (a first-order
          autoregression). How much carries over, φ, is set by the variance ratio over 10 years,
          VR(10): the variance of 10-year returns divided by 10 times the variance of one-year
          returns. At 1 years are independent, below 1 bad years tend to be partly made up later,
          and above 1 they tend to come in runs.
        </p>
        <ol>
          <li>
            Find φ for each asset by solving the equation below, by bisection between −0.95 and
            0.95. A ratio outside what that range can give uses the nearest end.
            <Formula>{`VR(10) = 1 + 2 · Σ (k = 1…9) (1 − k/10) φᵏ`}</Formula>
          </li>
          <li>
            Find the correlation the yearly shocks need, so that same-year returns have the
            correlation ρ you entered. Limit it to ±0.99.
            <Formula>{`ρₑ = ρ (1 − φₛ φ_b) / √( (1 − φₛ²)(1 − φ_b²) )`}</Formula>
          </li>
          <li>
            Draw two independent streams of standard normals, x for stocks (seed {stockSeed}) and y
            for bonds (seed {bondSeed}). {order}
          </li>
          <li>
            In the first year of each market, draw the deviations d from their long-run spread. m
            and s are the real average return and real volatility from the section on converting a
            return.
            <Formula>
              {`dₛ = sₛ · x
d_b = s_b · ( ρ x + √(1 − ρ²) y )`}
            </Formula>
          </li>
          <li>
            In every later year, carry part of last year’s deviation over and add a new shock:
            <Formula>
              {`dₛ ← φₛ dₛ + √(1 − φₛ²) · sₛ · x
d_b ← φ_b d_b + √(1 − φ_b²) · s_b · ( ρₑ x + √(1 − ρₑ²) y )`}
            </Formula>
          </li>
          <li>The year’s real return is m + d for each asset. There is no floor at −100% here.</li>
        </ol>
        <p>
          At the defaults (stock VR(10) {SWR_DEFAULTS.stockVr}, bond VR(10) {SWR_DEFAULTS.bondVr},
          correlation {SWR_DEFAULTS.correlation}) this gives φₛ = {phiStock.toFixed(6)}, φ_b ={" "}
          {phiBond.toFixed(6)} and ρₑ = {shock.toFixed(6)}.
        </p>
      </>
    ),
  };
}

export function historicalReturns({
  seed,
  floored,
}: {
  seed: string;
  /** Whether a rescaled return is limited to −100%. */
  floored: boolean;
}): SectionDef {
  return {
    id: "historical-returns",
    title: "Return model 2: historical sequences",
    body: (
      <>
        <p>
          This model replays runs of real years, so the order of good and bad years and the way
          stocks and bonds moved together come from history. Only the average and the volatility are
          replaced by the assumptions.
        </p>
        <h3>Data</h3>
        <p>
          The source is the Jordà–Schularick–Taylor Macrohistory Database, release 6, free at{" "}
          <a href="https://www.macrohistory.net/database/">macrohistory.net/database</a>. Use the
          columns for total equity return (eq_tr), total government bond return (bond_tr) and
          consumer prices (cpi). Returns come from Jordà, Knoll, Kuvshinov, Schularick and Taylor,
          “The Rate of Return on Everything, 1870–2015” (Quarterly Journal of Economics, 2019).
        </p>
        <ol>
          <li>
            For each country and year, compute inflation as the change in cpi from the calendar year
            before, then the real returns (1 + eq_tr) / (1 + inflation) − 1 and (1 + bond_tr) / (1 +
            inflation) − 1. Compute inflation before dropping any year.
          </li>
          <li>Keep only the years that have both returns.</li>
          <li>
            Split each country into runs of consecutive years. Number all years in the order of the
            table below. There are {JST_OBSERVATIONS.toLocaleString("en-CA")} of them, from 16
            countries.
          </li>
        </ol>
        <DataTable
          caption="Runs of consecutive years, in order"
          head={["Country", "Years", "Number of years"]}
          rows={HISTORY_RUNS.map(([country, first, last]) => [
            country,
            `${first}–${last}`,
            last - first + 1,
          ])}
        />
        <p>
          Your pooled real returns should have an average of 6.9366% and a standard deviation of
          22.2784% for stocks, 2.1844% and 11.8481% for bonds, and a correlation of 0.2941 (standard
          deviations divide by the number of years, not that number minus one).
        </p>
        <h3>Rescaling</h3>
        <p>
          Move each asset to the real average return m and real volatility s from the section on
          converting a return, using the pooled average and standard deviation above:
        </p>
        <Formula>{`r′ = m + (s / standard deviation) · (r − average)`}</Formula>
        {floored && (
          <p>Limit r′ to no less than −100%, since a long-only asset cannot lose more than that.</p>
        )}
        <h3>Sampling</h3>
        <p>
          Each simulated market strings together blocks of consecutive years, 10 years long on
          average (the stationary bootstrap of Politis and Romano). Stocks and bonds always come
          from the same country and year.
        </p>
        <ol>
          <li>
            Start one stream of uniforms (seed {seed}). For the first year, draw one uniform u per
            market, market by market; the market starts at year number ⌊u × {JST_OBSERVATIONS}⌋,
            counting from 0.
          </li>
          <li>
            For each later year, go through the markets in order and draw two uniforms for each,
            whether or not both are needed: a new starting point ⌊u × {JST_OBSERVATIONS}⌋, then a
            restart test.
          </li>
          <li>
            If the second uniform is below 0.1, jump to the new starting point. Otherwise move to
            the next year in the same run. After the last year of a run, go back to its first year,
            so a block never crosses into another country or over a gap.
          </li>
        </ol>
      </>
    ),
  };
}
