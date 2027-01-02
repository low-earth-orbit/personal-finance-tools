import { CMA } from "@/utils/allocations";
import { recommendGlidePath } from "@/utils/glide-path/engine";
import { DEFAULTS, MIN_GUARANTEED_INCOME } from "@/utils/glide-path/presets";
import {
  SHORTFALL_HIGHLIGHT_THRESHOLD,
  SIMPLICITY_CE_THRESHOLD,
  SIMPLICITY_SHORTFALL_THRESHOLD,
  outcomesByKind,
  pickRecommendation,
} from "@/utils/glide-path/recommendation";
import type {
  AllocationKind,
  GlidePathInputKey,
  GlidePathReturnMode,
} from "@/utils/glide-path/types";
import { FIELD_CONSTRAINTS } from "@/utils/glide-path/validation";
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

/** Engine settings the site fixes; the page states them in the text instead of the input table. */
type FixedKey = "bequestWeight" | "retirementMaxEquityPct" | "inflation";

const INPUTS: Record<Exclude<GlidePathInputKey, FixedKey>, InputDoc> = {
  startAge: ["Start age", "age", "Whole years."],
  retirementAge: ["Retirement age", "age", "First year of withdrawals."],
  planningAge: ["Plan until age", "age", "End of the plan."],
  startSavings: ["Start savings", "$", "Balance today."],
  annualContribution: ["Annual contribution", "$", "Added each working year, in today’s dollars."],
  guaranteedIncome: ["Guaranteed income", "$", "CPP, OAS and pensions, per year."],
  guaranteedStartAge: [
    "Guaranteed income start age",
    "age",
    "At or before retirement means from retirement.",
  ],
  withdrawalRate: ["Withdrawal rate", "%", "First-year withdrawal, of the balance at retirement."],
  floorPct: ["Maximum spending cut", "%", "Largest fall below the first-year withdrawal."],
  ceilingPct: ["Maximum spending raise", "%", "Largest rise above the first-year withdrawal."],
  gamma: ["Risk aversion (γ)", "", "Higher means a stronger dislike of low income."],
  beta: ["Time preference (β)", "", "Weight of each year relative to the one before."],
  maxEquityPct: ["Max equity", "%", "Above 100% allows borrowing to buy stocks."],
  borrowCost: ["Borrow cost", "%", "Real yearly rate. Used only when max equity is above 100%."],
  stockVr: ["Stock VR(10)", "", "Memory of stock returns. Simulated model only."],
  bondVr: ["Bond VR(10)", "", "Memory of bond returns. Simulated model only."],
  numPaths: ["Monte Carlo paths", "", "Size of the sample the glide path is fitted on."],
  interval: ["Glide step", "years", "How long each weight is held: 1 to 5 whole years."],
};

const KIND_LABELS: Record<AllocationKind, string> = {
  constant: "Constant",
  twoNumber: "Two-number",
  glide: "Glide path",
};

function Reference({ mode, name }: { mode: GlidePathReturnMode; name: string }) {
  const result = recommendGlidePath(DEFAULTS, CMA, 0, mode);
  const outcomes = outcomesByKind(result);
  const { pick } = pickRecommendation(DEFAULTS, result);
  const weights: Record<AllocationKind, string> = {
    constant: `${result.flatEquityPct}%`,
    twoNumber: `${result.twoNumber.workingPct}% working, ${result.twoNumber.retirementPct}% retired`,
    glide: "See below",
  };
  return (
    <>
      <h3>{name}</h3>
      <DataTable
        caption={`${name}: the three allocations at the default inputs`}
        head={[
          "Allocation",
          "Stocks",
          "CE income",
          "Shortfall",
          "Median income",
          "Bad-case income",
        ]}
        rows={(Object.keys(KIND_LABELS) as AllocationKind[]).map((kind) => [
          KIND_LABELS[kind],
          weights[kind],
          dollars(outcomes[kind].ceIncome),
          pct(outcomes[kind].depletion, 1),
          dollars(outcomes[kind].medianIncome),
          dollars(outcomes[kind].badCaseIncome),
        ])}
      />
      <DataTable
        caption={`${name}: stock share of the glide path from each age`}
        head={["From age", ...result.schedule.map((block) => String(block.ageStart))]}
        rows={[["Stocks", ...result.schedule.map((block) => `${block.equityPct}%`)]]}
      />
      <p>Recommended: {pick ? KIND_LABELS[pick].toLowerCase() : "no preference"}.</p>
    </>
  );
}

