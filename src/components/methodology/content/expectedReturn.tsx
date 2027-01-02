import {
  EARNINGS_LAG_UPLIFT,
  ESTIMATE_ERROR,
  computeExpectedReturn,
} from "@/utils/expected-return/engine";
import {
  DEFAULTS,
  DEFAULTS_AS_OF,
  REGION_IDS,
  REGION_LABELS,
  WEIGHT_PRESETS,
} from "@/utils/expected-return/presets";
import type { GlobalKey, RegionKey, ViewReturns } from "@/utils/expected-return/types";
import { GLOBAL_CONSTRAINTS, REGION_CONSTRAINTS } from "@/utils/expected-return/validation";
import {
  DataTable,
  Formula,
  InputTable,
  pct,
  withUnit,
  type InputDoc,
  type SectionDef,
} from "../parts";

const REGION_INPUTS: Record<RegionKey, InputDoc> = {
  weight: ["Portfolio weight", "%", "Must add to 100% over the regions."],
  dividendYield: ["Dividend yield", "%", "Before fund fees and withholding tax."],
  buybackYield: ["Net buyback yield", "%", "Buybacks minus new shares; negative means dilution."],
  earningsGrowth: [
    "Real earnings growth",
    "%",
    "Total earnings, not per share. Adding net buybacks gives growth per share.",
  ],
  cape: ["Current CAPE", "", "Price over 10-year average real earnings."],
  targetCape: ["Target CAPE", "", "Level the CAPE drifts toward."],
};

const GLOBAL_INPUTS: Record<GlobalKey, InputDoc> = {
  horizon: ["Horizon", "years", "Period the return is averaged over."],
  halfLife: ["CAPE half-life", "years", "Time for half of the gap to the target to close."],
  historyReturn: ["Long-run real return", "%", "Global stocks since 1900, compound."],
  realYield: ["Real bond yield", "%", "US 10-year inflation-linked government bond."],
  equityPremium: ["Equity risk premium", "%", "Compound premium over that yield."],
  weightMarket: ["Yield + growth weight", "%", "View weights must add to 100%."],
  weightValuation: ["CAPE reversion weight", "%", ""],
  weightEarningsYield: ["Earnings-yield weight", "%", ""],
  weightRiskPremium: ["Bond + premium weight", "%", ""],
  weightHistory: ["History weight", "%", ""],
  mer: ["Fund MER", "%", "Yearly fund cost."],
  withholding: ["Foreign withholding tax drag", "%", "Yearly cost of tax on foreign dividends."],
  inflation: ["Inflation", "%", "Only for the nominal figures."],
  volatility: ["Volatility", "%", "For the average return and the likely range."],
};

const VIEW_LABELS: Record<keyof ViewReturns, string> = {
  market: "Yield + growth",
  valuation: "CAPE reversion",
  earningsYield: "Earnings yield",
  riskPremium: "Bond + premium",
  history: "History",
  blended: "Blend of the five",
};

function Reference() {
  const result = computeExpectedReturn(DEFAULTS);
  return (
    <>
      <DataTable
        caption="Real compound return of each view before costs, default inputs"
        head={["View", ...result.regions.map((region) => region.label), "Portfolio"]}
        rows={[
          ...(Object.keys(VIEW_LABELS) as (keyof ViewReturns)[]).map((key) => [
            VIEW_LABELS[key],
            ...result.regions.map((region) => pct(region[key], 3)),
            pct(result.portfolio[key], 3),
          ]),
          ["CAPE drag", ...result.regions.map((region) => pct(region.valuationDrag, 3)), "–"],
          ["Yield lift", ...result.regions.map((region) => pct(region.yieldLift, 3)), "–"],
          ["CAPE at the end", ...result.regions.map((region) => region.endCape.toFixed(2)), "–"],
        ]}
      />
      <DataTable
        caption="Results, default inputs (before costs unless stated)"
        head={["Figure", "Value"]}
        rows={[
          ["Real compound return R", pct(result.realGeometric, 3)],
          [
            "Lowest and highest view, nominal",
            `${pct(result.range.low, 3)} to ${pct(result.range.high, 3)}`,
          ],
          [
            `Likely range over ${DEFAULTS.horizon} years, real`,
            `${pct(result.outcomes.low, 3)} to ${pct(result.outcomes.high, 3)}`,
          ],
          ["Nominal compound return N (headline)", pct(result.nominalGeometric, 3)],
          ["Nominal average return", pct(result.nominalArithmetic, 3)],
          ["Real compound return after costs", pct(result.realAfterCosts, 3)],
          ["Nominal compound return after costs", pct(result.nominalAfterCosts, 3)],
        ]}
      />
    </>
  );
}

