import { NUM_SIMULATIONS, computeRetirement } from "@/utils/retirement/monteCarlo";
import { DEFAULTS, RETURN_PRESETS } from "@/utils/retirement/presets";
import { accumulationBalances, realMean } from "@/utils/retirement/projection";
import type { RetirementInputKey } from "@/utils/retirement/types";
import { FIELD_CONSTRAINTS } from "@/utils/retirement/validation";
import {
  DataTable,
  Formula,
  InputTable,
  dollars,
  pct,
  type InputDoc,
  type SectionDef,
} from "../parts";
import { marketAssumptions, randomNumbers, returnConversion } from "../shared";

const INPUTS: Record<RetirementInputKey, InputDoc> = {
  currentAge: ["Current age", "age", "Whole years."],
  planningAge: ["Planning age", "age", "The money must last until this age."],
  currentSavings: ["Current savings", "$", "All accounts together."],
  currentIncome: ["Current annual income", "$", "Before tax. Stays constant in today’s dollars."],
  contributionPct: ["Annual savings", "%", "Share of income saved each working year."],
  targetIncomePct: ["Target income", "%", "Retirement income before tax, as a share of income."],
  cppAt65: ["CPP at 65", "$", "Yearly CPP if it started at 65."],
  cppStartAge: ["CPP start age", "age", "Adjusts the amount; see below."],
  oasAt65: ["OAS at 65", "$", "Yearly OAS if it started at 65."],
  oasStartAge: ["OAS start age", "age", "Adjusts the amount; see below."],
  guaranteedIncomePct: ["Workplace pension", "%", "As a share of current income."],
  pensionStartAge: ["Pension start age", "age", "First age the pension is paid."],
  accumReturn: ["Return while working", "%", "Nominal compound return before retirement."],
  retireReturn: ["Return in retirement", "%", "Nominal compound return after retirement."],
  inflationRate: ["Inflation", "%", "Constant."],
  targetSuccessRate: ["Success target", "%", "Share of markets in which the money must last."],
  spendingFlexibilityPct: [
    "Spending flexibility",
    "%",
    "How much of the target you would cut after weak markets.",
  ],
};

const SIMS = NUM_SIMULATIONS.toLocaleString("en-CA");

function Reference() {
  const result = computeRetirement(DEFAULTS);
  const flexible = computeRetirement({ ...DEFAULTS, spendingFlexibilityPct: 20 });
  const age = result.earliestRetirementAge!;
  const balances = accumulationBalances(DEFAULTS);
  const at = (a: number) => balances.find((point) => point.age === a)!.balance;
  const range = result.retirementAgeRange!;
  const last = result.retirementBands!.at(-1)!;
  return (
    <>
      <DataTable
        caption="Results at the default inputs"
        head={["Figure", "Value"]}
        rows={[
          [
            "Real compound return while working",
            pct(realMean(DEFAULTS.accumReturn, DEFAULTS.inflationRate), 4),
          ],
          ["Portfolio at 45", dollars(at(45))],
          ["Portfolio at 55", dollars(at(55))],
          ["Earliest retirement age", age],
          ["Portfolio at that age", dollars(result.portfolioAtRetirement!)],
          ["Success rate at that age", pct(result.successRate!, 1)],
          ["Yearly withdrawal before benefits start", dollars(result.targetGrossIncome)],
          [
            "Yearly withdrawal once all benefits have started, before 75",
            dollars(result.portfolioWithdrawal),
          ],
          ["Likely retirement age range (25th to 75th percentile)", `${range.p25} to ${range.p75}`],
          [
            `Portfolio at ${last.age}: 10th, 50th and 90th percentile`,
            `${dollars(last.p10)}, ${dollars(last.p50)}, ${dollars(last.p90)}`,
          ],
          ["Earliest retirement age with 20% spending flexibility", flexible.earliestRetirementAge],
        ]}
      />
    </>
  );
}