export function glidePathSections(): SectionDef[] {
  return [
    {
      id: "question",
      title: "What it calculates",
      body: (
        <p>
          The tool asks how much of a portfolio to hold in stocks at each age, before and after
          retirement. It searches for the path that gives the best retirement income after adjusting
          for risk, then checks whether a simpler choice does about as well: one stock share for
          life (constant), or one while working and one in retirement (two-number). Amounts are in
          today’s dollars.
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
            Market assumptions are fixed: nominal compound returns of {CMA.stockReturn}% for stocks
            and {CMA.bondReturn}% for bonds, volatilities of {CMA.stockVol}% and {CMA.bondVol}%, a
            correlation of {CMA.correlation} and inflation of {DEFAULTS.inflation}%. Money left at
            the end has no value in the score, and max equity applies at every age.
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
          <li>Generate three separate samples of markets covering every year of the plan.</li>
          <li>Fit the glide path on the first sample.</li>
          <li>Pick the constant and the two-number allocation on the second sample.</li>
          <li>Score all three on the third sample, which none of them was fitted on.</li>
          <li>Recommend the simplest one that no more detailed one clearly beats.</li>
        </ol>
      ),
    },
    returnConversion(),
    {
      id: "samples",
      title: "The three samples",
      body: (
        <>
          <DataTable
            caption="Samples, sizes and seeds"
            head={["Sample", "Markets", "Seed"]}
            rows={[
              [
                "Fit the glide path",
                `${DEFAULTS.numPaths.toLocaleString("en-CA")} (an input)`,
                "0x9E3779B9",
              ],
              ["Pick the constant and two-number", "8,000", "0xC2B2AE35"],
              ["Score all three", "8,000", "0x85EBCA6B"],
            ]}
          />
          <p>
            In the simulated model the seed above is the stock seed, and the bond seed is the same
            number xor 0x1B873593. In the historical model it is the seed of the one stream. Asking
            the tool for a new random sample changes all three seeds: for the n-th new sample add n
            × 0x9E3779B9 to the first, n × 0x27D4EB2F to the second and n × 0x85EBCA6B to the third,
            keeping 32 bits.
          </p>
          <p>Returns are stored in single precision, which can only affect the last digits.</p>
        </>
      ),
    },
    simulatedReturns({
      stockSeed: "of the sample",
      bondSeed: "of the sample xor 0x1B873593",
      order:
        "Fill them year by year: the first year of every market, then the second year of every market, and so on.",
    }),
    historicalReturns({ seed: "of the sample", floored: false }),
    randomNumbers("pairs"),
    {
      id: "life",
      title: "One simulated life",
      body: (
        <>
          <p>
            With a stock weight w for the year, the portfolio’s real return is the first line below.
            A weight above 100% holds no bonds and borrows the rest.
          </p>
          <Formula>
            {`r = w · stock return + (1 − w) · bond return     (w ≤ 1)
r = w · stock return + (1 − w) · borrow cost     (w > 1)`}
          </Formula>
          <h3>Working years</h3>
          <Formula>{`B = max(0, B (1 + r)) + contribution · (1 + r/2)`}</Formula>
          <h3>Retirement years</h3>
          <Formula>
            {`first-year withdrawal F = withdrawal rate · balance at retirement
planned P = withdrawal rate · B, at least (1 − max cut) · F and at most (1 + max raise) · F
grown = max(0, B (1 + r))
if P (1 + r/2) ≤ grown:  pay P, and B = grown − P (1 + r/2)
otherwise:  pay grown / (1 + r/2), and B = 0     (a shortfall)`}
          </Formula>
          <p>
            B in the planned amount is the balance at the start of the year. With both limits at 0%,
            the default, P is F every year. Income is the amount paid plus guaranteed income once it
            has started. A life has a shortfall if any year cannot pay the planned amount, or if the
            balance at retirement is zero.
          </p>
        </>
      ),
    },
    {
      id: "score",
      title: "Scoring income",
      body: (
        <>
          <p>
            Each retirement year’s income c is turned into utility, which makes a lost dollar hurt
            more when income is low. t counts retirement years from 0.
          </p>
          <Formula>
            {`u(c) = c^(1 − γ) / (1 − γ)     (ln c when γ = 1)
score of a life = Σ βᵗ u(cₜ)
CE income = ( (1 − γ) · average score / Σ βᵗ )^(1 / (1 − γ))     (e^(average score / Σ βᵗ) when γ = 1)`}
          </Formula>
          <p>
            CE income, short for certainty-equivalent income, is the steady income that would score
            as well as the uncertain one. Two guards apply inside the score only. In years before
            guaranteed income starts, c counts for at least the smaller of your guaranteed income
            and {dollars(MIN_GUARANTEED_INCOME)}; without that, a few lives that run out early would
            decide the result. In every year c counts for at least $1.
          </p>
          <p>
            Median income and bad-case income are the 50th and 5th percentile, across lives, of
            average yearly retirement income, interpolating between neighbours.
          </p>
        </>
      ),
    },
    {
      id: "search",
      title: "Searching for the best weights",
      body: (
        <>
          <p>Weights run from 0% to max equity in steps of 5 points.</p>
          <h3>Constant</h3>
          <p>
            Score every weight, held for the whole plan, on the sample, and take the best. If
            several tie to within one part in 10¹², take the middle one.
          </p>
          <h3>Glide path</h3>
          <ol>
            <li>
              Cut the plan into blocks of the glide step, starting at the start age. Begin a new set
              of blocks at retirement, so no block covers both phases. The last block of each phase
              may be shorter.
            </li>
            <li>Start every block at the best constant weight on the fitting sample.</li>
            <li>
              Go through the blocks from first to last. For each, try every weight with the other
              blocks fixed and keep the best average score. Keep the current weight unless another
              is better by more than one part in 10¹²; between equals the lower weight wins.
            </li>
            <li>
              Repeat, alternating direction (last to first, then first to last), until a pass
              changes nothing or after 6 passes.
            </li>
          </ol>
          <h3>Two-number</h3>
          <p>
            The same search with two blocks, the working years and the retirement years, on the
            second sample, starting from the constant weight picked there.
          </p>
        </>
      ),
    },
    {
      id: "recommendation",
      title: "Choosing what to recommend",
      body: (
        <>
          <p>
            From simplest to most detailed: constant, two-number, glide path. One clearly beats a
            simpler one if its CE income is more than {pct(SIMPLICITY_CE_THRESHOLD, 0)} higher or
            its shortfall is more than {SIMPLICITY_SHORTFALL_THRESHOLD * 100} percentage points
            lower. Recommend the simplest that no more detailed one clearly beats. Smaller gaps are
            close to what a different random sample can change.
          </p>
          <p>
            If shortfall is {pct(SHORTFALL_HIGHLIGHT_THRESHOLD, 0)} or more, the tool warns and
            shows no allocation as preferred: the plan withdraws too much for any mix to fix.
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
            With the seeds above you should match these figures. With your own random numbers,
            expect CE income within about 1%, shortfall within about 1 point, and single blocks of
            the glide path to move by 5 to 10 points or more, because the score is nearly flat
            around the best path.
          </p>
          <Reference mode="simulated" name="Simulated" />
          <Reference mode="forward-block" name="Historical sequences" />
        </>
      ),
    },
    {
      id: "limits",
      title: "What it leaves out",
      body: (
        <ul>
          <li>Taxes, fees, account types and the value of money left to heirs.</li>
          <li>Income that grows or stops during working years, and an uncertain lifespan.</li>
          <li>Assets other than stocks and one kind of bond.</li>
          <li>
            Uncertainty about the return assumptions. The result follows from them, and a different
            view of stock returns or of their memory gives a different path.
          </li>
        </ul>
      ),
    },
  ];
}
