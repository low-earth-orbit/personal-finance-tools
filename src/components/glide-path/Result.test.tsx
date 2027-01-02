import { describe, expect, it, vi } from "vitest";
import { fireEvent, renderWithMantine, screen } from "@/test-utils";
import Result from "./Result";
import { DEFAULTS } from "@/utils/glide-path/presets";
import type { GlidePathResult } from "@/utils/glide-path/types";

/**
 * A coherent default result; override fields (and individual params) per test. The two-number
 * allocation repeats the constant weight unless a test gives it weights of its own.
 */
type ResultOverrides = Partial<Omit<GlidePathResult, "params" | "twoNumber">> & {
  params?: Partial<GlidePathResult["params"]>;
  twoNumber?: Partial<GlidePathResult["twoNumber"]>;
};
function makeResult(o: ResultOverrides = {}): GlidePathResult {
  const params = {
    accumYears: 40,
    retireYears: 30,
    guaranteed: 20000,
    guaranteedDelay: 0,
    bequestWeight: 0,
    maxLeverage: 1,
    retirementMaxLeverage: 1,
    borrowCost: 2,
    gamma: 3,
    interval: 5,
    returnMode: "forward-block" as const,
    stockVr: null,
    bondVr: null,
    withdrawalRate: 4,
    floorPct: 0,
    ceilingPct: 0,
    ...o.params,
  };
  const base: Omit<GlidePathResult, "twoNumber"> = {
    schedule: [
      {
        step: 0,
        yearStart: 0,
        yearEnd: 39,
        ageStart: 25,
        phase: "accum",
        equityPct: 80,
      },
      {
        step: 1,
        yearStart: 40,
        yearEnd: 69,
        ageStart: 65,
        phase: "retire",
        equityPct: 50,
      },
    ],
    equityByYear: Array.from({ length: 70 }, (_, i) => (i < 40 ? 0.8 : 0.5)),
    accumDir: "Falling",
    retireDir: "Rising",
    tentPct: 50,
    tentAge: 66,
    ceIncome: 50000,
    flatEquityPct: 60,
    flatCeIncome: 49000,
    depletion: 0.05,
    flatDepletion: 0.055,
    medianIncome: 58000,
    badCaseIncome: 36000,
    flatMedianIncome: 57000,
    flatBadCaseIncome: 35000,
    medianRetirementBalance: 1200000,
    flatMedianRetirementBalance: 1100000,
    welfareCe: null,
    flatWelfareCe: null,
    medianBequest: 750000,
    flatMedianBequest: 640000,
    ...o,
    params,
  };
  return {
    ...base,
    twoNumber: {
      workingPct: base.flatEquityPct,
      retirementPct: base.flatEquityPct,
      ceIncome: base.flatCeIncome,
      welfareCe: base.flatWelfareCe,
      medianBequest: base.flatMedianBequest,
      medianIncome: base.flatMedianIncome,
      badCaseIncome: base.flatBadCaseIncome,
      depletion: base.flatDepletion,
      medianRetirementBalance: base.flatMedianRetirementBalance,
      ...o.twoNumber,
    },
  };
}

function renderResult(result: GlidePathResult | null, extra = {}) {
  return renderWithMantine(
    <Result
      input={{ ...DEFAULTS }}
      result={result}
      computing={false}
      hasErrors={false}
      {...extra}
    />,
  );
}

// The tail-dominated CE guard only applies without guaranteed income (the web form requires
// $10,000, so this is the direct-engine case).
const NO_GUARANTEED_INCOME = { input: { ...DEFAULTS, guaranteedIncome: 0 } };

