import { volatilityForReturn } from "@/utils/allocations";
import {
  calculateMonthlyMortgagePayment,
  calculateOpeningMortgageBalance,
  firstYearMonthlyCosts,
} from "@/utils/math";
import {
  SIMULATION_HORIZON_YEARS,
  drawMarket,
  findBreakEven,
  runMonteCarlo,
} from "@/utils/monteCarlo";
import { DEFAULTS, INPUT_UNCERTAINTIES, PRESETS } from "@/utils/presets";
import { FIELD_CONSTRAINTS } from "@/utils/validation";
import type { SigmaKey, UserInputKey } from "@/types";
import {
  DataTable,
  Formula,
  InputTable,
  cents,
  dollars,
  pct,
  withUnit,
  type InputDoc,
  type SectionDef,
} from "../parts";
import { marketAssumptions, randomNumbers } from "../shared";

/** Simulations behind the tool's headline; `NetWorthChart` asks the worker for the same number. */
const SIMS = 10_000;

const INPUTS: Record<Exclude<UserInputKey, SigmaKey>, InputDoc> = {
  monthlyRent: ["Monthly rent", "$", "Rent in year 1."],
  rentIncreaseRate: ["Rent growth", "%", "Per year, after year 1."],
  initialHomePrice: ["Purchase price", "$", "Price today."],
  homePriceGrowthRate: ["Home price growth", "%", "Compound, per year."],
  propertyTaxRate: ["Property tax", "%", "Of the purchase price, in year 1."],
  condoFeesPerMonth: ["Condo fees", "$", "Per month, in year 1."],
  maintPct: ["Maintenance", "%", "Of the purchase price, in year 1."],
  insurancePct: ["Home insurance", "%", "Of the purchase price, in year 1."],
  ownerCostGrowthRate: [
    "Owner cost growth",
    "%",
    "Yearly growth of property tax, maintenance, insurance and condo fees.",
  ],
  holdingPeriod: ["Holding period", "years", "The year the home is sold and results compared."],
  downPaymentPercentage: [
    "Down payment",
    "%",
    "At least 5% of the first $500,000 and 10% of the rest; 20% from $1.5 million.",
  ],
  amortization: ["Amortization period", "years", "Years to pay off the mortgage."],
  annualMortgageInterestRate: ["Mortgage rate", "%", "Fixed for the first 5 years."],
  renewalMortgageRate: ["Renewal rate", "%", "Average rate at later renewals."],
  investmentReturnRate: ["Compound return", "%", "Nominal portfolio return, per year."],
  dividendYield: ["Annual yield", "%", "Part of the return paid out and taxed each year."],
  capitalGainTaxRate: ["Capital gain tax", "%", "On the whole gain, when sold."],
  dividendTaxRate: ["Annual yield tax", "%", "On the yield, every year."],
  taxShelteredPct: ["Tax-sheltered", "%", "Share of investments held tax-free, as in a TFSA."],
  buyerClosingCostsPct: ["Buyer closing costs", "%", "Of the purchase price."],
  sellerClosingCostsPct: ["Seller closing costs", "%", "Of the sale price."],
};

const SIGMAS: Record<SigmaKey, InputDoc> = {
  homePriceGrowthSigma: ["Home price growth", "%", "Standard deviation, in points."],
  investmentReturnSigma: ["Compound return", "%", "Standard deviation, in points."],
  rentIncreaseSigma: ["Rent growth", "%", "Standard deviation, in points."],
  ownerCostGrowthSigma: ["Owner cost growth", "%", "Standard deviation, in points."],
  mortgageRateSigma: ["Renewal rate", "%", "Standard deviation, in points."],
  dividendYieldSigma: ["Annual yield", "%", "Standard deviation, in points."],
};

function PresetTable() {
  const keys = (Object.keys(INPUTS) as (keyof typeof INPUTS)[]).filter((key) =>
    PRESETS.some((preset) => preset.values[key] !== DEFAULTS[key]),
  );
  return (
    <DataTable
      caption="Scenario presets: inputs that differ between them"
      head={["Input", ...PRESETS.map((preset) => preset.label)]}
      rows={keys.map((key) => [
        INPUTS[key][0],
        ...PRESETS.map((preset) => withUnit(preset.values[key], INPUTS[key][1])),
      ])}
    />
  );
}

