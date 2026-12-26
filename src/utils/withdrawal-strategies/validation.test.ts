import { describe, expect, it } from "vitest";
import { DEFAULTS } from "./presets";
import { fieldValue, validateWithdrawalInput } from "./validation";

describe("validateWithdrawalInput", () => {
  it("accepts the defaults in every rate mode", () => {
    expect(validateWithdrawalInput({ ...DEFAULTS })).toEqual({});
    expect(validateWithdrawalInput({ ...DEFAULTS }, "incomeSafe")).toEqual({});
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
    expect(validateWithdrawalInput({ ...DEFAULTS, maxCutPct: 2 }).maxCutPct).toBe(
      "Must be between 5 and 90",
    );
  });

  it("requires whole years", () => {
    const errors = validateWithdrawalInput({ ...DEFAULTS, years: 30.5, guardNoCutYears: 2.5 });
    expect(errors.years).toBe("Must be a whole number");
    expect(errors.guardNoCutYears).toBe("Must be a whole number");
  });

  it("checks the correlation and VR(10) inputs only in the simulated model", () => {
    const input = { ...DEFAULTS, correlation: 0.95, stockVr: "" as unknown as number, bondVr: 4 };
    expect(validateWithdrawalInput(input, "safe", "simulated")).toEqual({
      correlation: "Must be between -0.9 and 0.9",
      stockVr: "Stock VR(10) is required.",
      bondVr: "Must be between 0.5 and 3",
    });
    expect(validateWithdrawalInput(input, "safe", "historical")).toEqual({});
  });

  it("checks the starting rate only when every strategy starts at the same rate", () => {
    const input = { ...DEFAULTS, startRate: 40 };
    expect(validateWithdrawalInput(input)).toEqual({});
    expect(validateWithdrawalInput(input, "same")).toEqual({
      startRate: "Must be between 0.5 and 15",
    });
  });
});

describe("fieldValue", () => {
  it("keeps what is still being typed as text, so a minus sign survives", () => {
    for (const typing of ["", "-", "-0", "-0.", "-0.0", "-."]) {
      expect(fieldValue(typing)).toBe(typing);
    }
    expect(fieldValue(-0)).toBe("-0");
  });

  it("stores a finished number as a number", () => {
    expect(fieldValue("-0.25")).toBe(-0.25);
    expect(fieldValue("0.05")).toBe(0.05);
    expect(fieldValue("-.5")).toBe(-0.5);
    expect(fieldValue(4)).toBe(4);
    expect(fieldValue(0)).toBe(0);
  });
});
