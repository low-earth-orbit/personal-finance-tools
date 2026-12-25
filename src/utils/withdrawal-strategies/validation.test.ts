import { describe, expect, it } from "vitest";
import { DEFAULTS } from "./presets";
import { validateWithdrawalInput } from "./validation";

describe("validateWithdrawalInput", () => {
  it("accepts the defaults in both rate modes", () => {
    expect(validateWithdrawalInput({ ...DEFAULTS })).toEqual({});
    expect(validateWithdrawalInput({ ...DEFAULTS }, "same")).toEqual({});
  });

  it("flags out-of-range and empty fields", () => {
    const errors = validateWithdrawalInput({
      ...DEFAULTS,
      equityPct: 120,
      floorPct: "" as unknown as number,
      guardStepPct: 0,
      portfolio: 500,
    });
    expect(errors.equityPct).toBe("Must be between 0 and 100");
    expect(errors.floorPct).toBe("Floor is required.");
    expect(errors.guardStepPct).toBe("Must be between 1 and 50");
    expect(errors.portfolio).toBe("Must be between 10,000 and 100,000,000");
  });

  it("requires whole years", () => {
    const errors = validateWithdrawalInput({ ...DEFAULTS, years: 30.5, guardNoCutYears: 2.5 });
    expect(errors.years).toBe("Must be a whole number");
    expect(errors.guardNoCutYears).toBe("Must be a whole number");
  });

  it("checks the starting rate only when every strategy starts at the same rate", () => {
    const input = { ...DEFAULTS, startRate: 40 };
    expect(validateWithdrawalInput(input)).toEqual({});
    expect(validateWithdrawalInput(input, "same")).toEqual({
      startRate: "Must be between 0.5 and 15",
    });
  });
});
