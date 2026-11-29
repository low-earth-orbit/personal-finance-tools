import { describe, expect, it, vi } from "vitest";
import { renderWithMantine, screen } from "@/test-utils";
import Result from "./Result";
import { DEFAULTS } from "@/utils/presets";
import type { UserInput } from "@/types";

// The chart runs a Web Worker, which jsdom doesn't provide; record what it is given instead.
vi.mock("./NetWorthChart", () => ({
  default: ({ userInput, stale }: { userInput: UserInput; stale?: boolean }) => (
    <div data-testid="chart" data-rent={userInput.monthlyRent} data-stale={String(!!stale)} />
  ),
}));

describe("rent-vs-buy Result", () => {
  it("keeps the last valid result, dimmed, while a field is being retyped", () => {
    const valid = { ...DEFAULTS, monthlyRent: 3000 };
    const { rerender } = renderWithMantine(<Result userInput={valid} errors={{}} />);
    expect(screen.getByTestId("chart")).toHaveAttribute("data-stale", "false");

    const cleared = { ...valid, monthlyRent: "" as unknown as number };
    rerender(<Result userInput={cleared} errors={{ monthlyRent: "Required" }} />);
    expect(screen.getByText(/result below is for your last complete inputs/)).toBeInTheDocument();
    expect(screen.getByTestId("chart")).toHaveAttribute("data-rent", "3000");
    expect(screen.getByTestId("chart")).toHaveAttribute("data-stale", "true");

    rerender(<Result userInput={{ ...valid, monthlyRent: 3200 }} errors={{}} />);
    expect(screen.queryByText(/Incomplete inputs/)).toBeNull();
    expect(screen.getByTestId("chart")).toHaveAttribute("data-rent", "3200");
  });

  it("shows only the prompt when no valid inputs have been seen", () => {
    renderWithMantine(
      <Result userInput={{ ...DEFAULTS, monthlyRent: 0 }} errors={{ monthlyRent: "Too low" }} />,
    );
    expect(screen.getByText(/to see the rent-vs-buy comparison/)).toBeInTheDocument();
    expect(screen.queryByTestId("chart")).toBeNull();
  });
});
