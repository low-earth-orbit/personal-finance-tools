import { describe, expect, it } from "vitest";
import { renderWithMantine as render, screen } from "@/test-utils";
import { Summary } from "./NetWorthChart";

type Point = Parameters<typeof Summary>[0]["data"][number];

const point = (year: number, renterWinPct: number, medianGap: number): Point =>
  ({ year, renterWinPct, medianGap }) as Point;

describe("rent-vs-buy Summary", () => {
  it("reports the median gap and when buying would pull ahead after the sale", () => {
    const data = [point(1, 0.8, 50000), point(2, 0.75, 30000), point(3, 0.4, -10000)];
    render(<Summary data={data} holdingPeriod={2} />);
    expect(screen.getByText(/Renting clearly leads/)).toBeInTheDocument();
    expect(screen.getByText(/renting is ahead by \$30,000/)).toBeInTheDocument();
    expect(
      screen.getByText(/Holding longer, buying would pull ahead in most simulations in year 3/),
    ).toBeInTheDocument();
  });

  it("says when buying never pulls ahead within the horizon", () => {
    const data = [point(1, 0.7, 1000), point(2, 0.65, 2000)];
    render(<Summary data={data} holdingPeriod={2} />);
    expect(
      screen.getByText(/doesn't pull ahead in most simulations by year 2/),
    ).toBeInTheDocument();
  });

  it("says when buying leads from the first year", () => {
    const data = [point(1, 0.2, -40000), point(2, 0.25, -60000)];
    render(<Summary data={data} holdingPeriod={2} />);
    expect(screen.getByText(/buying is ahead by \$60,000/)).toBeInTheDocument();
    expect(screen.getByText(/ahead in most simulations from year 1/)).toBeInTheDocument();
  });

  it("does not claim a break-even when buying's earlier lead is lost by the sale", () => {
    const data = [point(1, 0.4, -5000), point(2, 0.45, -2000), point(3, 0.6, 8000)];
    render(<Summary data={data} holdingPeriod={3} />);
    expect(screen.getByText(/Renting likely leads/)).toBeInTheDocument();
    expect(screen.getByText(/in some earlier years, but not at the sale/)).toBeInTheDocument();
    expect(screen.queryByText(/since year/)).toBeNull();
  });

  it("dates buying's lead from the start of the run that reaches the sale", () => {
    const data = [
      point(1, 0.4, -1000),
      point(2, 0.7, 9000),
      point(3, 0.35, -4000),
      point(4, 0.3, -9000),
    ];
    render(<Summary data={data} holdingPeriod={4} />);
    expect(screen.getByText(/ahead in most simulations since year 3/)).toBeInTheDocument();
  });

  it("adds the rent and price that would make it a 50/50 call", () => {
    const data = [point(1, 0.7, 1000), point(2, 0.65, 2000)];
    render(
      <Summary
        data={data}
        holdingPeriod={2}
        breakEven={{
          year: 2,
          currentRent: 3500,
          currentPrice: 1000000,
          monthlyRent: 4460,
          homePrice: 784000,
        }}
      />,
    );
    expect(
      screen.getByText(
        /50\/50 call at year 2 with a rent of \$4,460\/mo \(now \$3,500\) or a price of \$784,000 \(now \$1,000,000\)/,
      ),
    ).toBeInTheDocument();
  });

  it("leaves out a tie input the search could not find", () => {
    const data = [point(1, 0.7, 1000)];
    render(
      <Summary
        data={data}
        holdingPeriod={1}
        breakEven={{
          year: 1,
          currentRent: 3500,
          currentPrice: 1000000,
          monthlyRent: null,
          homePrice: 600000,
        }}
      />,
    );
    expect(screen.queryByText(/a rent of/)).toBeNull();
    expect(screen.getByText(/with a price of \$600,000/)).toBeInTheDocument();
  });

  it("reserves space for the tie line while it is still computing", () => {
    const data = [point(1, 0.7, 1000), point(2, 0.65, 2000)];
    const { rerender } = render(<Summary data={data} holdingPeriod={2} breakEven={null} />);
    expect(screen.getByTestId("break-even-pending")).toBeInTheDocument();

    rerender(
      <Summary
        data={data}
        holdingPeriod={2}
        breakEven={{
          year: 2,
          currentRent: 3500,
          currentPrice: 1000000,
          monthlyRent: 4460,
          homePrice: 784000,
        }}
      />,
    );
    expect(screen.queryByTestId("break-even-pending")).toBeNull();
    expect(screen.getByText(/50\/50 call at year 2/)).toBeInTheDocument();
  });

  it("shows an icon when one side leads, none when it's too close to call", () => {
    const close = [point(1, 0.52, 500)];
    const { container, rerender } = render(<Summary data={close} holdingPeriod={1} />);
    expect(screen.getByText("Too close to call")).toBeInTheDocument();
    expect(container.querySelector("[data-testid='verdict-icon']")).toBeNull();

    rerender(<Summary data={[point(1, 0.9, 5000)]} holdingPeriod={1} />);
    expect(container.querySelector("[data-testid='verdict-icon'] svg")).not.toBeNull();
  });

  it("states the gap in future dollars and restates it in today's", () => {
    render(<Summary data={[point(1, 0.7, 10210)]} holdingPeriod={1} />);
    expect(
      screen.getByText(/ahead by \$10,210 in year-1 dollars \(about \$10,000 in today's dollars\)/),
    ).toBeInTheDocument();
  });

  it("gives the middle half of the gap, across or on one side of zero", () => {
    const across = { ...point(1, 0.6, 20000), gapP25: -15000, gapP75: 90000 };
    const { rerender } = render(<Summary data={[across]} holdingPeriod={1} />);
    expect(
      screen.getByText(/runs from buying ahead by \$15,000 to renting ahead by \$90,000/),
    ).toBeInTheDocument();

    const buying = { ...point(1, 0.1, -50000), gapP25: -80000, gapP75: -20000 };
    rerender(<Summary data={[buying]} holdingPeriod={1} />);
    expect(screen.getByText(/runs from buying ahead by \$20,000 to \$80,000/)).toBeInTheDocument();
  });

  it("says who invests the year-1 difference in housing cost", () => {
    const data = [point(1, 0.7, 1000)];
    const { rerender } = render(
      <Summary data={data} holdingPeriod={1} monthlyCosts={{ owner: 6010, rent: 3500 }} />,
    );
    expect(
      screen.getByText(
        /owning costs \$6,010\/mo and renting \$3,500\/mo, so the renter invests the \$2,510\/mo difference/,
      ),
    ).toBeInTheDocument();

    rerender(<Summary data={data} holdingPeriod={1} monthlyCosts={{ owner: 1500, rent: 3500 }} />);
    expect(screen.getByText(/so the owner invests the \$2,000\/mo difference/)).toBeInTheDocument();
  });
});
