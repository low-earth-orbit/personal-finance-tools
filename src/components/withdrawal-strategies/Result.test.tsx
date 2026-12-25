import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { computeWithdrawalComparison } from "@/utils/withdrawal-strategies/engine";
import { DEFAULT_OPTIONS, DEFAULTS } from "@/utils/withdrawal-strategies/presets";
import type { StrategyKey } from "@/utils/withdrawal-strategies/types";
import Result from "./Result";

const input = { ...DEFAULTS };
const result = computeWithdrawalComparison(input, DEFAULT_OPTIONS, { paths: 500 });
const pct = (rate: number) => `${(rate * 100).toFixed(1)}%`;
const byKey = (key: StrategyKey) => result.strategies.find((s) => s.key === key)!;

describe("withdrawal strategies Result", () => {
  it("shows each method's safe rate, its cut-limited safe rate and first-year income", () => {
    renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    expect(
      screen.getByText("Safe first-year withdrawal rate · 60/40 · 30 years · 90% success"),
    ).toBeInTheDocument();
    for (const s of result.strategies) {
      expect(screen.getAllByText(pct(s.safeRate)).length).toBeGreaterThan(0);
      expect(
        screen.getAllByText(`${pct(s.incomeSafeRate)} with cuts within 20%`).length,
      ).toBeGreaterThan(0);
    }
    // Dynamic spending, guardrails and variable percentage keep the money going by cutting income.
    for (const key of ["dynamicSpending", "guardrails", "variablePercentage"] as const) {
      expect(byKey(key).incomeSafeRate).toBeLessThan(byKey(key).safeRate);
    }
    const constant = result.strategies[0];
    expect(
      screen.getAllByText(
        `$${Math.round(constant.safeRate * 1_000_000).toLocaleString("en-CA")} in year 1`,
      ).length,
    ).toBeGreaterThan(0);
  });

  it("explains where variable percentage gets its rate", () => {
    renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    expect(
      screen.getByText(/Variable percentage cannot run out, so its large figure is the rate/),
    ).toHaveTextContent(`at the median market's return, ${pct(result.medianReturn)} a year`);
    const variable = byKey("variablePercentage");
    expect(
      screen.getByText(/Variable percentage plans to use up the portfolio by the last year/),
    ).toHaveTextContent(
      `starting at ${pct(variable.rate)}, it plans on a return of ${pct(variable.assumedReturn!)} a year`,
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
      name: /^Markets in which it lasts and income stays within 20% of the first year/,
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
      name: /^Markets in which it lasts and income stays within 25% of the first year/,
    });
    for (const cell of within(held).getAllByRole("cell")) expect(cell).toHaveTextContent("90%");
    const rates = screen.getByRole("row", { name: /^First-year withdrawal rate/ });
    limited.strategies.forEach((s, i) => {
      expect(within(rates).getAllByRole("cell")[i]).toHaveTextContent(pct(s.incomeSafeRate));
    });
  });

  it("scales the dollar figures with the portfolio", () => {
    renderWithMantine(<Result portfolio={2_000_000} result={result} />);
    const row = screen.getByRole("row", { name: /^First-year income/ });
    const first = Math.round(result.strategies[0].rate * 2_000_000).toLocaleString("en-CA");
    expect(within(row).getAllByRole("cell")[0]).toHaveTextContent(`$${first}`);
  });

  it("warns when cuts that add up go deep, and names only the methods they do for", () => {
    const { unmount } = renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    const title = "Dynamic spending and guardrails keep the money going by cutting income";
    expect(screen.getByText(title)).toBeVisible();
    const dynamic = byKey("dynamicSpending");
    expect(screen.getByText(/^Dynamic spending, starting at/)).toHaveTextContent(
      `Dynamic spending, starting at ${pct(dynamic.rate)}, falls`,
    );
    unmount();

    // A cut limit holds guardrails; dynamic spending is still named.
    const limited = computeWithdrawalComparison(
      { ...input, guardCutLimitPct: 20 },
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
    renderWithMantine(<Result portfolio={1_000_000} result={held} />);
    expect(screen.queryByText(/the money going by cutting income/)).toBeNull();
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