describe("glide-path Result", () => {
  it("shows a low CE as a figure when guaranteed income sets a real floor", () => {
    renderResult(makeResult({ ceIncome: 95, flatCeIncome: 444 }));

    expect(screen.queryByText(/Tail-dominated/i)).toBeNull();
    expect(screen.queryByText(/Comparison inconclusive/i)).toBeNull();
  });

  it("describes the tent as the low within 15 years of retirement", () => {
    renderResult(makeResult({ ceIncome: 60000, flatCeIncome: 50000, tentPct: 45, tentAge: 61 }));

    expect(screen.getByText(/Within 15 years of retirement \(age 65\)/)).toHaveTextContent(
      "Within 15 years of retirement (age 65), the equity weight is lowest at 45%, around age 61.",
    );
  });

  it("shows the balance and first withdrawal of the preferred allocation", () => {
    // Constant preferred: its own balance, not the glide path's.
    const { unmount } = renderResult(makeResult({ flatCeIncome: 49600 }));
    expect(screen.getByText(/Median balance at retirement ≈ \$1,100,000/)).toHaveTextContent(
      "First-year withdrawal at 4% ≈ $44,000",
    );
    expect(screen.queryByText(/\$1,200,000/)).toBeNull();
    unmount();

    renderResult(makeResult({ ceIncome: 60000, flatCeIncome: 50000 }));
    expect(screen.getByText(/Median balance at retirement ≈ \$1,200,000/)).toBeInTheDocument();
    expect(screen.queryByText(/\$1,100,000/)).toBeNull();
  });

  it("shows each option's balance when neither is preferred", () => {
    renderResult(makeResult({ depletion: 0.25, flatDepletion: 0.25 }));

    expect(screen.queryByText(/preferred allocation/i)).toBeNull();
    expect(screen.getByText(/Median balance at retirement ≈ \$1,200,000/)).toBeInTheDocument();
    expect(screen.getByText(/Median balance at retirement ≈ \$1,100,000/)).toBeInTheDocument();
  });

  it("shows one allocation when the optimized glide path is the constant weight", () => {
    const same = {
      equityByYear: Array.from({ length: 70 }, () => 1),
      flatEquityPct: 100,
      flatCeIncome: 50000,
      flatDepletion: 0.05,
    };
    const { unmount } = renderResult(makeResult(same));
    expect(screen.getByText("Constant 100% equity")).toBeInTheDocument();
    expect(screen.queryByText(/Alternative/)).toBeNull();
    expect(
      screen.getByText(
        /The best two-number allocation and the optimized glide path are this same allocation\./,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Best two numbers/)).toBeNull();
    unmount();

    // High shortfall shows the options without a preference: still only one card.
    renderResult(makeResult({ ...same, depletion: 0.4, flatDepletion: 0.4 }));
    expect(screen.queryByText(/preferred allocation/i)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Optimized glide path" })).toBeNull();
    expect(screen.getAllByRole("heading", { name: "Constant 100% equity" })).toHaveLength(1);
  });

  describe("two-number allocation", () => {
    const twoNumber = {
      workingPct: 100,
      retirementPct: 55,
      ceIncome: 52000,
      medianIncome: 59000,
      badCaseIncome: 34000,
      depletion: 0.052,
      medianRetirementBalance: 1300000,
      medianBequest: 700000,
    };

    it("leads when it beats the constant and the glide adds little", () => {
      renderResult(makeResult({ ceIncome: 52200, twoNumber }));

      expect(
        screen.getByRole("heading", { name: "100% equity until 65, then 55%" }),
      ).toBeInTheDocument();
      expect(screen.getByText(/while working, then/)).toHaveTextContent(
        "Hold 100% stocks / 0% bonds while working, then 55% stocks / 45% bonds from 65",
      );
      expect(screen.getByText(/Median balance at retirement/)).toHaveTextContent(
        "Median balance at retirement ≈ $1,300,000 · First-year withdrawal at 4% ≈ $52,000",
      );
      for (const figure of ["$52,000/yr", "$59,000/yr", "$34,000/yr", "5.2%", "$700,000"]) {
        expect(screen.getByText(figure)).toBeInTheDocument();
      }
      expect(screen.getByText(/The model prefers the two-number allocation/)).toHaveTextContent(
        "one weight for life is clearly worse than the best alternative (more than 1% less CE income or 2 points more shortfall), and a more detailed path is not clearly better",
      );
      expect(screen.getByText("Alternative — Optimized glide path")).toBeInTheDocument();
      expect(screen.getByText("Alternative — Constant 60% equity")).toBeInTheDocument();
      expect(screen.getByText("Best two numbers: 100%, then 55%")).toBeInTheDocument();
    });

    it("is an alternative when the glide or the constant leads", () => {
      const title = "Alternative — 100% equity until 65, then 55%";
      const glide = renderResult(makeResult({ ceIncome: 60000, twoNumber }));
      expect(screen.getByRole("heading", { name: "Optimized glide path" })).toBeInTheDocument();
      expect(screen.getByText(title)).toBeInTheDocument();
      glide.unmount();

      renderResult(makeResult({ flatCeIncome: 51900, ceIncome: 52200, twoNumber }));
      expect(screen.getByRole("heading", { name: "Constant 60% equity" })).toBeInTheDocument();
      expect(screen.getByText(title)).toBeInTheDocument();
    });

    it("is shown once when the glide path is the same two weights", () => {
      // The default glide holds 80% for 40 years, then 50%.
      const same = { ...twoNumber, workingPct: 80, retirementPct: 50 };
      renderResult(makeResult({ ceIncome: 52000, depletion: 0.052, twoNumber: same }));

      expect(
        screen.getByRole("heading", { name: "80% equity until 65, then 50%" }),
      ).toBeInTheDocument();
      expect(screen.queryByText("Alternative — Optimized glide path")).toBeNull();
      expect(
        screen.getByText(/The optimized glide path is this same allocation\./),
      ).toBeInTheDocument();
    });

    it("gives a true reason when only the glide clearly beats the constant", () => {
      // The pair is 0.7% above the constant, the glide 1.03%.
      const close = { ...twoNumber, ceIncome: 48591, depletion: 0.0948 };
      const flat = { flatCeIncome: 48262, flatDepletion: 0.0936 };
      renderResult(makeResult({ ...flat, ceIncome: 48761, depletion: 0.0929, twoNumber: close }));

      expect(screen.getByText(/The model prefers the two-number allocation/)).toHaveTextContent(
        "one weight for life is clearly worse than the best alternative",
      );
    });

    it("leads with the constant when the glide equals it and the pair is only partly better", () => {
      // The pair wins on CE income and loses on shortfall, so the rule lands on the glide.
      const mixed = { ...twoNumber, ceIncome: 51000, depletion: 0.075 };
      renderResult(
        makeResult({
          equityByYear: Array.from({ length: 70 }, () => 0.6),
          ceIncome: 50000,
          flatCeIncome: 50000,
          depletion: 0.05,
          flatDepletion: 0.05,
          twoNumber: mixed,
        }),
      );

      expect(screen.getByRole("heading", { name: "Constant 60% equity" })).toBeInTheDocument();
      expect(screen.queryByText("Alternative — Constant 60% equity")).toBeNull();
      expect(
        screen.getByText(/The optimized glide path is this same allocation\./),
      ).toBeInTheDocument();
      expect(screen.queryByText(/nothing more detailed is clearly better/)).toBeNull();
    });

    it("is accounted for when it equals the constant and the glide leads", () => {
      const same = { ...twoNumber, workingPct: 60, retirementPct: 60, ceIncome: 50000 };
      renderResult(makeResult({ ceIncome: 60000, twoNumber: same }));

      expect(screen.getByRole("heading", { name: "Optimized glide path" })).toBeInTheDocument();
      expect(screen.getByText("Alternative — Constant 60% equity")).toBeInTheDocument();
      expect(
        screen.getByText("The best two-number allocation is this same allocation."),
      ).toBeInTheDocument();
    });

    it("gets a full card when shortfall is too high to prefer any", () => {
      const high = { depletion: 0.3, flatDepletion: 0.3 };
      renderResult(makeResult({ ...high, twoNumber: { ...twoNumber, depletion: 0.3 } }));

      expect(screen.queryByText(/preferred allocation/i)).toBeNull();
      expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
        "Optimized glide path",
        "100% equity until 65, then 55%",
        "Constant 60% equity",
      ]);
    });
  });

  it("prefers the constant allocation when CE income is within 1%", () => {
    renderResult(makeResult({ flatCeIncome: 49600 }));
    expect(screen.getByText(/preferred allocation/i)).toBeInTheDocument();
    expect(screen.getByText(/The model prefers the constant allocation/i)).toHaveTextContent(
      "within 1% on CE income and 2 points on shortfall",
    );
  });

  it("reports comparable outcomes for both allocation options", () => {
    renderResult(
      makeResult({
        ceIncome: 55000,
        flatCeIncome: 47000,
        depletion: 0.08,
        flatDepletion: 0.12,
      }),
    );
    expect(screen.getAllByText(/Optimized glide path/i)).not.toHaveLength(0);
    expect(screen.getAllByText(/Constant 60% equity/i)).not.toHaveLength(0);
    expect(screen.getByText("$55,000/yr")).toBeInTheDocument();
    expect(screen.getByText("$47,000/yr")).toBeInTheDocument();
    expect(screen.getByText("8.0%")).toBeInTheDocument();
    expect(screen.getByText("12.0%")).toBeInTheDocument();
    for (const income of ["$58,000/yr", "$36,000/yr", "$57,000/yr", "$35,000/yr"]) {
      expect(screen.getByText(income)).toBeInTheDocument();
    }
  });

  it("matches slope badge icons to the actual glide-path shape", () => {
    const { container } = renderResult(makeResult({ accumDir: "Rising", retireDir: "Falling" }));

    expect(container.querySelectorAll(".tabler-icon-trending-up")).toHaveLength(1);
    expect(container.querySelectorAll(".tabler-icon-trending-down")).toHaveLength(1);
  });

  it("uses a horizontal icon for flat slopes and no icon for n/a", () => {
    const { container } = renderResult(makeResult({ accumDir: "Flat", retireDir: "n/a" }));

    expect(container.querySelectorAll(".tabler-icon-minus")).toHaveLength(1);
    expect(
      container.querySelectorAll(".tabler-icon-trending-up, .tabler-icon-trending-down"),
    ).toHaveLength(0);
  });

  it("prefers the glide when the constant adds more than 2 points of shortfall", () => {
    renderResult(
      makeResult({
        ceIncome: 60000,
        flatCeIncome: 59500,
        depletion: 0.1,
        flatDepletion: 0.121,
      }),
    );
    expect(screen.getByText(/preferred allocation/i)).toBeInTheDocument();
    expect(screen.getByText(/The model prefers the glide path/i)).toBeInTheDocument();
  });

  it("prefers the constant when shortfall is within 2 points", () => {
    renderResult(
      makeResult({
        ceIncome: 60000,
        flatCeIncome: 59500,
        depletion: 0.1,
        flatDepletion: 0.119,
      }),
    );
    expect(screen.getByText(/preferred allocation/i)).toBeInTheDocument();
    expect(screen.getByText(/The model prefers the constant allocation/i)).toBeInTheDocument();
  });

  it("prefers the constant when it wins all comparable outcomes", () => {
    renderResult(
      makeResult({
        ceIncome: 50000,
        flatCeIncome: 51000,
        depletion: 0.12,
        flatDepletion: 0.1,
      }),
    );
    expect(screen.getByText(/preferred allocation/i)).toBeInTheDocument();
    expect(screen.getByText(/The model prefers the constant allocation/i)).toBeInTheDocument();
  });

  it("prefers the glide path when the constant trails every threshold", () => {
    renderResult(
      makeResult({
        ceIncome: 60000,
        flatCeIncome: 50000,
        depletion: 0.1,
        flatDepletion: 0.16,
      }),
    );
    expect(screen.getByText(/preferred allocation/i)).toBeInTheDocument();
    expect(
      screen.getByText(
        /The model prefers the glide path because each simpler allocation is clearly worse than a more detailed one \(more than 1% less CE income or 2 points more shortfall\)/i,
      ),
    ).toBeInTheDocument();
  });

  it("shows no slack or over-funded guidance when shortfall is low", () => {
    renderResult(makeResult({ ceIncome: 60000, depletion: 0, flatDepletion: 0 }));

    expect(screen.queryByText(/Low shortfall|over-funded|higher spending/i)).toBeNull();
    expect(screen.getByText(/preferred allocation/i)).toBeInTheDocument();
  });

  it("warns when the recommended shortfall is at least 15%", () => {
    renderResult(
      makeResult({ ceIncome: 60000, flatCeIncome: 50000, depletion: 0.15, flatDepletion: 0.2 }),
    );

    const warning = screen.getByText(/High shortfall in this scenario/i);
    const glide = screen.getByRole("heading", { name: "Optimized glide path" });

    expect(screen.getByText(/In 15% or more of simulated retirements/i)).toHaveTextContent(
      /lower withdrawal rate, a larger maximum spending cut or a later retirement reduces this/i,
    );
    expect(screen.queryByText(/preferred allocation/i)).toBeNull();
    expect(screen.queryByText(/Alternative —/i)).toBeNull();
    expect(screen.getByRole("heading", { name: "Constant 60% equity" })).toBeInTheDocument();
    expect(warning.compareDocumentPosition(glide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("does not warn just below 15% shortfall", () => {
    renderResult(
      makeResult({ ceIncome: 60000, flatCeIncome: 50000, depletion: 0.149, flatDepletion: 0.2 }),
    );

    expect(screen.queryByText(/High shortfall in this scenario/i)).toBeNull();
    expect(screen.getByText(/preferred allocation/i)).toBeInTheDocument();
  });

  it("says when a few simulations that run out pull CE income down", () => {
    const rich = { medianIncome: 260000, ceIncome: 93000, flatCeIncome: 80000 };
    const { unmount } = renderResult(makeResult(rich));
    expect(screen.getByText("pulled down by the few simulations that run out")).toBeInTheDocument();
    unmount();

    const none = renderResult(makeResult({ ...rich, depletion: 0 }));
    expect(screen.queryByText(/pulled down by/)).toBeNull();
    none.unmount();

    // Most simulations run out: they are not "few".
    renderResult(makeResult({ ...rich, depletion: 0.876, flatDepletion: 0.9 }));
    expect(screen.queryByText(/the few simulations/)).toBeNull();
    expect(screen.getAllByText("pulled down by the simulations that run out")).not.toHaveLength(0);
  });

  describe("when guaranteed income starts after retirement", () => {
    // The glide withdraws $12,000 in the first year (below guaranteed income), the constant $80,000.
    const low = { ceIncome: 15000, flatCeIncome: 14000, medianIncome: 36000 };
    const balances = { medianRetirementBalance: 300000, flatMedianRetirementBalance: 2000000 };
    const params = { guaranteed: 40000, guaranteedDelay: 15 };
    const early = "pulled down by the years before guaranteed income starts";
    const neutral = "pulled down by the lowest-income years";

    it("names the early years only for an option that withdraws less than it", () => {
      // High shortfall shows both options as full cards.
      const short = { depletion: 0.3, flatDepletion: 0.3 };
      renderResult(makeResult({ ...low, ...balances, ...short, params }));
      expect(screen.getAllByText(early)).toHaveLength(1);
      expect(screen.getAllByText(neutral)).toHaveLength(1);
      expect(screen.queryByText(/simulations that run out/)).toBeNull();
    });

    it("says nothing about them when CE income is near the median or there is no wait", () => {
      const near = renderResult(makeResult({ ...low, ...balances, ceIncome: 33000, params }));
      expect(screen.queryByText(/pulled down by/)).toBeNull();
      near.unmount();

      renderResult(makeResult({ ...low, ...balances, params: { ...params, guaranteedDelay: 0 } }));
      expect(screen.queryByText(early)).toBeNull();
      expect(screen.getByText("pulled down by the few simulations that run out")).toBeVisible();
    });
  });

  it("explains a sharp drop at retirement", () => {
    const { unmount } = renderResult(makeResult());
    expect(screen.getByText("Why the drop at 65:")).toBeInTheDocument();
    unmount();

    const base = makeResult();
    const [accum, retire] = base.schedule;
    renderResult({ ...base, schedule: [accum, { ...retire, equityPct: accum.equityPct - 10 }] });
    expect(screen.queryByText(/Why the drop/)).toBeNull();
  });

  it("uses inline warning icons instead of planner-style alerts", () => {
    const { container } = renderResult(
      makeResult({
        ceIncome: 95,
        flatCeIncome: 50000,
        depletion: 0.55,
        flatDepletion: 0.08,
      }),
      NO_GUARANTEED_INCOME,
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(container.querySelectorAll(".tabler-icon-alert-triangle")).toHaveLength(2);
    expect(screen.getAllByText(/Tail-dominated/i)).not.toHaveLength(0);
  });

  it("prefers the constant when only the glide path CE is tail-dominated", () => {
    renderResult(makeResult({ ceIncome: 95, flatCeIncome: 50000 }), NO_GUARANTEED_INCOME);

    expect(screen.getByText(/preferred allocation/i)).toBeInTheDocument();
    expect(
      screen.getByText(/CE income is tail-dominated for the optimized glide path/i),
    ).toHaveTextContent(/The model prefers the constant allocation/);
    expect(screen.queryByText(/Comparison inconclusive/i)).toBeNull();
  });

  it("prefers the glide path when only the constant CE is tail-dominated", () => {
    renderResult(makeResult({ ceIncome: 50000, flatCeIncome: 444 }), NO_GUARANTEED_INCOME);

    expect(screen.getByText(/preferred allocation/i)).toBeInTheDocument();
    expect(
      screen.getByText(/CE income is tail-dominated for the best constant allocation/i),
    ).toHaveTextContent(/The model prefers the glide path/);
    expect(screen.queryByText(/Comparison inconclusive/i)).toBeNull();
  });

  it("shows an inconclusive comparison when both CE scores are tail-dominated", () => {
    renderResult(makeResult({ ceIncome: 95, flatCeIncome: 444 }), NO_GUARANTEED_INCOME);

    expect(screen.getByText(/Comparison inconclusive/i)).toBeInTheDocument();
    expect(screen.getByText(/cannot reliably distinguish these allocations/i)).toBeInTheDocument();
    expect(screen.queryByText(/preferred allocation/i)).toBeNull();
    expect(screen.getAllByText("Optimized glide path")).not.toHaveLength(0);
    expect(screen.getAllByText("Constant 60% equity")).not.toHaveLength(0);
  });

  it("shows median money left at the end for both options", () => {
    renderResult(makeResult());
    expect(screen.getByText("Money left at end")).toBeInTheDocument();
    expect(screen.getByText("$640,000")).toBeInTheDocument();
    expect(screen.getByText("$750,000")).toBeInTheDocument();
  });

  it("shows welfare CE with a bequest weight but gates on spending CE", () => {
    renderResult(
      makeResult({
        ceIncome: 50000,
        flatCeIncome: 50000,
        welfareCe: 54000,
        flatWelfareCe: 51000,
        depletion: 0.05,
        flatDepletion: 0.05,
        params: { bequestWeight: 0.25 },
      }),
    );
    expect(screen.queryByText(/The model prefers the glide path/i)).toBeNull();
    expect(screen.getByText(/\$51,000\/yr including what you leave/)).toBeInTheDocument();
  });

  it("does not show welfare CE without a bequest weight", () => {
    renderResult(makeResult({ welfareCe: 50000, flatWelfareCe: 49000 }));
    expect(screen.queryByText(/including what you leave/)).toBeNull();
  });

  it("renders an error state when the worker fails", () => {
    renderResult(null, { error: true });
    expect(screen.getByText(/Couldn't compute/i)).toBeInTheDocument();
  });

  it("offers an opt-in re-roll control that recomputes with a new seed", () => {
    const onReroll = vi.fn();
    renderResult(makeResult(), { onReroll });
    fireEvent.click(screen.getByRole("button", { name: /another simulation sample/i }));
    expect(onReroll).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Optional stability check/i)).toBeInTheDocument();
  });

  it("labels the alternative sample after re-rolling", () => {
    renderResult(makeResult(), { onReroll: () => {}, seed: 2 });
    expect(screen.getByText(/simulation sample #3/i)).toBeInTheDocument();
  });

  it("omits the re-roll control when no handler is provided", () => {
    renderResult(makeResult());
    expect(screen.queryByRole("button", { name: /another simulation sample/i })).toBeNull();
  });

  it("shows the empty state before generating", () => {
    renderResult(null);
    expect(screen.getByText(/Ready to optimize/i)).toBeInTheDocument();
  });

  it("shows the loading state while computing", () => {
    renderResult(null, { computing: true });
    expect(screen.getByText(/Running the optimizer/i)).toBeInTheDocument();
  });

  it("keeps existing results visible while updating", () => {
    renderResult(makeResult(), {
      computing: true,
      updating: true,
      onReroll: () => {},
    });
    expect(screen.getByText(/Updating allocation paths/i)).toBeInTheDocument();
    expect(screen.getByText(/preferred allocation/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /another simulation sample/i })).toBeDisabled();
  });

  it("keeps existing results visible after inputs change and prompts generation", () => {
    renderResult(makeResult(), { stale: true, onReroll: () => {} });
    expect(screen.getByText(/Inputs changed.*Generate allocation paths/i)).toBeInTheDocument();
    expect(screen.getByText(/preferred allocation/i)).toBeInTheDocument();
    // The outdated result is dimmed; the notice above it is not.
    expect(screen.getByText(/preferred allocation/i).closest("[data-stale]")).toHaveStyle({
      opacity: "0.55",
    });
    expect(screen.getByText(/Inputs changed/i).closest("[data-stale]")).toBeNull();
    expect(screen.queryByText(/Updating allocation paths/i)).toBeNull();
    expect(screen.getByRole("button", { name: /another simulation sample/i })).toBeDisabled();
  });

  it("prompts users to fix invalid changed inputs before generating", () => {
    renderResult(makeResult(), { stale: true, hasErrors: true });
    expect(
      screen.getByText(/fix the highlighted fields, then generate again/i),
    ).toBeInTheDocument();
  });
});
