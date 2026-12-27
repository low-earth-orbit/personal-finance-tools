import { describe, expect, it } from "vitest";
import { DEFAULTS } from "./presets";
import { ceIsDegenerate, pickRecommendation } from "./recommendation";
import type { GlidePathInput, GlidePathResult } from "./types";

/**
 * A result whose two-number allocation scores like the constant weight unless `twoNumber` says
 * otherwise, so the simplicity rule has to choose between the constant and the glide.
 */
const result = (
  overrides: Partial<Omit<GlidePathResult, "twoNumber">> & {
    twoNumber?: Partial<GlidePathResult["twoNumber"]>;
  },
): GlidePathResult => {
  const flat = {
    flatCeIncome: 57500,
    flatDepletion: 0.035,
    flatMedianIncome: 60000,
    ...overrides,
  };
  return {
    ceIncome: 58000,
    depletion: 0.03,
    medianIncome: 61000,
    ...flat,
    twoNumber: {
      ceIncome: flat.flatCeIncome,
      depletion: flat.flatDepletion,
      medianIncome: flat.flatMedianIncome,
      ...overrides.twoNumber,
    },
  } as GlidePathResult;
};

const pick = (overrides: Parameters<typeof result>[0], input: GlidePathInput = DEFAULTS) =>
  pickRecommendation(input, result(overrides)).pick;

describe("pickRecommendation", () => {
  it("prefers the constant weight within the simplicity thresholds", () => {
    expect(pick({})).toBe("constant");
  });

  it("keeps the glide when it cuts shortfall by more than a point", () => {
    expect(pick({ flatDepletion: 0.041 })).toBe("glide");
    expect(pick({ flatDepletion: 0.04 })).toBe("constant");
    // Exactly one point, although 0.1101 - 0.01 is above 0.1001 in floating point.
    expect(pick({ depletion: 0.1001, flatDepletion: 0.1101 })).toBe("constant");
    expect(pick({ depletion: 0.1001, flatDepletion: 0.1102 })).toBe("glide");
  });

  it("puts the CE threshold at 1%", () => {
    // 58,000 vs 57,400 is a 1.05% lead; vs 57,450 it is 0.96%.
    expect(pick({ flatCeIncome: 57400 })).toBe("glide");
    expect(pick({ flatCeIncome: 57450 })).toBe("constant");
  });

  it("prefers the constant when it wins on CE and shortfall", () => {
    expect(pick({ flatCeIncome: 58100, flatDepletion: 0.02 })).toBe("constant");
  });

  it("gates on spending CE, not the bequest-sensitive welfare CE", () => {
    // Rich plans: welfare CE gaps blow up near the CRRA bound while spending CE barely moves.
    const twoNumber = { welfareCe: 850000 };
    expect(pick({ welfareCe: 900000, flatWelfareCe: 780000, twoNumber })).toBe("constant");
  });

  it("prefers the constant for a tie", () => {
    const tie = { ceIncome: 60000, flatCeIncome: 60000, depletion: 0, flatDepletion: 0 };
    expect(pick(tie)).toBe("constant");
  });

  describe("with a two-number allocation of its own", () => {
    it("prefers two numbers when they beat the constant and the glide adds little", () => {
      expect(pick({ flatCeIncome: 55000, twoNumber: { ceIncome: 57800 } })).toBe("twoNumber");
      // A shortfall lead over the constant counts too.
      const lowShortfall = { depletion: 0.03 };
      expect(pick({ flatDepletion: 0.045, twoNumber: lowShortfall })).toBe("twoNumber");
    });

    it("prefers two numbers when they alone clearly beat the constant", () => {
      // 58,100 is 1.04% above 57,500; the glide's 58,000 is 0.87% above it.
      expect(pick({ twoNumber: { ceIncome: 58100, depletion: 0.03 } })).toBe("twoNumber");
    });

    it("prefers the glide when it clearly beats two numbers on either measure", () => {
      expect(pick({ flatCeIncome: 55000, twoNumber: { ceIncome: 57000 } })).toBe("glide");
      const highShortfall = { ceIncome: 57900, depletion: 0.045 };
      expect(pick({ flatCeIncome: 55000, twoNumber: highShortfall })).toBe("glide");
    });

    it("prefers the constant when neither of the others clearly beats it", () => {
      expect(pick({ twoNumber: { ceIncome: 58050, depletion: 0.028 } })).toBe("constant");
    });

    it("prefers two numbers when only the glide clearly beats the constant", () => {
      // 58,000 is 1.05% above 57,400; 57,900 is 0.9% above it and 0.2% below the glide.
      const twoNumber = { ceIncome: 57900, depletion: 0.03 };
      expect(pick({ flatCeIncome: 57400, twoNumber })).toBe("twoNumber");
    });
  });

  it("leaves out allocations whose CE score is degenerate", () => {
    const noFloor = { ...DEFAULTS, guaranteedIncome: 0 };
    const all = { ceIncome: 10, flatCeIncome: 12, twoNumber: { ceIncome: 11 } };
    expect(pickRecommendation(noFloor, result(all))).toEqual({
      pick: null,
      tailDominated: { constant: true, twoNumber: true, glide: true },
    });
    expect(pick({ ...all, twoNumber: { ceIncome: 40000 } }, noFloor)).toBe("twoNumber");
    expect(pick({ ...all, flatCeIncome: 40000 }, noFloor)).toBe("constant");
    expect(pick({ ...all, ceIncome: 40000 }, noFloor)).toBe("glide");
  });

  it("compares a low CE normally when guaranteed income sets a real floor", () => {
    // Withdrawals far above the guaranteed income: CE near the floor is a real figure, not the
    // numerical-floor artifact.
    const input = { ...DEFAULTS, guaranteedIncome: 10000 };
    const rich = { medianIncome: 300000, flatMedianIncome: 300000 };
    expect(
      pickRecommendation(input, result({ ...rich, ceIncome: 12000, flatCeIncome: 11900 })),
    ).toEqual({
      pick: "constant",
      tailDominated: { constant: false, twoNumber: false, glide: false },
    });
  });
});

describe("ceIsDegenerate", () => {
  it("flags CE below max($1,000, 5% of median income) without guaranteed income", () => {
    expect(ceIsDegenerate(2999, 60000, 0)).toBe(true);
    expect(ceIsDegenerate(3001, 60000, 0)).toBe(false);
    expect(ceIsDegenerate(999, 10000, 0)).toBe(true);
  });

  it("never flags a plan with a real guaranteed income", () => {
    expect(ceIsDegenerate(2999, 60000, 20000)).toBe(false);
    expect(ceIsDegenerate(12000, 300000, 10000)).toBe(false);
    expect(ceIsDegenerate(999, 60000, 999)).toBe(true);
  });
});
