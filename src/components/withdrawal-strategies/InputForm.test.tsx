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

// The assumptions and return-dynamics sections start collapsed, so role queries must look inside.
const collapsed = { hidden: true };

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
    expect(screen.getByLabelText("Largest raise in a year")).toHaveValue("5%");
    expect(screen.getByLabelText("Largest cut in a year")).toHaveValue("2.5%");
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
    fireEvent.change(screen.getByLabelText("Largest cut in a year"), { target: { value: "1.5" } });
    expect(onChange).toHaveBeenCalledWith("dynamicCutPct", 1.5);
    fireEvent.click(screen.getByRole("button", { name: "95%" }));
    expect(onChange).toHaveBeenCalledWith("successRate", 95);
  });

  it("rounds the bond share of a fractional stock share", () => {
    renderForm({ input: { ...DEFAULTS, equityPct: 70.7 } });
    expect(screen.getByText("29.3% bonds")).toBeInTheDocument();
  });

  it("shows no bond share for an impossible stock share", () => {
    renderForm({ input: { ...DEFAULTS, equityPct: 120 } });
    expect(screen.queryByText(/% bonds$/)).toBeNull();
  });

  it("says so when the no-cut years leave no year in which guardrails can cut", () => {
    const note = "This covers every year after the first, so no guardrail cut is ever made.";
    // The first year is the starting rate, so 15 no-cut years cover a 16-year retirement too.
    for (const years of [15, 16]) {
      const { unmount } = renderWithMantine(
        <InputForm
          input={{ ...DEFAULTS, years }}
          options={DEFAULT_OPTIONS}
          errors={{}}
          onChange={vi.fn()}
          onOptionsChange={vi.fn()}
          onReset={vi.fn()}
        />,
      );
      expect(screen.getByText(note)).toBeInTheDocument();
      unmount();
    }
    const { unmount } = renderWithMantine(
      <InputForm
        input={{ ...DEFAULTS, years: 17 }}
        options={DEFAULT_OPTIONS}
        errors={{}}
        onChange={vi.fn()}
        onOptionsChange={vi.fn()}
        onReset={vi.fn()}
      />,
    );
    expect(screen.queryByText(note)).toBeNull();
    unmount();
    renderForm();
    expect(screen.queryByText(note)).toBeNull();
  });

  it("calls guardrails the full rule only with every setting at its default", () => {
    renderForm();
    expect(screen.getByText("±20% · 10% steps · full rule")).toBeInTheDocument();
  });

  it("drops the full-rule tag once a largest total cut is set", () => {
    renderForm({ input: { ...DEFAULTS, guardCutLimitPct: 20 } });
    expect(screen.getByText("±20% · 10% steps")).toBeInTheDocument();
  });

  it("names the two mode switches", () => {
    renderForm();
    expect(screen.getByRole("radiogroup", { name: "Compare the methods at" })).toBeInTheDocument();
    expect(
      screen.getByRole("radiogroup", { name: "Return model", hidden: true }),
    ).toBeInTheDocument();
  });

  it("describes the guardrails as shares of the portfolio", () => {
    renderForm({ input: { ...DEFAULTS, guardBandPct: 25 } });
    expect(screen.getByText(/cut above 5\.0% of the portfolio, raise below 3\.0%/)).toBeVisible();
  });

  it("hides the starting rate until every method starts at the same rate", () => {
    const { onOptionsChange } = renderForm();
    expect(screen.getByRole("radio", { name: "Safe rate" })).toBeChecked();
    expect(document.getElementById("startRate")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "The same rate" }));
    expect(onOptionsChange).toHaveBeenCalledWith({ ...DEFAULT_OPTIONS, rateMode: "same" });
  });

  it("offers the cut-limited safe rates and the cut they allow", () => {
    const { onChange, onOptionsChange } = renderForm();
    expect(screen.getByLabelText("Acceptable cut")).toHaveValue("20%");
    fireEvent.change(screen.getByLabelText("Acceptable cut"), { target: { value: "30" } });
    expect(onChange).toHaveBeenCalledWith("maxCutPct", 30);
    fireEvent.click(screen.getByRole("radio", { name: "Cut-limited safe rate" }));
    expect(onOptionsChange).toHaveBeenCalledWith({ ...DEFAULT_OPTIONS, rateMode: "incomeSafe" });
  });

  it("keeps the acceptable cut in view in every mode", () => {
    renderForm({}, { ...DEFAULT_OPTIONS, rateMode: "same" });
    expect(screen.getByLabelText("Acceptable cut")).toBeInTheDocument();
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

  it("offers the return models of the SWR tool, simulated by default", () => {
    const { onOptionsChange } = renderForm();
    expect(screen.getByRole("radio", { name: "Simulated", ...collapsed })).toBeChecked();
    expect(document.getElementById("correlation")).toHaveValue("0.3");
    expect(screen.getByLabelText("Stock VR(10)")).toHaveValue("0.9");
    expect(screen.getByLabelText("Bond VR(10)")).toHaveValue("1.5");
    fireEvent.click(screen.getByRole("radio", { name: "Historical sequences", ...collapsed }));
    expect(onOptionsChange).toHaveBeenCalledWith({ ...DEFAULT_OPTIONS, returnModel: "historical" });
  });

  it("reports the correlation and VR(10) edits, including a negative correlation", () => {
    const { onChange } = renderForm();
    fireEvent.change(document.getElementById("correlation")!, { target: { value: "-0.2" } });
    expect(onChange).toHaveBeenCalledWith("correlation", -0.2);
    fireEvent.change(screen.getByLabelText("Bond VR(10)"), { target: { value: "2" } });
    expect(onChange).toHaveBeenCalledWith("bondVr", 2);
  });

  it("hides the correlation and VR(10) inputs under historical sequences", () => {
    renderForm({}, { ...DEFAULT_OPTIONS, returnModel: "historical" });
    expect(screen.getByRole("radio", { name: "Historical sequences", ...collapsed })).toBeChecked();
    expect(document.getElementById("correlation")).not.toBeInTheDocument();
    expect(document.getElementById("stockVr")).not.toBeInTheDocument();
    expect(document.getElementById("bondVr")).not.toBeInTheDocument();
    expect(
      screen.getByText(/History sets the stock-bond correlation \(0\.29\)/),
    ).toBeInTheDocument();
  });

  it("shows field errors", () => {
    renderForm({ errors: { ceilingPct: "Must be between 0 and 200" } });
    expect(screen.getByText("Must be between 0 and 200")).toBeInTheDocument();
  });
});
