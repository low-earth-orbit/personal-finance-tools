import {
  buildAllDatedAdjustments,
  computeAdjustedHoldings,
  type AcbTransaction,
  type T3Slips,
} from "@/utils/acb/parser";
import { DataTable, Formula, cents, type SectionDef } from "../parts";

const EXAMPLE: { event: string; tx?: AcbTransaction; t3?: T3Slips }[] = [
  {
    event: "2023-03-01: buy 100 for $2,500.00, commission included",
    tx: {
      symbol: "XYZ",
      type: "buy",
      quantity: 100,
      price: 25,
      netCashAmount: -2500,
      date: "2023-03-01",
    },
  },
  {
    event: "2023-09-15: sell 40",
    tx: { symbol: "XYZ", type: "sell", quantity: 40, price: 27, date: "2023-09-15" },
  },
  {
    event: "2023 T3: $60.00 reinvested, $15.00 in box 42 (on 2023-12-31)",
    t3: { XYZ: [{ year: 2023, phantom: 60, box42: 15 }] },
  },
  {
    event: "2024-02-10: buy 50 for $1,350.00",
    tx: {
      symbol: "XYZ",
      type: "buy",
      quantity: 50,
      price: 27,
      netCashAmount: -1350,
      date: "2024-02-10",
    },
  },
  {
    event: "2024-06-03: sell 30",
    tx: { symbol: "XYZ", type: "sell", quantity: 30, price: 28, date: "2024-06-03" },
  },
];

function WorkedExample() {
  return (
    <DataTable
      caption="Worked example: one fund, step by step"
      head={["Event", "Shares", "Cost pool", "ACB per share"]}
      rows={EXAMPLE.map(({ event }, i) => {
        const soFar = EXAMPLE.slice(0, i + 1);
        const transactions = soFar.flatMap(({ tx }) => (tx ? [tx] : []));
        const t3 = soFar.find((step) => step.t3)?.t3 ?? {};
        const [holding] = computeAdjustedHoldings(
          transactions,
          buildAllDatedAdjustments(transactions, {}, t3),
        );
        return [
          event,
          holding.shares,
          cents(holding.costBasis),
          `$${holding.acbPerShare!.toFixed(4)}`,
        ];
      })}
    />
  );
}

export function acbSections(): SectionDef[] {
  return [
    {
      id: "question",
      title: "What it calculates",
      body: (
        <p>
          The adjusted cost base (ACB) is what you have paid for an investment, for tax purposes.
          When you sell in a non-registered account, the capital gain is the proceeds minus the ACB
          of the shares sold. In Canada, identical shares are averaged over all your non-registered
          accounts, at every brokerage. The tool rebuilds that average from your account history.
          Files are read in your browser and are not uploaded.
        </p>
      ),
    },
    {
      id: "inputs",
      title: "What goes in",
      body: (
        <>
          <p>You can combine files from three brokerages:</p>
          <ul>
            <li>
              Wealthsimple activity export (CSV). A “Trade” row with sub-type buy and direction long
              is a purchase; sell and short is a sale. “SecurityTransfer” is a transfer, “Dividend”
              a dividend, and “InterestCharged” is interest. Other rows are ignored.
            </li>
            <li>
              Questrade activity export (XLSX). The action column gives buys and sells; “Dividends”
              rows are dividends. Other rows are ignored.
            </li>
            <li>
              Interactive Brokers activity statement (CSV). Only stock orders in the Trades section
              are read. A positive quantity is a purchase and a negative one a sale. Cost is the
              Basis column, which includes commission.
            </li>
          </ul>
          <p>
            Two things are not in those files and are entered by hand: the original cost of shares
            transferred in from elsewhere, one amount per transfer, and two figures for each fund
            and tax year:
          </p>
          <ul>
            <li>
              Reinvested (“phantom”) distributions: amounts you were taxed on but received as
              neither cash nor shares. This is not all of box 21 on the T3 slip, which mixes cash
              and reinvested gains.
            </li>
            <li>Return of capital, box 42 on the T3 slip.</li>
          </ul>
        </>
      ),
    },
    {
      id: "accounts",
      title: "Which accounts count",
      body: (
        <p>
          Registered accounts are left out, because gains inside them are not taxed: TFSA, RRSP,
          FHSA, RESP, RRIF, RDSP, LIRA, LIF, LRSP, RLSP, PRPP and other locked-in plans, recognized
          by the account type in the file. If the file has no account type, the account counts as
          non-registered until you mark it. All remaining accounts are pooled by ticker symbol.
        </p>
      ),
    },
    {
      id: "rules",
      title: "The rules",
      body: (
        <>
          <p>
            For each symbol keep two numbers, the shares held and the cost pool, both starting at 0.
            Go through all events in date order. On the same date, transactions come before
            adjustments.
          </p>
          <ol>
            <li>
              Buy: add the quantity to the shares and the cost to the pool. The cost is the cash
              paid in the file, which includes commission, or quantity × price if that is missing. A
              reinvested dividend that bought shares is an ordinary buy.
            </li>
            <li>
              Sell: reduce the pool in proportion, so the ACB per share stays the same.
              <Formula>{`pool = pool × (shares before − shares sold) / shares before`}</Formula>
            </li>
            <li>Cash dividends and interest change nothing.</li>
            <li>
              Transfer in: add the shares on the transfer date, and add the original cost you enter
              to the pool on the same date. Transfer out: remove the shares and leave the pool.
            </li>
            <li>
              Fund adjustments: on December 31 of the tax year, add reinvested distributions minus
              return of capital to the pool.
            </li>
          </ol>
          <Formula>{`ACB per share = pool / shares`}</Formula>
          <h3>Special cases</h3>
          <ul>
            <li>
              If an adjustment takes the pool below 0, the shortfall is a capital gain of that year
              and the pool restarts at 0. No gain is recorded if no shares are held, or if a
              transfer still lacks its original cost; the pool is only set to 0.
            </li>
            <li>
              If a sale or transfer out is larger than the shares recorded, some purchase history is
              missing. Shares are set to 0, a sale also sets the pool to 0, and the tool warns you.
            </li>
            <li>
              If the pool is 0 and shares were transferred in, the ACB per share is unknown, not $0.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: "margin",
      title: "Margin interest",
      body: (
        <p>
          Interest charged on non-registered margin accounts is added up by calendar year from the
          Wealthsimple export. It may be deductible; the tool only totals it.
        </p>
      ),
    },
    {
      id: "check",
      title: "Check your results",
      body: (
        <>
          <p>Following the rules by hand for this example should give:</p>
          <WorkedExample />
          <p>
            The gain on each sale is the proceeds, less any selling costs, minus the shares sold ×
            the ACB per share just before the sale.
          </p>
        </>
      ),
    },
    {
      id: "limits",
      title: "What it leaves out",
      body: (
        <ul>
          <li>
            Superficial losses. If you buy back within 30 days of selling at a loss, adjust the ACB
            yourself.
          </li>
          <li>Share splits, mergers, spin-offs and ticker changes.</li>
          <li>
            Currency conversion. Trades in US dollars must be converted to Canadian dollars at the
            rate on each date. The tool warns you when one symbol mixes currencies.
          </li>
          <li>Options.</li>
          <li>Accounts held by a spouse or a corporation, which are averaged separately.</li>
          <li>Duplicate files. It warns when two files for one account overlap, but keeps both.</li>
        </ul>
      ),
    },
  ];
}
