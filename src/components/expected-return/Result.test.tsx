import { describe, expect, it } from "vitest";
import { renderWithMantine, screen, within } from "@/test-utils";
import Result from "./Result";
import { computeExpectedReturn } from "@/utils/expected-return/engine";
import { DEFAULTS } from "@/utils/expected-return/presets";

describe("Expected return Result", () => {
  it("asks for valid inputs when there is no result", () => {
    renderWithMantine(<Result result={null} input={DEFAULTS} paused={false} />);
    expect(screen.getByText("Complete the inputs")).toBeInTheDocument();
  });

  it("shows the headline, range, figures and region breakdown", () => {
    renderWithMantine(
      <Result result={computeExpectedReturn(DEFAULTS)} input={DEFAULTS} paused={false} />,
    );

    expect(screen.getByRole("heading", { name: "4.3% a year" })).toBeInTheDocument();
    expect(
      screen.getByText(/five views range from 3\.5% to 5\.5% after costs/),
    ).toBeInTheDocument();
    const figure = (label: string) => within(screen.getByText(label).closest("div")!);
    expect(figure("Nominal, compound").getByText("6.5%")).toBeInTheDocument();
    expect(figure("Nominal, arithmetic").getByText("7.2%")).toBeInTheDocument();
    expect(figure("Likely range, real").getByText("1.3% to 7.3%")).toBeInTheDocument();

    const table = screen.getByRole("table", { name: /By region and view/ });
    const usRow = within(table).getByText("US").closest("tr")!;
    expect(within(usRow).getByText(/CAPE 40 → 26\.5 · −0\.69%\/yr/)).toBeInTheDocument();
    // CAPE reversion, earnings yield (1.075 / 40) and bond + premium (2.8% + 3.0%).
    expect(within(usRow).getByText("3.4%")).toBeInTheDocument();
    expect(within(usRow).getByText("2.7%")).toBeInTheDocument();
    expect(within(usRow).getByText("5.8%")).toBeInTheDocument();
    expect(within(table).getByText("Portfolio")).toBeInTheDocument();
    expect(screen.queryByText(/Update paused/)).not.toBeInTheDocument();
  });

  it("flags a paused result while keeping it visible", () => {
    renderWithMantine(<Result result={computeExpectedReturn(DEFAULTS)} input={DEFAULTS} paused />);
    expect(screen.getByText("Update paused: fix the highlighted fields.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "4.3% a year" })).toBeInTheDocument();
  });
});
