import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithMantine } from "@/test-utils";
import { buildEquityAxis, buildGlidePathChartData, ChartTooltip } from "./GlidePathChart";

describe("buildEquityAxis", () => {
  it("keeps 100% as the minimum axis ceiling", () => {
    expect(buildEquityAxis(80)).toEqual({
      yMax: 100,
      ticks: [0, 20, 40, 60, 80, 100],
    });
  });

  it.each([
    [100, [0, 20, 40, 60, 80, 100]],
    [125, [0, 20, 40, 60, 80, 100, 120, 125]],
    [118, [0, 20, 40, 60, 80, 100, 118]],
  ])("ends exactly at a %s%% equity cap", (maxEquityPct, expectedTicks) => {
    expect(buildEquityAxis(maxEquityPct)).toEqual({
      yMax: maxEquityPct,
      ticks: expectedTicks,
    });
  });
});

describe("buildGlidePathChartData", () => {
  it("extends the final holding period to the planning-age boundary", () => {
    const data = buildGlidePathChartData(
      { startAge: 35, planningAge: 95 },
      {
        equityByYear: Array.from({ length: 60 }, () => 0.6),
        twoNumber: { workingPct: 90, retirementPct: 50 },
        params: { accumYears: 30 },
      },
    );

    expect(data).toHaveLength(61);
    expect(data.at(-2)).toMatchObject({ age: 94, equity: 60 });
    expect(data.at(-1)).toEqual({ age: 95, equity: 60, twoNumber: 50, phase: "retire" });
    // The two-number line changes in the first retirement year.
    expect(data[29]).toMatchObject({ age: 64, twoNumber: 90, phase: "accum" });
    expect(data[30]).toMatchObject({ age: 65, twoNumber: 50, phase: "retire" });
  });
});

describe("ChartTooltip", () => {
  const payload = [{ payload: { age: 70, equity: 45, twoNumber: 55, phase: "retire" as const } }];

  it("gives each allocation its own equity", () => {
    renderWithMantine(<ChartTooltip payload={payload} showTwoNumber />);
    expect(screen.getByText("Glide path 45%")).toBeInTheDocument();
    expect(screen.getByText("Two-number 55%")).toBeInTheDocument();
  });

  it("names one equity when the two-number line is hidden", () => {
    renderWithMantine(<ChartTooltip payload={payload} showTwoNumber={false} />);
    expect(screen.getByText("Equity 45%")).toBeInTheDocument();
    expect(screen.queryByText(/Two-number/)).toBeNull();
  });
});