export function expectedReturnSections(): SectionDef[] {
  return [
    {
      id: "question",
      title: "What it calculates",
      body: (
        <p>
          The tool estimates the long-run return of a global stock portfolio. No single method
          forecasts well, so it works out five simple views for each region and blends them. Returns
          are real (after inflation), compound and in local currency. Exchange rates are assumed to
          add nothing in the long run, so regions can be averaged directly. There is no simulation:
          every step is a formula.
        </p>
      ),
    },
    {
      id: "inputs",
      title: "Inputs",
      body: (
        <>
          <p>
            Market data in the defaults is from {DEFAULTS_AS_OF}. Update it before relying on it.
          </p>
          <DataTable
            caption="Inputs for each region: defaults and accepted ranges"
            head={["Input", ...REGION_IDS.map((id) => REGION_LABELS[id]), "Range", "Meaning"]}
            rows={(Object.keys(REGION_INPUTS) as RegionKey[]).map((key) => {
              const [label, unit, meaning] = REGION_INPUTS[key];
              const { min, max } = REGION_CONSTRAINTS[key];
              return [
                label,
                ...REGION_IDS.map((id) => withUnit(DEFAULTS.regions[id][key], unit)),
                `${withUnit(min, unit)} to ${withUnit(max, unit)}`,
                meaning,
              ];
            })}
          />
          <InputTable
            docs={GLOBAL_INPUTS}
            defaults={DEFAULTS}
            limits={GLOBAL_CONSTRAINTS}
            caption="Inputs for the whole portfolio"
          />
          <DataTable
            caption="View weight presets"
            head={[
              "Preset",
              "Yield + growth",
              "CAPE reversion",
              "Earnings yield",
              "Bond + premium",
              "History",
            ]}
            rows={WEIGHT_PRESETS.map(({ label, weights }) => [
              label,
              `${weights.weightMarket}%`,
              `${weights.weightValuation}%`,
              `${weights.weightEarningsYield}%`,
              `${weights.weightRiskPremium}%`,
              `${weights.weightHistory}%`,
            ])}
          />
        </>
      ),
    },
    {
      id: "views",
      title: "The five views",
      body: (
        <>
          <p>Compute each view for every region. Percentages are used as fractions.</p>
          <h3>Yield + growth</h3>
          <p>What you are paid plus how fast earnings grow, with valuations left where they are.</p>
          <Formula>{`yield + growth = dividend yield + net buyback yield + real earnings growth`}</Formula>
          <h3>CAPE reversion</h3>
          <p>
            Yield + growth, adjusted for a CAPE that drifts toward its target. The gap between the
            logs of the two halves every half-life, so most of the move comes early, but its total
            is averaged over the horizon H. A falling CAPE also makes the same payouts worth a
            higher yield on a lower price, which gives part of the loss back.
          </p>
          <Formula>
            {`closed(t) = 1 − 0.5^(t / half-life)
CAPE(t) = CAPE^(1 − closed(t)) × target^closed(t)
drag = (CAPE(H) / CAPE)^(1/H) − 1
lift = (dividend yield + net buyback yield) × average over the horizon of (CAPE / CAPE(t) − 1)
CAPE reversion = yield + growth + drag + lift`}
          </Formula>
          <p>
            Take the average in the lift over 120 equal slices of the horizon, at the middle of each
            one: t = (k + 0.5) / 120 × H for k = 0 to 119.
          </p>
          <h3>Earnings yield</h3>
          <p>
            If valuations hold and companies earn a fair return on what they retain, the real return
            equals the earnings yield. CAPE’s 10-year average of earnings lags today’s by about 5
            years; at 1.5% growth that is a factor of {EARNINGS_LAG_UPLIFT}.
          </p>
          <Formula>{`earnings yield = ${EARNINGS_LAG_UPLIFT} / CAPE`}</Formula>
          <h3>Bond + premium</h3>
          <Formula>{`bond + premium = real bond yield + equity risk premium     (same for every region)`}</Formula>
          <h3>History</h3>
          <Formula>{`history = long-run real return     (same for every region)`}</Formula>
        </>
      ),
    },
    {
      id: "blend",
      title: "Blending and costs",
      body: (
        <>
          <ol>
            <li>In each region, average the five views with the view weights.</li>
            <li>
              Average the regions with the portfolio weights, for the blend and for each view.
            </li>
            <li>
              The portfolio blend is the real return R, before costs; the headline N below is R with
              inflation added. For the figure after costs, subtract the fund MER and the withholding
              tax drag.
            </li>
            <li>
              The range of views is the lowest and highest portfolio view, before costs, converted
              to nominal like N below.
            </li>
          </ol>
          <p>
            Published forecasts are usually before fees, so compare them with N. Plan on the figure
            after costs, because that is what a fund holder keeps.
          </p>
          <p>The other figures follow from R, inflation i, volatility σ and the horizon H:</p>
          <Formula>
            {`nominal compound N = (1 + R)(1 + i) − 1
nominal after costs = (1 + R − costs)(1 + i) − 1
average return of a compound return g:  q = (1 + g)²,
   avg(g) = √( (q + √(q² + 4 q σ²)) / 2 ) − 1
nominal average = avg(N)
v = √( ln(1 + (σ / (1 + avg(R)))²) )
likely range = (1 + R) × e^(±1.2816 √(v² / H + ${ESTIMATE_ERROR}²)) − 1`}
          </Formula>
          <p>
            The likely range covers 8 in 10 outcomes. It combines market luck, taking years as
            independent, with the chance that the headline itself is wrong: a standard error of{" "}
            {pct(ESTIMATE_ERROR, 1)} a year, about what a century of returns leaves. Luck averages
            out over a longer horizon; the error in the headline does not.
          </p>
        </>
      ),
    },
    {
      id: "check",
      title: "Check your results",
      body: (
        <>
          <p>Nothing here is random, so your figures should match.</p>
          <Reference />
        </>
      ),
    },
    {
      id: "limits",
      title: "What it leaves out",
      body: (
        <ul>
          <li>
            Error specific to each view. The likely range uses one standard error for the headline,
            whatever the inputs and weights.
          </li>
          <li>Differences between regions in risk, and changes in exchange rates.</li>
          <li>
            Quality of the inputs. The US CAPE and the other regions’ come from different providers,
            whose methods differ.
          </li>
          <li>Your own taxes, apart from the withholding tax drag you enter.</li>
        </ul>
      ),
    },
  ];
}