export function retirementSections(): SectionDef[] {
  return [
    {
      id: "question",
      title: "What it calculates",
      body: (
        <p>
          The tool finds the earliest age at which your savings, together with CPP, OAS and any
          workplace pension, can pay your target income until the planning age in at least the
          chosen share of simulated markets. Everything is in today’s dollars and before tax, so
          income, savings and benefits stay level unless a rule below changes them.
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
            The returns default to an 80/20 mix while working and 60/40 in retirement. The preset
            pairs are {RETURN_PRESETS.map((preset) => preset.label).join(", ")}.
          </p>
        </>
      ),
    },
    {
      id: "steps",
      title: "Steps in order",
      body: (
        <ol>
          <li>Work out the yearly benefits and the withdrawal needed at each age.</li>
          <li>Grow your savings at a steady return to get the balance at every age.</li>
          <li>
            For each age from today to one year before the planning age, skip ages with no savings,
            then simulate retirement {SIMS} times from that balance. Stop at the first age whose
            success rate meets the target. That is the answer.
          </li>
          <li>For that age, report the spread of balances over time.</li>
          <li>Estimate how luck before retirement could move the age.</li>
        </ol>
      ),
    },
    {
      id: "benefits",
      title: "Benefits and withdrawals",
      body: (
        <>
          <Formula>
            {`target = income × target income %
CPP = CPP at 65 × (1 − 0.006 × months before 65)   or   × (1 + 0.007 × months after 65)
OAS = OAS at 65 × (1 + 0.006 × months after 65),   and 10% more from age 75
pension = income × workplace pension %
withdrawal at an age = target − benefits that have started by that age   (not below 0)`}
          </Formula>
          <p>
            Months are 12 × (start age − 65). A benefit counts from its start age onward, whether or
            not you have retired. Before benefits start, savings pay the full target. The target is
            before tax, so tax comes out of it and is not modelled separately.
          </p>
        </>
      ),
    },
    {
      id: "saving",
      title: "Growing savings before retirement",
      body: (
        <>
          <p>
            Before retirement the balance grows at the steady real compound return. Money added
            during the year earns half a year’s return. A benefit that starts while you still work
            is saved too.
          </p>
          <Formula>
            {`R = (1 + return while working) / (1 + inflation) − 1
balance next year = balance (1 + R) + (savings + benefits at this age) (1 + R/2)`}
          </Formula>
        </>
      ),
    },
    returnConversion(),
    {
      id: "volatility",
      title: "Volatility of the returns",
      body: (
        <>
          <p>
            If your two returns match one of the preset pairs exactly, use the volatility of those
            mixes from the table of mixes below. Otherwise estimate it from the nominal return, both
            in percent:
          </p>
          <Formula>{`volatility = 1.92 × e^(0.271 × return)`}</Formula>
        </>
      ),
    },
    marketAssumptions(),
    {
      id: "retirement",
      title: "Simulating retirement",
      body: (
        <>
          <p>
            Returns in retirement are independent from year to year: r = m + s × z, with z a
            standard normal draw and m and s the real average return and volatility from the
            conversion above. For every candidate age, restart the generator at seed 0x9E3779B9 and
            draw market by market, one normal per year. Keep drawing after a market has failed, so
            the next market starts at the same point in the stream.
          </p>
          <Formula>
            {`starting rate = withdrawal at the retirement age / starting balance
each year:
  planned = withdrawal at this age
  if planned > 1.2 × starting rate × balance:
      planned = planned − target × spending flexibility   (not below 0)
  balance = balance (1 + r) − planned (1 + r/2)
  if balance ≤ 0: the market has failed and the balance stays 0`}
          </Formula>
          <p>
            A market succeeds if it never fails before the planning age. With no spending
            flexibility, the check on the rate changes nothing. With some, it cuts spending only in
            years when the withdrawal has become at least 20% too large for the balance, and
            spending returns to the target once the balance recovers.
          </p>
          <p>
            The chart’s bands are the 10th, 50th and 90th percentile of the balance at each age: the
            value at position ⌊{SIMS} × p⌋ in the sorted list, counting from 0. Failed markets count
            as 0.
          </p>
        </>
      ),
    },
    randomNumbers("single"),
    {
      id: "range",
      title: "Likely range of retirement ages",
      body: (
        <>
          <p>The headline age assumes steady growth before retirement. The range adds luck:</p>
          <ol>
            <li>
              Look at ages from 10 years before the headline age to 12 years after it, not before
              today and not past one year before the planning age.
            </li>
            <li>
              For each, find the balance needed to retire: search between $0 and 100 times the
              target income with 12 bisection steps, run the retirement simulation with 300 markets
              (same seed) at each step, and keep the upper end.
            </li>
            <li>
              Simulate 800 saving paths from today with random returns (seed 0x85EBCA6B, one normal
              per year, path by path), using the average return and volatility for the working years
              and the same yearly additions as above.
            </li>
            <li>
              A path retires at the first of those ages at which its balance, at the start of the
              year, reaches the balance needed. Stop drawing for that path there. A path that never
              does counts as one year after the last age.
            </li>
            <li>
              Sort the 800 ages and take the values at positions ⌊800 × 0.25⌋ and ⌊800 × 0.75⌋.
            </li>
          </ol>
        </>
      ),
    },
    {
      id: "check",
      title: "Check your results",
      body: (
        <>
          <p>
            With the seeds above you should match these figures. With your own random numbers the
            success rate can move by about 2 points, which can shift the age by a year.
          </p>
          <Reference />
        </>
      ),
    },
    {
      id: "limits",
      title: "What it leaves out",
      body: (
        <ul>
          <li>Income tax, account types and OAS clawback. Enter amounts before tax.</li>
          <li>Raises above inflation, and uneven saving or spending.</li>
          <li>
            A mix that changes during retirement, and runs of good or bad years: each year is
            independent.
          </li>
          <li>Changing inflation.</li>
        </ul>
      ),
    },
  ];
}
