import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { computeWithdrawalComparison, hasRun } from "@/utils/withdrawal-strategies/engine";
import { DEFAULT_OPTIONS, DEFAULTS } from "@/utils/withdrawal-strategies/presets";
import type { RanStrategy, StrategyKey, StrategyResult } from "@/utils/withdrawal-strategies/types";
import Result from "./Result";

const input = { ...DEFAULTS };
const result = computeWithdrawalComparison(input, DEFAULT_OPTIONS, { paths: 500 });
const pct = (rate: number) => `${(rate * 100).toFixed(1)}%`;
type Comparison = ReturnType<typeof computeWithdrawalComparison>;
type Found = RanStrategy & { safeRate: number; incomeSafeRate: number };
/** The strategy by key; throws when it has no rate, which most tests do not expect. */
const find = (comparison: Comparison, key: StrategyKey): Found => {
  const s = comparison.strategies.find((x) => x.key === key)!;
  if (!hasRun(s) || s.safeRate == null || s.incomeSafeRate == null) {
    throw new Error(`${key} has no rate`);
  }
  return s as Found;
};
const byKey = (key: StrategyKey) => find(result, key);
const every = (comparison: Comparison) => comparison.strategies.map((s) => find(comparison, s.key));
/** The comparison with some strategies changed, to render a state without searching for inputs. */
const patch = (
  comparison: Comparison,
  keys: StrategyKey[],
  change: Partial<StrategyResult>,
): Comparison => ({
  ...comparison,
  strategies: comparison.strategies.map((s) => (keys.includes(s.key) ? { ...s, ...change } : s)),
});
const NOT_RUN = {
  incomeSafeRate: null,
  rate: null,
  metrics: null,
  income: null,
  assumedReturn: null,
};
const ALL: StrategyKey[] = [
  "constant",
  "floorCeiling",
  "dynamicSpending",
  "guardrails",
  "variablePercentage",
];