function Reference() {
  const draws = drawMarket(DEFAULTS, SIMS);
  const years = runMonteCarlo(DEFAULTS, SIMS, draws);
  const breakEven = findBreakEven(DEFAULTS, SIMS, draws);
  const costs = firstYearMonthlyCosts(DEFAULTS);
  const balance = calculateOpeningMortgageBalance(
    DEFAULTS.initialHomePrice,
    DEFAULTS.downPaymentPercentage,
    DEFAULTS.amortization,
  );
  const payment = calculateMonthlyMortgagePayment(
    balance,
    DEFAULTS.annualMortgageInterestRate,
    DEFAULTS.amortization,
  );
  const shown = [1, 5, 10, DEFAULTS.holdingPeriod, 20, 25, 30];
  return (
    <>
      <p>
        First check the parts without luck. At the defaults the mortgage opens at {dollars(balance)}{" "}
        with a payment of {cents(payment)} a month, and owning costs {cents(costs.owner)} a month in
        year 1 against rent of {dollars(costs.rent)}.
      </p>
      <DataTable
        caption="Net worth by sale year at the default inputs (future dollars)"
        head={[
          "Year",
          "Renter, median",
          "Owner, median",
          "Median gap (renter − owner)",
          "Gap, 25th to 75th percentile",
          "Renting wins",
        ]}
        rows={shown.map((year) => {
          const row = years[year - 1];
          return [
            year,
            dollars(row.renterMedian),
            dollars(row.ownerMedian),
            dollars(row.medianGap),
            `${dollars(row.gapP25)} to ${dollars(row.gapP75)}`,
            pct(row.renterWinPct, 1),
          ];
        })}
      />
      <p>
        Break-even at year {breakEven.year}: rent of {dollars(breakEven.monthlyRent!)} a month, or a
        price of {dollars(breakEven.homePrice!)}, with everything else unchanged.
      </p>
    </>
  );
}

