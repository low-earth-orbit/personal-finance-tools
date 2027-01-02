import { allocateLumpSum, combinedAfterTaxValue } from "@/utils/allocator/allocate";
import {
  DEFAULTS,
  PORTFOLIO_PRESETS,
  PROVINCES,
  SALARY_CURVE_PRESETS,
} from "@/utils/allocator/presets";
import { taxOwed } from "@/utils/allocator/tax";
import {
  BC_TAX_REDUCTION,
  FEDERAL_BPA,
  FEDERAL_BRACKETS,
  ON_SURTAX,
  ON_TAX_REDUCTION,
  PROVINCIAL_TAX,
  RRSP_CONTRIBUTION,
  TAX_YEAR,
} from "@/utils/allocator/taxConstants";
import type { AllocatorInputKey } from "@/utils/allocator/types";
import { FIELD_CONSTRAINTS } from "@/utils/allocator/validation";
import {
  DataTable,
  Formula,
  InputTable,
  cents,
  dollars,
  type InputDoc,
  type SectionDef,
} from "../parts";

type NumericKey = Exclude<AllocatorInputKey, "province" | "salaryCurve" | "portfolioPresetId">;

const INPUTS: Record<NumericKey, InputDoc> = {
  currentAge: ["Current age", "age", "Whole years."],
  retirementAge: ["Retirement age", "age", "When everything is valued after tax."],
  currentIncome: ["Current income", "$", "Taxable income this year, before the RRSP deduction."],
  salaryGrowthPct: ["Real income growth", "%", "Above inflation. Custom income path only."],
  salaryGrowthYears: ["Growth period", "years", "Then income stays flat. Custom path only."],
  lumpSum: ["Lump sum", "$", "Invested today."],
  availableRrspRoom: ["Available RRSP room", "$", "Room today; no new room is added."],
  availableTfsaRoom: ["Available TFSA room", "$", "Room today; no new room is added."],
  portfolioReturn: ["Nominal return", "%", "The same in every account, every year."],
  inflationPct: ["Inflation", "%", "Constant."],
  distributionYieldPct: [
    "Distribution yield",
    "%",
    "Part of the return paid out and taxed yearly.",
  ],
  retirementWithdrawalRatePct: ["Withdrawal tax rate", "%", "Tax on the whole RRSP at retirement."],
  capitalGainsTaxRatePct: ["Capital gains tax rate", "%", "Tax on the whole gain at retirement."],
};

const rate = (value: number) => `${Number((value * 100).toFixed(2))}%`;

function Reference() {
  const result = allocateLumpSum(DEFAULTS, DEFAULTS.lumpSum);
  const value = (tfsa: number, rrsp: number) =>
    combinedAfterTaxValue(DEFAULTS, {
      tfsa,
      rrspContrib: rrsp,
      claimedDeductionByAge: new Map(rrsp > 0 ? [[DEFAULTS.currentAge, rrsp]] : []),
      nonRegDirect: DEFAULTS.lumpSum - tfsa - rrsp,
    });
  const incomes = [30_000, 50_000, 100_000, 200_000, 300_000];
  return (
    <>
      <DataTable
        caption={`Income tax in today’s dollars, ${TAX_YEAR} rules`}
        head={["Taxable income", ...PROVINCES.map((province) => province.label)]}
        rows={incomes.map((income) => [
          dollars(income),
          ...PROVINCES.map((province) => cents(taxOwed(province.value, income))),
        ])}
      />
      <DataTable
        caption="After-tax value at retirement of some fixed splits, default inputs, today’s dollars"
        head={["Split", "Value"]}
        rows={[
          ["All non-registered", dollars(value(0, 0))],
          ["$20,000 TFSA, $30,000 non-registered", dollars(value(20_000, 0))],
          ["$40,000 RRSP (deducted now), $10,000 non-registered", dollars(value(0, 40_000))],
          ["$20,000 TFSA, $30,000 RRSP (deducted now)", dollars(value(20_000, 30_000))],
        ]}
      />
      <DataTable
        caption="Best split at the default inputs"
        head={["Figure", "Value"]}
        rows={[
          ["TFSA", dollars(result.tfsa)],
          ["RRSP, deducted now", dollars(result.rrspDeductNow)],
          [
            "RRSP, deducted later",
            dollars(result.rrspCarryForward.reduce((sum, { amount }) => sum + amount, 0)),
          ],
          ["Non-registered", dollars(result.nonReg)],
          ["Tax refunds", dollars(result.refundTotal)],
          ["After-tax value, today’s dollars", dollars(result.projectedAfterTaxTotal)],
          ["After-tax value, future dollars", dollars(result.projectedAfterTaxTotalNominal)],
        ]}
      />
    </>
  );
}

