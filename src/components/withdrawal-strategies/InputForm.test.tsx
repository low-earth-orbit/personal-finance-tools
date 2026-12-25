import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { DEFAULT_OPTIONS, DEFAULTS } from "@/utils/withdrawal-strategies/presets";
import type { WithdrawalOptions } from "@/utils/withdrawal-strategies/types";
import InputForm from "./InputForm";

function renderForm(
  overrides: Partial<React.ComponentProps<typeof InputForm>> = {},
  options: WithdrawalOptions = DEFAULT_OPTIONS,
) {
  const props = {
    input: { ...DEFAULTS },
    options,
    errors: {},
    onChange: vi.fn(),
    onOptionsChange: vi.fn(),
    onReset: vi.fn(),
    ...overrides,
  };
  renderWithMantine(<InputForm {...props} />);
  return props;
}

describe("withdrawal strategies InputForm", () => {
  it("shows the allocation and each rule's parameters at their defaults", () => {
    renderForm();
    // Fields with a help popover are found by id (the popover button repeats the label).
    expect(document.getElementById("equityPct")).toHaveValue("60%");
    expect(document.getElementById("years")).toHaveValue("30 years");
    expect(document.getElementById("portfolio")).toHaveValue("$1,000,000");
    expect(screen.getByText("40% bonds")).toBeInTheDocument();
    expect(screen.getByLabelText("Floor")).toHaveValue("15%");
    expect(screen.getByLabelText("Ceiling")).toHaveValue("20%");
    expect(screen.getByLabelText("Guardrail width")).toHaveValue("20%");
    expect(screen.getByLabelText("Cut or raise")).toHaveValue("10%");
    expect(screen.getByLabelText("No cuts in the last")).toHaveValue("15 years");
    expect(screen.getByLabelText("Largest total cut")).toHaveValue("100%");
    expect(
      screen.getByRole("switch", { name: "Skip the inflation raise after a losing year" }),
    ).toBeChecked();
  });

  it("reports edits by field key", () => {
    const { onChange } = renderForm();
    fireEvent.change(screen.getByLabelText("Floor"), { target: { value: "10" } });
    expect(onChange).toHaveBeenCalledWith("floorPct", 10);
    fireEvent.click(screen.getByRole("button", { name: "95%" }));
    expect(onChange).toHaveBeenCalledWith("successRate", 95);
  });

  it("describes the guardrails as shares of the portfolio", () => {
    renderForm({ input: { ...DEFAULTS, guardBandPct: 25 } });
    expect(screen.getByText(/cut above 5\.0% of the portfolio, raise below 3\.0%/)).toBeVisible();
  });

  it("hides the starting rate until every method starts at the same rate", () => {
    const { onOptionsChange } = renderForm();
    expect(document.getElementById("startRate")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "The same rate" }));
    expect(onOptionsChange).toHaveBeenCalledWith({ ...DEFAULT_OPTIONS, rateMode: "same" });
  });

  it("shows the starting rate and its first-year income in same-rate mode", () => {
    renderForm({}, { ...DEFAULT_OPTIONS, rateMode: "same" });
    expect(document.getElementById("startRate")).toHaveValue("4%");
    expect(screen.getByText("$40,000 in year 1")).toBeInTheDocument();
  });

  it("toggles the inflation rule", () => {
    const { onOptionsChange } = renderForm();
    fireEvent.click(
      screen.getByRole("switch", { name: "Skip the inflation raise after a losing year" }),
    );
    expect(onOptionsChange).toHaveBeenCalledWith({ ...DEFAULT_OPTIONS, skipInflationRaise: false });
  });

  it("shows field errors", () => {
    renderForm({ errors: { ceilingPct: "Must be between 0 and 200" } });
    expect(screen.getByText("Must be between 0 and 200")).toBeInTheDocument();
  });
});
