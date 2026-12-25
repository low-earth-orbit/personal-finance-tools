import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { computeWithdrawalComparison } from "@/utils/withdrawal-strategies/engine";
import { DEFAULT_OPTIONS, DEFAULTS } from "@/utils/withdrawal-strategies/presets";
import Result from "./Result";

const input = { ...DEFAULTS };
const result = computeWithdrawalComparison(input, DEFAULT_OPTIONS, { paths: 500 });
const pct = (rate: number) => `${(rate * 100).toFixed(1)}%`;

describe("withdrawal strategies Result", () => {
  it("shows each method's safe rate and first-year income", () => {
    renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    expect(
      screen.getByText("Safe first-year withdrawal rate · 60/40 · 30 years · 90% success"),
    ).toBeInTheDocument();
    for (const s of result.strategies) {
      expect(screen.getAllByText(pct(s.safeRate)).length).toBeGreaterThan(0);
    }
    const constant = result.strategies[0];
    expect(
      screen.getAllByText(
        `$${Math.round(constant.safeRate * 1_000_000).toLocaleString("en-CA")} in year 1`,
      ).length,
    ).toBeGreaterThan(0);
  });

  it("compares the three methods measure by measure", () => {
    renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    const table = screen.getByRole("table");
    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((h) => h.textContent)).toEqual([
      "Measure",
      "Constant dollar",
      "Floor and ceiling",
      "Guardrails",
    ]);
    const row = within(table).getByRole("row", { name: /^Lowest year, poor market/ });
    const cells = within(row).getAllByRole("cell");
    expect(cells).toHaveLength(3);
    expect(cells[0]).toHaveTextContent("(0%)");
    expect(cells[1]).toHaveTextContent("(−15%)");
    expect(within(table).getByText("Money left after 30 years")).toBeInTheDocument();
    expect(screen.getByText("Each method at its own safe rate · today's dollars")).toBeVisible();
  });

  it("scales the dollar figures with the portfolio", () => {
    renderWithMantine(<Result portfolio={2_000_000} result={result} />);
    const row = screen.getByRole("row", { name: /^First-year income/ });
    const first = Math.round(result.strategies[0].rate * 2_000_000).toLocaleString("en-CA");
    expect(within(row).getAllByRole("cell")[0]).toHaveTextContent(`$${first}`);
  });

  it("warns when guardrails cuts go deep, and not once a cut limit holds them", () => {
    renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    expect(screen.getByText("Guardrails keeps the money going by cutting income")).toBeVisible();

    const limited = computeWithdrawalComparison(
      { ...input, guardCutLimitPct: 20 },
      DEFAULT_OPTIONS,
      { paths: 500 },
    );
    renderWithMantine(<Result portfolio={1_000_000} result={limited} />);
    expect(screen.getAllByText("Guardrails keeps the money going by cutting income")).toHaveLength(
      1,
    );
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

  it("draws one income chart per method", () => {
    renderWithMantine(<Result portfolio={1_000_000} result={result} />);
    expect(screen.getAllByRole("img", { name: /yearly income over 30 years/ })).toHaveLength(3);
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
