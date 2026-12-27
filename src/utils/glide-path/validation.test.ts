import { describe, expect, it } from "vitest";
import { DEFAULTS } from "./presets";
import { FIELD_CONSTRAINTS, validateGlidePathInput } from "./validation";
import type { GlidePathInput } from "./types";
import { DEFAULTS as SWR_DEFAULTS } from "@/utils/swr/presets";
import { FIELD_CONSTRAINTS as SWR_CONSTRAINTS } from "@/utils/swr/validation";
import { FIELD_CONSTRAINTS as WITHDRAWAL_CONSTRAINTS } from "@/utils/withdrawal-strategies/validation";

const base = (o: Partial<GlidePathInput> = {}): GlidePathInput => ({
  ...DEFAULTS,
  ...o,
});

describe("validateGlidePathInput", () => {
  it("uses the shared baseline model defaults", () => {
    expect(DEFAULTS).toMatchObject({
      startAge: 25,
      startSavings: 0,
      annualContribution: 10000,
      withdrawalRate: 4,
      floorPct: 0,
      ceilingPct: 0,
      gamma: 4,
      beta: 0.98,
      borrowCost: 2,
    });
  });

  it("accepts the defaults", () => {
    expect(validateGlidePathInput(base())).toEqual({});
  });

  it("flags a retirement age that is not after the start age", () => {
    const errors = validateGlidePathInput(base({ startAge: 60, retirementAge: 60 }));
    expect(errors.retirementAge).toMatch(/must be after your start age/i);
  });

  it("flags a planning age that is not after retirement", () => {
    const errors = validateGlidePathInput(base({ planningAge: 65 }));
    expect(errors.planningAge).toMatch(/must be after retirement/i);
  });

  it("requires at least $10,000 of guaranteed income", () => {
    expect(validateGlidePathInput(base({ guaranteedIncome: 9_999 })).guaranteedIncome).toBeTruthy();
    expect(validateGlidePathInput(base({ guaranteedIncome: 10_000 })).guaranteedIncome).toBe(
      undefined,
    );
  });

  it("flags an out-of-range field", () => {
    const errors = validateGlidePathInput(base({ guaranteedIncome: -1 }));
    expect(errors.guaranteedIncome).toBeTruthy();
  });

  it("needs savings to withdraw from", () => {
    const errors = validateGlidePathInput(base({ startSavings: 0, annualContribution: 0 }));
    expect(errors.annualContribution).toMatch(/current savings or annual savings above \$0/i);
    expect(validateGlidePathInput(base({ startSavings: 1000, annualContribution: 0 }))).toEqual({});
  });

  it("limits the withdrawal rate to 3% through 10%", () => {
    expect(validateGlidePathInput(base({ withdrawalRate: 3 }))).toEqual({});
    expect(validateGlidePathInput(base({ withdrawalRate: 2.9 })).withdrawalRate).toBeTruthy();
    expect(validateGlidePathInput(base({ withdrawalRate: 12 })).withdrawalRate).toBeTruthy();
    expect(
      validateGlidePathInput(base({ withdrawalRate: Number.NaN })).withdrawalRate,
    ).toBeTruthy();
  });

  it("shares the withdrawal-strategies limits on spending cuts and raises", () => {
    for (const key of ["floorPct", "ceilingPct"] as const) {
      const { min, max } = WITHDRAWAL_CONSTRAINTS[key];
      expect(FIELD_CONSTRAINTS[key]).toMatchObject({ min, max });
      expect(validateGlidePathInput(base({ [key]: max }))).toEqual({});
      expect(validateGlidePathInput(base({ [key]: max + 1 }))[key]).toBeTruthy();
      expect(validateGlidePathInput(base({ [key]: -1 }))[key]).toBeTruthy();
    }
  });

  it("shares the SWR tool's VR(10) inputs, which history replaces", () => {
    for (const key of ["stockVr", "bondVr"] as const) {
      const { min, max } = SWR_CONSTRAINTS[key];
      expect(DEFAULTS[key]).toBe(SWR_DEFAULTS[key]);
      expect(FIELD_CONSTRAINTS[key]).toEqual(SWR_CONSTRAINTS[key]);
      expect(validateGlidePathInput(base({ [key]: min }))).toEqual({});
      expect(validateGlidePathInput(base({ [key]: max + 0.1 }))[key]).toBeTruthy();
      expect(validateGlidePathInput(base({ [key]: "" as unknown as number }))[key]).toMatch(
        /VR\(10\) is required/,
      );
      expect(validateGlidePathInput(base({ [key]: max + 0.1 }), "forward-block")).toEqual({});
    }
  });

  it("requires guaranteed income to start before the plan ends", () => {
    const errors = validateGlidePathInput(base({ guaranteedStartAge: 95 }));
    expect(errors.guaranteedStartAge).toMatch(/before your plan-until age/i);
  });

  it("limits the bequest weight to the strong preset", () => {
    expect(validateGlidePathInput(base({ bequestWeight: 0.5 }))).toEqual({});
    expect(validateGlidePathInput(base({ bequestWeight: 0.6 })).bequestWeight).toBeTruthy();
  });

  it("limits the glide-step interval to one through ten years", () => {
    expect(validateGlidePathInput(base({ interval: 1 }))).toEqual({});
    expect(validateGlidePathInput(base({ interval: 10 }))).toEqual({});
    expect(validateGlidePathInput(base({ interval: 11 })).interval).toBeTruthy();
    expect(validateGlidePathInput(base({ interval: 2.5 })).interval).toMatch(/whole number/i);
  });

  it("requires whole-year ages", () => {
    for (const key of ["startAge", "retirementAge", "planningAge", "guaranteedStartAge"] as const) {
      const value = base()[key] + 0.5;
      expect(validateGlidePathInput(base({ [key]: value }))[key]).toMatch(/whole number/i);
    }
  });

  it("ignores an invalid borrow cost while max equity needs no borrowing", () => {
    expect(
      validateGlidePathInput(base({ maxEquityPct: 100, borrowCost: Number.NaN })).borrowCost,
    ).toBeUndefined();
    expect(
      validateGlidePathInput(base({ maxEquityPct: 150, borrowCost: 12 })).borrowCost,
    ).toBeTruthy();
  });
});