export function allocatorSections(): SectionDef[] {
  return [
    {
      id: "question",
      title: "What it calculates",
      body: (
        <p>
          You have one lump sum to invest today. The tool splits it between a TFSA, an RRSP and a
          non-registered account so that the total after tax at retirement is as high as possible.
          For the RRSP it also decides when to claim the deduction: now, or carried forward to a
          later year with a higher tax rate. There is no simulation: returns are the same every
          year.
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
            You also choose a province ({PROVINCES.map((province) => province.label).join(", ")};
            Ontario by default), a portfolio (
            {PORTFOLIO_PRESETS.map((preset) => `${preset.label} ${preset.returnPct}%`).join(", ")},
            or your own return) and an income path:
          </p>
          <ul>
            {SALARY_CURVE_PRESETS.map((curve) => (
              <li key={curve.value}>
                {curve.label}
                {curve.value === DEFAULTS.salaryCurve ? " (default)" : ""}: {curve.description}
              </li>
            ))}
          </ul>
        </>
      ),
    },
    {
      id: "steps",
      title: "Steps in order",
      body: (
        <ol>
          <li>Build the income tax function for the province.</li>
          <li>
            Build a function that takes a plan (TFSA amount, RRSP amount, the age at which each RRSP
            dollar is deducted, non-registered amount) and returns its after-tax value at
            retirement.
          </li>
          <li>Search for the plan with the highest value.</li>
        </ol>
      ),
    },
    {
      id: "tax",
      title: "Income tax",
      body: (
        <>
          <p>
            Tax uses {TAX_YEAR} rules, in today’s dollars. Thresholds are assumed to rise with
            inflation, so tax is computed on income in today’s dollars in every year.
          </p>
          <DataTable
            caption="Tax brackets: rate on income above each threshold"
            head={["Level", "Brackets"]}
            rows={[
              ["Federal", FEDERAL_BRACKETS] as const,
              ...PROVINCES.map(
                ({ value, label }) => [label, PROVINCIAL_TAX[value].brackets] as const,
              ),
            ].map(([level, brackets]) => [
              level,
              brackets.map((b) => `${rate(b.rate)} from ${dollars(b.threshold)}`).join("; "),
            ])}
          />
          <ul>
            <li>
              Federal: subtract {rate(FEDERAL_BPA.creditRate)} of the basic personal amount, which
              is {dollars(FEDERAL_BPA.max)} up to an income of {dollars(FEDERAL_BPA.phaseoutStart)}{" "}
              and falls in a straight line to {dollars(FEDERAL_BPA.min)} at{" "}
              {dollars(FEDERAL_BPA.phaseoutEnd)}. Not below 0.
            </li>
            <li>
              Provincial: subtract the province’s lowest rate times its basic personal amount:{" "}
              {PROVINCES.map(
                ({ value, label }) => `${label} ${dollars(PROVINCIAL_TAX[value].bpa)}`,
              ).join(", ")}
              . Call the result the basic tax.
            </li>
            <li>
              Ontario surtax: add{" "}
              {ON_SURTAX.map(
                (t) => `${rate(t.rate)} of basic tax above ${dollars(t.overBasicTax)}`,
              ).join(" and ")}
              .
            </li>
            <li>
              Ontario tax reduction: after the surtax, subtract{" "}
              {dollars(2 * ON_TAX_REDUCTION.basicAmount)} minus that tax, if positive. Tax does not
              go below 0.
            </li>
            <li>
              Ontario health premium: add $0 up to an income of $20,000, rising by 6% of income
              above it to $300; from $36,000 by 6% to $450; from $48,000 by 25% to $600; from
              $72,000 by 25% to $750; and from $200,000 by 25% to $900.
            </li>
            <li>
              British Columbia tax reduction: subtract {dollars(BC_TAX_REDUCTION.max)}, less{" "}
              {rate(BC_TAX_REDUCTION.phaseoutRate)} of income above{" "}
              {dollars(BC_TAX_REDUCTION.phaseoutStart)}. Tax does not go below 0.
            </li>
            <li>New Brunswick: basic tax, not below 0.</li>
          </ul>
        </>
      ),
    },
    {
      id: "value",
      title: "Value of a plan",
      body: (
        <>
          <p>
            Balances are tracked in future dollars, income tax in today’s dollars. Let n be the
            years since today, I the inflation factor (1 + inflation)ⁿ, r the return and y the
            distribution yield. Income at an age is today’s income × (1 + real growth)^(years grown
            so far, up to the growth period). For every age from today to the year before
            retirement:
          </p>
          <ol>
            <li>
              A refund from last year’s claim arrives mid-year. It goes into TFSA room that is left,
              then into the non-registered account. Room is a fixed dollar amount.
            </li>
            <li>
              Grow the accounts. The lump sum is added at the start of the first year, refunds
              mid-year:
              <Formula>
                {`RRSP = (RRSP + lump-sum part) (1 + r)
TFSA = (TFSA + lump-sum part) (1 + r) + refund (1 + r/2)
non-registered: O = opening balance + lump-sum part,  F = refund
  distribution = O y + F y / 2
  balance = O (1 + r − y) + F (1 + (r − y)/2)
  book value = book value + lump-sum part + F`}
              </Formula>
            </li>
            <li>
              Tax the distribution as ordinary income on top of that year’s full income: with D =
              distribution / I, tax = (tax on income + D) − (tax on income). What is left is
              reinvested at year end and added to the book value.
            </li>
            <li>
              If RRSP dollars are claimed this year, compute the refund. X is the claim divided by
              I.
              <Formula>
                {`refund = (tax on top) − (tax on max(0, top − X))
claimed this year:  top = income
claimed later:      top = max(0, income − new room),
   new room = min(${rate(RRSP_CONTRIBUTION.earnedIncomeRate)} of the income of the year before, ${dollars(RRSP_CONTRIBUTION.dollarLimit)})`}
              </Formula>
              A later claim sits below that year’s new RRSP room, because new contributions are
              assumed to use the top bracket first. Multiply the refund by I; it arrives the next
              year.
            </li>
          </ol>
          <p>
            A refund that arrives in the retirement year is added without growth, to TFSA room first
            and then to the non-registered account and its book value. Then divide every balance by
            the inflation factor at retirement and add up:
          </p>
          <Formula>
            {`value = TFSA + RRSP (1 − withdrawal tax rate)
      + non-registered − max(0, non-registered − book value) × capital gains tax rate`}
          </Formula>
          <p>The tool shows this value in future dollars, by multiplying back.</p>
        </>
      ),
    },
    {
      id: "search",
      title: "Finding the best split",
      body: (
        <>
          <p>
            The choices are the TFSA, the RRSP with the deduction claimed at each age before
            retirement, and the non-registered account. Money that does not fit in the remaining
            TFSA or RRSP room goes to the non-registered account. Any optimizer that finds the
            highest value should agree with the tool. This is the one it uses:
          </p>
          <ol>
            <li>
              Add the lump sum in steps of $1,000 (larger above $1 million, to keep to about 1,000
              steps), plus any remainder, each time to the choice that raises the value most.
            </li>
            <li>
              Try moving one step’s worth between every pair of choices, make the best move, and
              repeat until none helps.
            </li>
            <li>Divide the step by 10 and repeat, down to $1.</li>
            <li>
              Compare the result with the same split and the whole deduction claimed now, and keep
              the better one.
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
          <p>Nothing here is random, so your figures should match. Start with the tax function.</p>
          <Reference />
        </>
      ),
    },
    {
      id: "limits",
      title: "What it leaves out",
      body: (
        <ul>
          <li>Other provinces, and credits other than those above.</li>
          <li>
            Lower tax on Canadian dividends and yearly capital gains: all distributions are taxed
            like interest.
          </li>
          <li>OAS clawback. Raise the withdrawal tax rate to approximate it.</li>
          <li>New TFSA room, new savings, and pension adjustments.</li>
          <li>Market risk, and claims made in or after the retirement year.</li>
        </ul>
      ),
    },
  ];
}
