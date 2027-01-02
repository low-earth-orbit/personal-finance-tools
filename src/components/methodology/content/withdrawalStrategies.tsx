import { computeWithdrawalComparison } from "@/utils/withdrawal-strategies/engine";
import {
  DEFAULTS,
  DEFAULT_OPTIONS,
  SAFE_RATE_MAX,
  SAFE_RATE_MIN,
  STRATEGY_LABELS,
  WITHDRAWAL_PATHS,
} from "@/utils/withdrawal-strategies/presets";
import type { WithdrawalInputKey } from "@/utils/withdrawal-strategies/types";
import { FIELD_CONSTRAINTS } from "@/utils/withdrawal-strategies/validation";
import type { SwrReturnModel } from "@/utils/swr/types";
import {
  DataTable,
  Formula,
  InputTable,
  dollars,
  pct,
  type InputDoc,
  type SectionDef,
} from "../parts";
import { historicalReturns, randomNumbers, returnConversion, simulatedReturns } from "../shared";

const INPUTS: Record<WithdrawalInputKey, InputDoc> = {
  equityPct: ["Stocks", "%", "Stock share of the mix, rebalanced every year. The rest is bonds."],
  years: ["Retirement length", "years", "Number of yearly withdrawals."],
  portfolio: ["Starting portfolio", "$", "Only scales the dollar figures."],
  successRate: ["Success rate", "%", "Share of markets in which the money must last."],
  startRate: ["Starting rate", "%", "Used only when every method starts at the same rate."],
  maxCutPct: ["Acceptable cut", "%", "Deepest fall below year 1 that the cut-limited rate allows."],
  floorPct: ["Floor", "%", "Floor and ceiling: largest fall below the first-year amount."],
  ceilingPct: ["Ceiling", "%", "Floor and ceiling: largest rise above the first-year amount."],
  dynamicRaisePct: ["Largest raise in a year", "%", "Dynamic spending."],
  dynamicCutPct: ["Largest cut in a year", "%", "Dynamic spending."],
  guardBandPct: ["Guardrail width", "%", "Guardrails: allowed drift from the starting rate."],
  guardStepPct: ["Cut or raise", "%", "Guardrails: size of each change."],
  guardNoCutYears: ["No cuts in the last", "years", "Guardrails: cuts stop this close to the end."],
  guardCutLimitPct: ["Largest total cut", "%", "Guardrails: 100% means no limit."],
  stockReturn: ["Stock return", "%", "Nominal compound return."],
  stockVol: ["Stock volatility", "%", "Standard deviation of one-year returns."],
  bondReturn: ["Bond return", "%", "Nominal compound return."],
  bondVol: ["Bond volatility", "%", "Standard deviation of one-year returns."],
  inflationRate: ["Inflation", "%", "Constant."],
  correlation: ["Stock-bond correlation", "", "Simulated model only."],
  stockVr: ["Stock VR(10)", "", "Simulated model only."],
  bondVr: ["Bond VR(10)", "", "Simulated model only."],
};

const PATHS = WITHDRAWAL_PATHS.toLocaleString("en-CA");

function Reference({ model, name }: { model: SwrReturnModel; name: string }) {
  const { strategies, medianReturn } = computeWithdrawalComparison(DEFAULTS, {
    ...DEFAULT_OPTIONS,
    returnModel: model,
  });
  const scale = DEFAULTS.portfolio;
  const money = (share: number | undefined) => (share == null ? "–" : dollars(share * scale));
  return (
    <>
      <DataTable
        caption={`${name}: each method at its own safe rate, default inputs`}
        head={[
          "Method",
          "Safe rate",
          "Cut-limited safe rate",
          "Money lasts in",
          "Average income, median market",
          "Average income, poor market",
          "Lowest year, poor market",
          "Money left, median market",
        ]}
        rows={strategies.map(({ key, safeRate, incomeSafeRate, metrics }) => [
          STRATEGY_LABELS[key],
          safeRate == null ? "none" : pct(safeRate),
          incomeSafeRate == null ? "none" : pct(incomeSafeRate),
          metrics ? pct(metrics.success, 1) : "–",
          money(metrics?.avgIncomeMedian),
          money(metrics?.avgIncomePoor),
          money(metrics?.lowestIncomePoor),
          money(metrics?.leftMedian),
        ])}
      />
      <p>
        The median market’s compound real return, which sets the variable percentage rate, is{" "}
        {pct(medianReturn, 4)}.
      </p>
    </>
  );
}

