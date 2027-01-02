import { computeSwrTable } from "@/utils/swr/engine";
import { DEFAULTS, SWR_HORIZONS, SWR_MODEL_ERROR, SWR_PATHS } from "@/utils/swr/presets";
import type { SwrInputKey, SwrReturnModel } from "@/utils/swr/types";
import { FIELD_CONSTRAINTS } from "@/utils/swr/validation";
import { DataTable, Formula, InputTable, pct, type InputDoc, type SectionDef } from "../parts";
import { historicalReturns, randomNumbers, returnConversion, simulatedReturns } from "../shared";

const INPUTS: Record<SwrInputKey, InputDoc> = {
  stockReturn: ["Stock return", "%", "Nominal compound return of stocks, per year."],
  stockVol: ["Stock volatility", "%", "Standard deviation of one-year stock returns."],
  bondReturn: ["Bond return", "%", "Nominal compound return of bonds, per year."],
  bondVol: ["Bond volatility", "%", "Standard deviation of one-year bond returns."],
  correlation: ["Stock-bond correlation", "", "Same-year correlation. Simulated model only."],
  inflationRate: ["Inflation", "%", "Constant; turns nominal returns into real ones."],
  successRate: ["Success rate", "%", "Share of markets in which the money must last."],
  stockVr: ["Stock VR(10)", "", "Memory of stock returns. Simulated model only."],
  bondVr: ["Bond VR(10)", "", "Memory of bond returns. Simulated model only."],
};

const PATHS = SWR_PATHS.toLocaleString("en-CA");

function ReferenceTable({ model, name }: { model: SwrReturnModel; name: string }) {
  const { allocations, horizons, rates } = computeSwrTable(DEFAULTS, { returnModel: model });
  return (
    <DataTable
      caption={`${name}: safe withdrawal rate (%) at the default inputs, by mix and years`}
      head={["Mix", ...horizons.map(String)]}
      rows={allocations.map(({ label }, a) => [
        label,
        ...rates[a].map((rate) => (rate * 100).toFixed(2)),
      ])}
    />
  );
}

export function swrSections(): SectionDef[] {
  return [
    {
      id: "question",
      title: "What it calculates",
      body: (
        <>
          <p>
            Each cell of the table answers one question: what is the highest share of the starting
            portfolio you can withdraw in year 1, and then repeat every year with a raise for
            inflation, so that the money lasts the whole period in the chosen share of simulated
            markets? This is the rule behind the “4% rule” and the Trinity study.
          </p>
          <p>
            Rows are stock/bond mixes from 100/0 to 0/100 in steps of 10 points, rebalanced every
            year. Columns are {SWR_HORIZONS.join(", ")} years. Everything is in today’s dollars, so
            a withdrawal that keeps up with inflation is a constant amount.
          </p>
        </>
      ),
    },
    {
      id: "inputs",
      title: "Inputs",
      body: <InputTable docs={INPUTS} defaults={DEFAULTS} limits={FIELD_CONSTRAINTS} />,
    },
    {
      id: "steps",
      title: "Steps in order",
      body: (
        <ol>
          <li>Convert both assets’ returns and volatilities to real yearly averages.</li>
          <li>
            Generate {PATHS} markets of {Math.max(...SWR_HORIZONS)} years each, a real stock return
            and a real bond return per year, with one of the two return models. Use the same markets
            for every mix and period; a shorter period is the first years of the same markets.
          </li>
          <li>For each mix, compute the highest withdrawal each market could have paid.</li>
          <li>For each period, take the percentile of those that matches the success rate.</li>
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
      id: "withdrawal",
      title: "From markets to a safe rate",
      body: (
        <>
          <p>
            With a share w in stocks, the portfolio’s real return in a year is r = w × stock return
            + (1 − w) × bond return. Withdrawals W are spread over the year, which the model treats
            as one payment in the middle, so each gives up half a year’s return:
          </p>
          <Formula>{`balance at year end = B (1 + r) − W (1 + r/2)`}</Formula>
          <p>
            Start with a balance of 1. Because W is the same every year, the highest W that a market
            can pay for H years has an exact answer and needs no search. With Gₜ the growth of 1
            dollar over the first t years:
          </p>
          <Formula>
            {`Gₜ = (1 + r₁)(1 + r₂) … (1 + rₜ)
S(H) = Σ (t = 1…H) (1 + rₜ/2) / Gₜ
highest rate for that market = 1 / S(H)`}
          </Formula>
          <p>
            If a year’s return is −100% or worse, the highest rate is 0 for that period and every
            longer one. Sort the {PATHS} highest rates from low to high and take the one at position
            ⌊(1 − success rate) × {PATHS}⌋, counting from 0. At a success rate of{" "}
            {DEFAULTS.successRate}% that is position{" "}
            {Math.floor((1 - DEFAULTS.successRate / 100) * SWR_PATHS).toLocaleString("en-CA")}. That
            is the cell.
          </p>
          <p>
            The tool shades every cell within {pct(SWR_MODEL_ERROR, 1)} (in percentage points) of
            the highest in its column, after rounding to one decimal, because differences that small
            are within the model’s own error.
          </p>
        </>
      ),
    },
    {
      id: "check",
      title: "Check your results",
      body: (
        <>
          <p>
            With the seeds above you should match these tables exactly. With your own random
            numbers, expect most cells within about 0.05 points, and a little more at 10 and 15
            years.
          </p>
          <ReferenceTable model="simulated" name="Simulated" />
          <ReferenceTable model="historical" name="Historical sequences" />
        </>
      ),
    },
    {
      id: "limits",
      title: "What it leaves out",
      body: (
        <ul>
          <li>Taxes, fees, and income from CPP, OAS or a pension.</li>
          <li>
            Any change in spending when markets fall. A failed market counts the same whether the
            money runs out a year early or ten.
          </li>
          <li>Changing inflation. It is one constant rate.</li>
          <li>
            Uncertainty about the assumptions themselves. Real returns could be lower for the whole
            period, which matters more than the choice of model.
          </li>
          <li>
            Long periods in history: 150 years hold few independent 60-year runs, so read the last
            columns of the historical table with care.
          </li>
        </ul>
      ),
    },
  ];
}
