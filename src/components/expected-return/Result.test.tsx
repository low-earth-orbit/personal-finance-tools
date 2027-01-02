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

    expect(screen.getByRole("heading", { name: "6.6% a year" })).toBeInTheDocument();
    expect(screen.getByText(/five views range from 5\.8% to 8\.1% nominal/)).toBeInTheDocument();
    const figure = (label: string) => within(screen.getByText(label).closest("div")!);
    expect(screen.getByText("4.4% real, after 2.1% inflation")).toBeInTheDocument();
    expect(figure("Nominal, arithmetic").getByText("7.4%")).toBeInTheDocument();
    expect(figure("Likely range, real").getByText("0.9% to 8.1%")).toBeInTheDocument();

    expect(
      screen.getByText(/^After costs: 6\.3% nominal, 4\.1% real \(0\.34% MER/),
    ).toBeInTheDocument();

    const table = screen.getByRole("table", { name: /By region and view/ });
    const usRow = within(table).getByText("US").closest("tr")!;
    expect(within(usRow).getByText(/CAPE 40 → 26\.5 · −0\.69%\/yr/)).toBeInTheDocument();
    // CAPE reversion, earnings yield (1.075 / 40) and bond + premium (2.9% + 3.0%).
    expect(within(usRow).getByText("3.1%")).toBeInTheDocument();
    expect(within(usRow).getByText("2.7%")).toBeInTheDocument();
    expect(within(usRow).getByText("5.9%")).toBeInTheDocument();
    expect(within(table).getByText("Portfolio")).toBeInTheDocument();
    expect(screen.queryByText(/Update paused/)).not.toBeInTheDocument();
  });

  it("flags a paused result while keeping it visible", () => {
    renderWithMantine(<Result result={computeExpectedReturn(DEFAULTS)} input={DEFAULTS} paused />);
    expect(screen.getByText("Update paused: fix the highlighted fields.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "6.6% a year" })).toBeInTheDocument();
  });
});