export function withdrawalStrategiesSections(): SectionDef[] {
  return [
    {
      id: "question",
      title: "What it calculates",
      body: (
        <p>
          Five ways of setting each year’s retirement withdrawal are run over the same {PATHS}{" "}
          simulated markets. For each one the tool finds a safe starting rate, then reports the
          income it pays, how deep and how often income is cut, and the money left. All amounts are
          in today’s dollars, worked out per $1 of starting portfolio and scaled at the end.
        </p>
      ),
    },
    {
      id: "inputs",
      title: "Inputs",
      body: (
        <>
          <InputTable docs={INPUTS} defaults={DEFAULTS} limits={FIELD_CONSTRAINTS} />
          <p>
            Three choices go with them. The return model is simulated (the default) or historical
            sequences. Guardrails skips the inflation raise after a losing year (on by default).
            Each method starts at its own safe rate (the default), at its own cut-limited safe rate,
            or at one rate you enter.
          </p>
        </>
      ),
    },
    {
      id: "steps",
      title: "Steps in order",
      body: (
        <ol>
          <li>Convert both assets’ returns and volatilities to real yearly averages.</li>
          <li>
            Generate {PATHS} markets with one of the two return models. In the simulated model
            always draw 60 years per market and keep the first ones you need; in the historical
            model draw only the years you need.
          </li>
          <li>
            Combine them into one return per year: r = w × stock return + (1 − w) × bond return,
            with w the stock share.
          </li>
          <li>Find each method’s safe rate and cut-limited safe rate.</li>
          <li>Run each method once more at its starting rate and summarize the results.</li>
        </ol>
      ),
    },
    returnConversion(),
    simulatedReturns({
      stockSeed: "20241001",
      bondSeed: "20241002",
      order:
        "Fill them market by market: all 60 years of the first market, then all 60 of the second, and so on.",
    }),
    historicalReturns({ seed: "20241003", floored: true }),
    randomNumbers("pairs"),
    {
      id: "year",
      title: "One year of retirement",
      body: (
        <>
          <p>
            The portfolio starts at B = 1. In year 1 every method plans to withdraw the starting
            rate R. In later years the method sets the planned amount P from the balance at the
            start of the year. Withdrawals fall in the middle of the year, so the most a year can
            pay is:
          </p>
          <Formula>{`affordable = B (1 + r) / (1 + r/2)     (0 if r is −100% or worse)`}</Formula>
          <ul>
            <li>
              If P is less than the affordable amount, pay P, and the balance becomes B (1 + r) − P
              (1 + r/2).
            </li>
            <li>
              Otherwise pay what is affordable. The balance is 0, the market has failed, and income
              is 0 from then on.
            </li>
            <li>
              Variable percentage differs in the last year only: it pays everything affordable, and
              that counts as success as long as it is above 0.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: "methods",
      title: "The five methods",
      body: (
        <>
          <p>
            R is the starting rate, B the balance at the start of the year, and “last” the amount
            planned the year before. All are in real terms, so a full raise for inflation means no
            change.
          </p>
          <h3>Constant dollar</h3>
          <Formula>{`P = R every year`}</Formula>
          <h3>Floor and ceiling</h3>
          <Formula>{`P = R · B, but at least (1 − floor) · R and at most (1 + ceiling) · R`}</Formula>
          <h3>Dynamic spending (Vanguard)</h3>
          <Formula>
            {`P = R · B, but at least (1 − largest cut) · last and at most (1 + largest raise) · last`}
          </Formula>
          <h3>Guardrails (Guyton–Klinger)</h3>
          <ol>
            <li>Start from P = last.</li>
            <li>
              If the inflation rule is on, last year lost money in nominal terms, (1 + last year’s
              r)(1 + inflation) &lt; 1, and P &gt; R · B, divide P by (1 + inflation). That is a
              skipped raise.
            </li>
            <li>
              If P &gt; (1 + width) · R · B, multiply P by (1 − step), unless this is one of the
              last years in which cuts are off (by default the last {DEFAULTS.guardNoCutYears}).
            </li>
            <li>Otherwise, if P &lt; (1 − width) · R · B, multiply P by (1 + step).</li>
            <li>
              If a largest total cut below 100% is set, raise P to at least (1 − that cut) · R.
            </li>
          </ol>
          <h3>Variable percentage</h3>
          <p>
            Each year pays the level amount that would use up the portfolio over the n years left
            (this one included) at a planned real return g:
          </p>
          <Formula>
            {`share(g, n) = g / ( (1 + g/2) (1 − (1 + g)⁻ⁿ) )     (1/n when g = 0)
P = share(g, n) · B`}
          </Formula>
          <p>
            At its own rate, g is the compound real return of the median market: for each market
            take (product of (1 + r))^(1/years) − 1, then the median. Its starting rate is share(g,
            years). At any other starting rate R, find by bisection between −90% and 300% the g for
            which share(g, years) = R, and use that g in later years.
          </p>
        </>
      ),
    },
    {
      id: "safe-rates",
      title: "Safe rate and cut-limited safe rate",
      body: (
        <>
          <p>
            The safe rate is the highest starting rate at which the money lasts in at least the
            chosen share of markets. Search from {pct(SAFE_RATE_MIN, 1)} to {pct(SAFE_RATE_MAX, 0)}{" "}
            with 26 bisection steps, keep the lower end, and run all markets at each step. If even
            the lowest rate misses the target there is no safe rate. Variable percentage is not
            searched: its rate is the one the method itself gives.
          </p>
          <p>
            The cut-limited safe rate adds a condition. A market also fails if the amount paid in
            any year falls below (1 − acceptable cut) × R. When a method can never cut that far, its
            cut-limited rate equals its safe rate. Otherwise search again in the same way.
          </p>
        </>
      ),
    },
    {
      id: "summary",
      title: "Summary figures",
      body: (
        <>
          <p>
            Percentiles interpolate between neighbours: position q × (number of markets − 1) in the
            sorted list. The poor market is the 10th percentile and the strong market the 90th, each
            taken separately for every figure.
          </p>
          <ul>
            <li>
              Average income: total paid divided by all planned years, zeros after failure included.
            </li>
            <li>
              Lowest year, cuts, raises and year-to-year changes: years paid in full only, so a
              failure is not also counted as a cut.
            </li>
            <li>
              Share of years with a cut or raise: changes from one fully paid year to the next,
              pooled over all markets.
            </li>
            <li>Money left: the balance after the last year, 0 in failed markets.</li>
            <li>
              Income chart: 10th, 50th and 90th percentile of the amount paid in each year, zeros
              included.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: "check",
      title: "Check your results",
      body: (
        <>
          <p>
            With the seeds above you should match these figures. With your own random numbers,
            expect safe rates within about 0.05 points.
          </p>
          <Reference model="simulated" name="Simulated" />
          <Reference model="historical" name="Historical sequences" />
        </>
      ),
    },
    {
      id: "limits",
      title: "What it leaves out",
      body: (
        <ul>
          <li>Taxes, fees, pensions, and changes in what you need to spend.</li>
          <li>Uncertain lifespan. Every method is told the exact retirement length.</li>
          <li>Changing inflation and a stock/bond mix that changes with age.</li>
          <li>
            A high safe rate is not proof of a better method. Flexible methods last longer by paying
            less after bad markets, which is why the income figures matter as much as the rate.
          </li>
        </ul>
      ),
    },
  ];
}
