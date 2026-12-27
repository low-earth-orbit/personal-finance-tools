import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { computeSwrTable } from "@/utils/swr/engine";
import { DEFAULTS } from "@/utils/swr/presets";
import Result from "./Result";

const input = { ...DEFAULTS };
const result = computeSwrTable(input, { paths: 500 });

describe("swr Result", () => {
  it("renders 11 allocation rows by 11 horizons", () => {
    renderWithMantine(<Result input={input} result={result} />);
    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(12); // header + 11
    expect(screen.getByText("60/40")).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader")).toHaveLength(12);
    expect(within(rows[5]).getByRole("rowheader")).toHaveTextContent("60/40");
    expect(within(rows[5]).getAllByRole("cell")).toHaveLength(11);
  });

  it("shades every rate within the model error of the highest in its column", () => {
    const allocations = result.allocations.slice(0, 5);
    const column = [0.0373, 0.0388, 0.0391, 0.0366, 0.0364];
    const rates = column.map((rate) => result.horizons.map(() => rate));
    renderWithMantine(<Result input={input} result={{ ...result, allocations, rates }} />);
    // Shown as 3.7, 3.9, 3.9, 3.7 and 3.6: cells that show the same rate are shaded alike.
    const shaded = screen
      .getAllByRole("row")
      .slice(1)
      .map((row) => row.querySelectorAll("td[data-near-highest]").length);
    expect(shaded).toEqual([11, 11, 11, 11, 0]);
  });

  it("points to Lifecycle Allocation for choosing a mix", () => {
    renderWithMantine(<Result input={input} result={result} />);
    expect(screen.getByText("Don't choose your mix from this table")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Lifecycle Allocation" })).toHaveAttribute(
      "href",
      "/glide-path",
    );
  });

  it("shows the loader while the first result is pending", () => {
    renderWithMantine(<Result input={input} result={null} loading />);
    expect(screen.getByLabelText("Calculating")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("warns when the correlation was clamped", () => {
    renderWithMantine(<Result input={input} result={{ ...result, correlationClamped: true }} />);
    expect(screen.getByText("Correlation adjusted")).toBeInTheDocument();
  });

  it("warns when historical years were floored at -100%", () => {
    renderWithMantine(<Result input={input} result={{ ...result, flooredYears: 3 }} />);
    expect(screen.getByText("Returns floored at −100%")).toBeInTheDocument();
    expect(screen.getByText(/3 historical stock or bond years/)).toBeInTheDocument();
  });

  it("names the historical model in the eyebrow", () => {
    const historical = computeSwrTable(input, { paths: 500, returnModel: "historical" });
    renderWithMantine(<Result input={input} result={historical} />);
    expect(screen.getByText(/· historical sequences$/)).toBeInTheDocument();
  });
});