export function rentVsBuySections(): SectionDef[] {
  return [
    {
      id: "question",
      title: "What it calculates",
      body: (
        <>
          <p>
            A renter and a buyer start with the same cash and spend the same amount every year. The
            buyer pays the down payment and closing costs; the renter invests that money. Each year,
            whoever has the lower housing cost invests the difference. At the end of the holding
            period the buyer sells, both pay tax on their investments, and the higher net worth
            wins.
          </p>
          <p>
            The comparison is repeated {SIMS.toLocaleString("en-CA")} times with different growth
            rates, returns and mortgage rates. Results are in future dollars. Where the tool also
            shows today’s dollars, it divides by 1.021 for every year.
          </p>
        </>
      ),
    },
    {
      id: "inputs",
      title: "Inputs",
      body: (
        <>
          <InputTable docs={INPUTS} defaults={DEFAULTS} limits={FIELD_CONSTRAINTS} />
          <InputTable
            docs={SIGMAS}
            defaults={INPUT_UNCERTAINTIES}
            limits={FIELD_CONSTRAINTS}
            caption="How unsure you are about the long-run average of each input"
          />
          <PresetTable />
        </>
      ),
    },
    {
      id: "steps",
      title: "Steps in order",
      body: (
        <ol>
          <li>Work out the opening mortgage and the payment.</li>
          <li>
            For each simulation, draw one set of long-run averages, then the year-by-year rates
            around them, for {SIMULATION_HORIZON_YEARS} years.
          </li>
          <li>Walk the renter and the owner through those years and record both net worths.</li>
          <li>For each year, summarize the results across simulations.</li>
          <li>Solve for the rent and the price at which the two sides tie.</li>
        </ol>
      ),
    },
    {
      id: "mortgage",
      title: "Mortgage",
      body: (
        <>
          <p>
            With less than 20% down, a default insurance premium is added to the loan: 2.8% of the
            loan when it is up to 85% of the price, 3.1% up to 90%, and 4.0% up to 95%. Add 0.2
            points if the amortization is longer than 25 years. Canadian mortgage rates compound
            twice a year:
          </p>
          <Formula>
            {`loan = price × (1 − down payment) × (1 + premium)
monthly rate j = (1 + rate / 2)^(1/6) − 1
payment = loan × j / (1 − (1 + j)⁻ⁿ),   n = 12 × years left     (loan / n when j = 0)`}
          </Formula>
          <p>
            Each month, interest is the balance times j and the rest of the payment reduces the
            balance. Every 5 years the mortgage renews: recompute the payment for the balance, the
            new rate and the years left.
          </p>
        </>
      ),
    },
    {
      id: "long-run",
      title: "Drawing the long-run averages",
      body: (
        <>
          <p>
            Nobody knows the long-run average of these rates, so each simulation draws its own. Home
            prices, rents, owner costs and mortgage rates share a common driver, Z, because all
            follow inflation and incomes. Draw seven standard normals in this order: Z, home price,
            investment return, rent, owner cost, renewal rate, yield.
          </p>
          <Formula>
            {`linked inputs:  average = input + σ × ( L × Z + √(1 − L²) × own draw )
   L = 0.7 home price,  0.8 rent,  0.8 owner cost,  0.5 renewal rate
other inputs:   average = input + σ × own draw     (investment return, yield)`}
          </Formula>
          <p>
            A yield below 0 becomes 0. Property tax, maintenance and insurance rates, and the first
            mortgage rate, are taken as entered. The links are a judgment, not a fit.
          </p>
        </>
      ),
    },
    {
      id: "years",
      title: "Drawing each year",
      body: (
        <>
          <p>
            For each of the {SIMULATION_HORIZON_YEARS} years draw three standard normals, in this
            order: x for inflation pressure, y for home prices, z for investments. Rates are in
            percent; x is also the inflation shock in points, because its volatility is 1.
          </p>
          <Formula>
            {`home price growth = (1 + (average + 0.8 x) / 100) × e^(0.06 y) − 1
investment return = (1 + average / 100) × e^(v z) − 1
rent growth = average + 0.8 x
owner cost growth = average + 0.8 x
mortgage rate:  years 1–5 the entered rate;  at each renewal (years 6, 11, …)
                average + 0.5 x of that year, held for 5 years, not below 0`}
          </Formula>
          <p>
            A growth factor in brackets is not allowed below 0.01. The investment volatility v comes
            from the return you enter, not from the average drawn: find the stock/bond mix below
            whose compound return equals it, and use that mix’s volatility. Returns below the
            all-bond or above the all-stock mix use the volatility of that end. At the default{" "}
            {DEFAULTS.investmentReturnRate}% this gives{" "}
            {volatilityForReturn(DEFAULTS.investmentReturnRate).toFixed(4)}%. Solve for the mix
            without rounding.
          </p>
          <p>
            The yield paid each year is the average drawn for the simulation, but no more than that
            simulation’s average return, and 0 if that average is negative.
          </p>
        </>
      ),
    },
    marketAssumptions(),
    randomNumbers("single"),
    {
      id: "walk",
      title: "Walking through the years",
      body: (
        <>
          <p>
            The renter’s portfolio starts with the down payment plus the buyer’s closing costs. The
            owner’s starts at 0. Each is split into a sheltered part, by the tax-sheltered share,
            and a taxable part, whose book value is tracked for tax. In each year:
          </p>
          <ol>
            <li>
              Add up the owner’s costs: twelve mortgage payments (until it is paid off), property
              tax, maintenance, insurance and condo fees. Compare them with twelve months of rent.
            </li>
            <li>
              If owning costs more, the renter invests the difference; if renting costs more, the
              owner does. Call it C (0 for the other side).
            </li>
            <li>
              Grow both portfolios with the year’s return r, yield d, yield tax t and sheltered
              share h. New money arrives mid-year:
              <Formula>
                {`sheltered = sheltered (1 + r) + C h (1 + r/2)
yield paid = taxable × d
taxable = taxable (1 + r) − yield paid × t + C (1 − h)(1 + r/2)
book value = book value + C (1 − h) + yield paid × (1 − t)`}
              </Formula>
            </li>
            <li>
              After that, grow the home price, the rent and the four owner costs by their rates for
              the year. Year 1 therefore uses the amounts you entered.
            </li>
            <li>
              Record both net worths as if everything were sold at the end of the year:
              <Formula>
                {`portfolio after tax = sheltered + taxable − max(0, taxable − book value) × capital gain tax
renter = renter’s portfolio after tax
owner = home price × (1 − seller costs) − mortgage balance + owner’s portfolio after tax`}
              </Formula>
            </li>
          </ol>
          <p>The gain on the home is not taxed (principal residence exemption).</p>
        </>
      ),
    },
    {
      id: "summary",
      title: "Reading the result",
      body: (
        <>
          <p>
            For each year, sort each series across simulations and take the value at position ⌊n ×
            p⌋, counting from 0, for p = 0.25, 0.5 and 0.75. The gap is renter minus owner within
            the same simulation, so the median gap is not the difference between the two medians.
            The chance that renting wins is the share of simulations in which the renter ends ahead.
          </p>
          <p>
            At the sale year, a side that wins at least 70% of simulations is clearly ahead, 60% to
            70% is likely ahead, and below 60% is too close to call.
          </p>
          <p>
            The break-even rent is the rent at which the median gap at the sale year is 0. Find it
            by bisection on the same draws, from $1 to the larger of $10,000 and 10 times your rent,
            until the bracket is $10 wide, and round to $10. The break-even price works the same way
            from $10,000 to 10 times your price, to $1,000, without going above the highest price
            your down payment share allows. Every input that is a percentage of the price scales
            with it.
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
            With seed 0x2545F491 and one stream that runs through simulation after simulation (7
            normals, then 3 for each of the 30 years), you should match these figures. With your own
            random numbers, expect the share of wins within about 1 point and the median gap within
            about $15,000.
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
          <li>Moving costs, renovations, and the risk of having to move at a bad time.</li>
          <li>
            Special accounts such as the FHSA, and the Home Buyers’ Plan. An RRSP is only
            approximated by the tax-sheltered share.
          </li>
          <li>Mortgage prepayments, refinancing and variable rates.</li>
          <li>
            Discipline. The result assumes that whoever pays less really invests the difference
            every year.
          </li>
          <li>The value you place on owning, or on being free to leave.</li>
        </ul>
      ),
    },
  ];
}