describe("withdrawal strategies Result", () => {
  it("shows each method's safe rate, its cut-limited safe rate and first-year income", () => {
    renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    expect(
      screen.getByText("Safe first-year withdrawal rate · 60/40 · 30 years · 90% success"),
    ).toBeInTheDocument();
    for (const s of every(result)) {
      expect(screen.getAllByText(pct(s.safeRate)).length).toBeGreaterThan(0);
      expect(
        screen.getAllByText(`${pct(s.incomeSafeRate)} with cuts within 20%`).length,
      ).toBeGreaterThan(0);
    }
    // Dynamic spending, guardrails and variable percentage keep the money going by cutting income.
    for (const key of ["dynamicSpending", "guardrails", "variablePercentage"] as const) {
      expect(byKey(key).incomeSafeRate).toBeLessThan(byKey(key).safeRate);
    }
    const constant = byKey("constant");
    expect(
      screen.getAllByText(
        `$${Math.round(constant.safeRate * 1_000_000).toLocaleString("en-CA")} in year 1`,
      ).length,
    ).toBeGreaterThan(0);
  });

  it("explains where variable percentage gets its rate", () => {
    renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    expect(
      screen.getByText(
        /Variable percentage takes a share of what is left, so it has no safe rate to search for: its large figure/,
      ),
    ).toHaveTextContent(`at the median market's return, ${pct(result.medianReturn)} a year`);
    const variable = byKey("variablePercentage");
    expect(
      screen.getByText(/Variable percentage plans to use up the portfolio by the last year/),
    ).toHaveTextContent(
      `starting at ${pct(variable.rate)}, it plans on a return of ${pct(variable.assumedReturn!)} a year`,
    );
  });

  it("keeps that explanation when variable percentage is not run, and flags a missed target", () => {
    const held = computeWithdrawalComparison(
      input,
      { ...DEFAULT_OPTIONS, rateMode: "incomeSafe" },
      { paths: 500 },
    );
    const unrun = patch(held, ["variablePercentage"], NOT_RUN);
    const { unmount } = renderWithMantine(<Result portfolio={1_000_000} result={unrun} />);
    const caption = screen.getByText(/Variable percentage takes a share of what is left/);
    expect(caption).toHaveTextContent("its large figure is the rate the method gives for 30 years");
    expect(caption).not.toHaveTextContent("short of the");
    expect(screen.queryByText(/Variable percentage plans to use up the portfolio/)).toBeNull();
    unmount();

    // At the target its figure has the accent tone, like the searched methods'.
    const figure = () => screen.getAllByText(pct(byKey("variablePercentage").safeRate))[0];
    const atTarget = renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    expect(figure()).toHaveAttribute("data-accent", "true");
    expect(figure()).not.toHaveAttribute("data-warn");
    atTarget.unmount();

    const short = patch(result, ["variablePercentage"], { safeRateSuccess: 0.8996 });
    renderWithMantine(<Result portfolio={1_000_000} result={short} />);
    expect(figure()).toHaveAttribute("data-warn", "true");
    expect(screen.getByText(/Variable percentage takes a share of what is left/)).toHaveTextContent(
      "At that rate the money lasts in 89.9% of markets, short of the 90% target.",
    );
  });

  it("shows one notice in place of the table and charts when no method was run", () => {
    const held = computeWithdrawalComparison(
      input,
      { ...DEFAULT_OPTIONS, rateMode: "incomeSafe" },
      { paths: 500 },
    );
    renderWithMantine(<Result portfolio={1_000_000} result={patch(held, ALL, NOT_RUN)} />);
    expect(
      screen.getByText("No method has a cut-limited safe rate at these settings"),
    ).toBeVisible();
    expect(screen.getByText(/even a 0\.1% start misses the target in these markets/)).toBeVisible();
    expect(screen.queryByText(/wider acceptable cut/)).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("img", { name: /yearly income/ })).toBeNull();
    expect(screen.queryByText(/Yearly income by year of retirement/)).toBeNull();
  });

  it("says that guardrails' cuts include skipped inflation raises, while it skips them", () => {
    const { unmount } = renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    expect(screen.getByText(/cuts include skipped inflation raises/)).toBeVisible();
    unmount();
    renderWithMantine(
      <Result portfolio={1_000_000} result={{ ...result, guardrailsSkipsRaises: false }} />,
    );
    expect(screen.queryByText(/cuts include skipped inflation raises/)).toBeNull();
  });

  it("leaves that footnote out when guardrails was not run", () => {
    const held = computeWithdrawalComparison(
      input,
      { ...DEFAULT_OPTIONS, rateMode: "incomeSafe" },
      { paths: 500 },
    );
    renderWithMantine(
      <Result portfolio={1_000_000} result={patch(held, ["guardrails"], NOT_RUN)} />,
    );
    expect(screen.getByRole("table")).toBeVisible();
    expect(screen.queryByText(/cuts include skipped inflation raises/)).toBeNull();
  });

  it("uses the singular for one floored year", () => {
    renderWithMantine(<Result portfolio={1_000_000} result={{ ...result, flooredYears: 1 }} />);
    expect(screen.getByText(/1 historical stock or bond year would lose/)).toHaveTextContent(
      "so it is capped at a total loss",
    );
  });

  it("compares the five methods measure by measure", () => {
    renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    const table = screen.getByRole("table");
    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((h) => h.textContent)).toEqual([
      "Measure",
      "Constant dollar",
      "Floor and ceiling",
      "Dynamic spending",
      "Guardrails",
      "Variable percentage",
    ]);
    const row = within(table).getByRole("row", { name: /^Lowest year, poor market/ });
    const cells = within(row).getAllByRole("cell");
    expect(cells).toHaveLength(5);
    expect(cells[0]).toHaveTextContent("(0%)");
    expect(cells[1]).toHaveTextContent("(−15%)");
    expect(within(table).getByText("Money left after 30 years")).toBeInTheDocument();
    expect(screen.getByText("Each method at its own safe rate · today's dollars")).toBeVisible();
    // Variable percentage never runs out, but its income does not stay within the cut.
    const lasts = within(table).getByRole("row", { name: /^Markets in which the money lasts 30/ });
    expect(within(lasts).getAllByRole("cell")[4]).toHaveTextContent("100%");
    const held = within(table).getByRole("row", {
      name: /^Markets in which it lasts and income never falls more than 20% below the first year/,
    });
    expect(within(held).getAllByRole("cell")[0]).toHaveTextContent("90%");
    expect(within(held).getAllByRole("cell")[4]).not.toHaveTextContent("100%");
  });

  it("labels the table with the cut-limited safe rates in that mode", () => {
    const limited = computeWithdrawalComparison(
      { ...input, maxCutPct: 25 },
      { ...DEFAULT_OPTIONS, rateMode: "incomeSafe" },
      { paths: 500 },
    );
    renderWithMantine(<Result portfolio={1_000_000} result={limited} />);
    expect(
      screen.getByText("Each method at its cut-limited safe rate · today's dollars"),
    ).toBeVisible();
    const held = screen.getByRole("row", {
      name: /^Markets in which it lasts and income never falls more than 25% below the first year/,
    });
    for (const cell of within(held).getAllByRole("cell")) expect(cell).toHaveTextContent("90%");
    const rates = screen.getByRole("row", { name: /^First-year withdrawal rate/ });
    every(limited).forEach((s, i) => {
      expect(within(rates).getAllByRole("cell")[i]).toHaveTextContent(pct(s.incomeSafeRate));
    });
  });

  it("scales the dollar figures with the portfolio", () => {
    renderWithMantine(<Result portfolio={2_000_000} result={result} />);
    const row = screen.getByRole("row", { name: /^First-year income/ });
    const first = Math.round(byKey("constant").rate * 2_000_000).toLocaleString("en-CA");
    expect(within(row).getAllByRole("cell")[0]).toHaveTextContent(`$${first}`);
  });

  it("warns when cuts that add up go deep, and names only the methods they do for", () => {
    const { unmount } = renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    const title = "Dynamic spending and guardrails keep the money going by cutting income";
    expect(screen.getByText(title)).toBeVisible();
    const dynamic = byKey("dynamicSpending");
    const body = screen.getByText(/^Dynamic spending, starting at/);
    expect(body).toHaveTextContent(`Dynamic spending, starting at ${pct(dynamic.rate)}, falls`);
    expect(body).toHaveTextContent("The cut-limited safe rate is the one to compare.");
    expect(body).toHaveTextContent("A largest total cut gives guardrails a floor.");
    unmount();

    // A cut limit holds guardrails, even one deeper than the notice's threshold; dynamic
    // spending is still named.
    const limited = computeWithdrawalComparison(
      { ...input, guardCutLimitPct: 40 },
      DEFAULT_OPTIONS,
      { paths: 500 },
    );
    const second = renderWithMantine(<Result portfolio={1_000_000} result={limited} />);
    expect(
      screen.getByText("Dynamic spending keeps the money going by cutting income"),
    ).toBeVisible();
    expect(screen.queryByText(/largest total cut gives guardrails a floor/)).toBeNull();
    second.unmount();

    // At the cut-limited safe rates no method cuts that deep.
    const held = computeWithdrawalComparison(
      input,
      { ...DEFAULT_OPTIONS, rateMode: "incomeSafe" },
      { paths: 500 },
    );
    const third = renderWithMantine(<Result portfolio={1_000_000} result={held} />);
    expect(screen.queryByText(/the money going by cutting income/)).toBeNull();
    third.unmount();

    // At a rate the user picked, the notice does not talk about a safe rate.
    const same = computeWithdrawalComparison(
      input,
      { ...DEFAULT_OPTIONS, rateMode: "same" },
      { paths: 500 },
    );
    const fourth = renderWithMantine(<Result portfolio={1_000_000} result={same} />);
    const picked = screen.getByText(/^Dynamic spending, starting at 4\.0%/);
    expect(picked).toHaveTextContent("cuts can add up without limit.");
    expect(picked).not.toHaveTextContent("safe rate");
    // A low shared rate can last without any cut, so the notice does not say the cuts are why.
    expect(screen.getByText(/can cut income a long way$/)).toBeVisible();
    expect(screen.queryByText(/the money going by cutting income/)).toBeNull();
    fourth.unmount();

    // A method with no cut-limited safe rate is not sent to it.
    const none = patch(result, ["dynamicSpending", "guardrails"], { incomeSafeRate: null });
    const fifth = renderWithMantine(<Result portfolio={1_000_000} result={none} />);
    const without = screen.getByText(/^Dynamic spending, starting at/);
    expect(without).toHaveTextContent(
      "no starting rate keeps their cuts within 20% in 90% of markets.",
    );
    expect(without).not.toHaveTextContent("is the one to compare");
    fifth.unmount();
    const one = patch(result, ["guardrails"], { incomeSafeRate: null });
    const sixth = renderWithMantine(<Result portfolio={1_000_000} result={one} />);
    expect(screen.getByText(/^Dynamic spending, starting at/)).toHaveTextContent(
      "The cut-limited safe rate is the one to compare, and guardrails has none.",
    );
    sixth.unmount();

    // A fall short of 30% is not warned about, even beyond a narrower acceptable cut.
    const shallow: Comparison = {
      ...result,
      strategies: result.strategies.map((s) =>
        hasRun(s) ? { ...s, metrics: { ...s.metrics, lowestIncomePoor: s.rate * 0.75 } } : s,
      ),
    };
    const seventh = renderWithMantine(<Result portfolio={1_000_000} result={shallow} />);
    expect(screen.queryByText(/the money going by cutting income/)).toBeNull();
    seventh.unmount();

    // With no fall in the median market, the sentence does not say "falls 0%".
    const steady: Comparison = {
      ...result,
      strategies: result.strategies.map((s) =>
        hasRun(s) ? { ...s, metrics: { ...s.metrics, lowestIncomeMedian: s.rate } } : s,
      ),
    };
    const eighth = renderWithMantine(<Result portfolio={1_000_000} result={steady} />);
    const level = screen.getByText(/^Dynamic spending, starting at/);
    expect(level).toHaveTextContent("holds its first-year income in the median market, but falls");
    expect(level).not.toHaveTextContent("falls 0%");
    eighth.unmount();

    // A fall the reader has said they accept is not warned about.
    const wide = renderWithMantine(
      <Result portfolio={1_000_000} result={{ ...result, maxCutPct: 90 }} />,
    );
    expect(screen.queryByText(/the money going by cutting income/)).toBeNull();
    wide.unmount();

    // A method that runs out anyway is not said to keep the money going.
    const high = computeWithdrawalComparison(
      { ...input, startRate: 15 },
      { ...DEFAULT_OPTIONS, rateMode: "same" },
      { paths: 500 },
    );
    renderWithMantine(<Result portfolio={1_000_000} result={high} />);
    expect(screen.queryByText(/the money going by cutting income/)).toBeNull();
  });

  it("says so when no starting rate meets the target, and does not run the method there", () => {
    // Floor and ceiling's 15% floor is reached whenever the portfolio falls that far, whatever
    // the starting rate, so no rate holds its income within 5%.
    const narrow = computeWithdrawalComparison(
      { ...input, maxCutPct: 5 },
      { ...DEFAULT_OPTIONS, rateMode: "incomeSafe" },
      { paths: 500 },
    );
    const floorCeiling = narrow.strategies.find((s) => s.key === "floorCeiling")!;
    expect(floorCeiling.incomeSafeRate).toBeNull();
    renderWithMantine(<Result portfolio={1_000_000} result={narrow} />);
    expect(screen.getAllByText("No rate keeps cuts within 5%").length).toBeGreaterThan(0);
    expect(screen.queryByText("0.1% with cuts within 5%")).toBeNull();
    expect(
      screen.getByText(/Where no rate is shown, even a 0\.1% start misses that target\./),
    ).toBeVisible();
    // Its column is dashes and it has no chart; constant dollar is unaffected.
    const rates = screen.getByRole("row", { name: /^First-year withdrawal rate/ });
    const cells = within(rates).getAllByRole("cell");
    expect(cells[0]).toHaveTextContent(pct(find(narrow, "constant").rate));
    expect(cells[1]).toHaveTextContent("—");
    expect(screen.getByText(/A dash means the method has no cut-limited safe rate/)).toBeVisible();
    const ran = narrow.strategies.filter(hasRun).length;
    expect(ran).toBeLessThan(5);
    expect(screen.getAllByRole("img", { name: /yearly income over 30 years/ })).toHaveLength(ran);
  });

  it("shows a yearly cut limit of 2.5% as that, not rounded to 3%", () => {
    renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    const row = screen.getByRole("row", { name: /^Biggest one-year cut, poor market/ });
    expect(within(row).getAllByRole("cell")[2]).toHaveTextContent("−2.5%");
    expect(within(row).getAllByRole("cell")[0]).toHaveTextContent("0%");
  });

  it("rounds the bond share of a fractional stock share", () => {
    const fractional = computeWithdrawalComparison({ ...input, equityPct: 70.7 }, DEFAULT_OPTIONS, {
      paths: 200,
    });
    renderWithMantine(<Result portfolio={1_000_000} result={fractional} />);
    expect(
      screen.getByText("Safe first-year withdrawal rate · 70.7/29.3 · 30 years · 90% success"),
    ).toBeInTheDocument();
  });

  it("labels the table with the shared rate in same-rate mode", () => {
    const same = computeWithdrawalComparison(
      { ...input, startRate: 3.5 },
      { ...DEFAULT_OPTIONS, rateMode: "same" },
      { paths: 500 },
    );
    renderWithMantine(<Result portfolio={1_000_000} result={same} />);
    expect(screen.getByText("Every method starting at 3.5% · today's dollars")).toBeVisible();
    const row = screen.getByRole("row", { name: /^First-year income/ });
    for (const cell of within(row).getAllByRole("cell")) expect(cell).toHaveTextContent("$35,000");
  });

  it("labels a historical-sequences result and warns about floored returns", () => {
    const historical = computeWithdrawalComparison(
      { ...input, stockVol: 40 },
      { ...DEFAULT_OPTIONS, returnModel: "historical" },
      { paths: 500 },
    );
    renderWithMantine(<Result portfolio={1_000_000} result={historical} />);
    expect(
      screen.getByText(
        "Safe first-year withdrawal rate · 60/40 · 30 years · 90% success · historical sequences",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Returns floored at −100%")).toBeVisible();
    expect(screen.queryByText("Correlation adjusted")).not.toBeInTheDocument();
  });

  it("warns when the simulated model cannot reach the correlation", () => {
    renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    expect(screen.queryByText("Correlation adjusted")).not.toBeInTheDocument();

    const clamped = computeWithdrawalComparison(
      { ...input, correlation: 0.9, stockVr: 0.5, bondVr: 3 },
      DEFAULT_OPTIONS,
      { paths: 500 },
    );
    renderWithMantine(<Result portfolio={1_000_000} result={clamped} />);
    expect(screen.getByText("Correlation adjusted")).toBeVisible();
  });

  it("draws one income chart per method", () => {
    renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    expect(screen.getAllByRole("img", { name: /yearly income over 30 years/ })).toHaveLength(5);
  });

  it("shows a loader while the first run is pending", () => {
    renderWithMantine(<Result portfolio={1_000_000} result={null} loading />);
    expect(screen.getByLabelText("Calculating")).toBeInTheDocument();
  });

  it("names the invalid inputs when there is no result", () => {
    renderWithMantine(
      <Result portfolio={1_000_000} result={null} invalidLabels={["Floor", "Stocks"]} />,
    );
    expect(screen.getByText("Fix the highlighted inputs to see the comparison.")).toBeVisible();
    expect(screen.getByText("Check: Floor, Stocks.")).toBeVisible();
  });
});
