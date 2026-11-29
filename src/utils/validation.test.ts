import { describe, test, expect } from "vitest";
import { DEFAULTS } from "./presets";
import { validateUserInput } from "./validation";

describe("mortgage validation", () => {
  test("accepts the default conventional mortgage assumptions", () => {
    expect(validateUserInput(DEFAULTS)).toEqual({});
  });

  test("caps the expected investment return at 10%", () => {
    expect(validateUserInput({ ...DEFAULTS, investmentReturnRate: 10 }).investmentReturnRate).toBe(
      undefined,
    );
    expect(
      validateUserInput({ ...DEFAULTS, investmentReturnRate: 10.5 }).investmentReturnRate,
    ).toBeTruthy();
  });

  test("allows insured mortgages down to the price-based minimum", () => {
    // $1M: 5% of $500k + 10% of $500k = 7.5%.
    expect(validateUserInput({ ...DEFAULTS, downPaymentPercentage: 7.5 })).toEqual({});
    expect(validateUserInput({ ...DEFAULTS, downPaymentPercentage: 7 }).downPaymentPercentage).toBe(
      "Minimum is 7.5% at this price",
    );
    expect(
      validateUserInput({ ...DEFAULTS, initialHomePrice: 450_000, downPaymentPercentage: 5 }),
    ).toEqual({});
  });

  test("requires 20% down from $1.5M, and never less than 5%", () => {
    expect(
      validateUserInput({ ...DEFAULTS, initialHomePrice: 1_500_000, downPaymentPercentage: 15 })
        .downPaymentPercentage,
    ).toBe("Minimum is 20% at this price");
    expect(validateUserInput({ ...DEFAULTS, downPaymentPercentage: 4 }).downPaymentPercentage).toBe(
      "Must be between 5 and 100",
    );
  });

  test("allows a 30-year amortization but no longer", () => {
    expect(validateUserInput({ ...DEFAULTS, amortization: 30 })).toEqual({});
    expect(validateUserInput({ ...DEFAULTS, amortization: 35 }).amortization).toBe(
      "Must be between 5 and 30",
    );
  });
});

describe("whole-year and rate fields", () => {
  test("rejects a fractional holding period or amortization", () => {
    expect(validateUserInput({ ...DEFAULTS, holdingPeriod: 12.5 }).holdingPeriod).toBe(
      "Must be a whole number of years",
    );
    expect(validateUserInput({ ...DEFAULTS, amortization: 22.5 }).amortization).toBeTruthy();
    expect(validateUserInput({ ...DEFAULTS, holdingPeriod: 12 }).holdingPeriod).toBeUndefined();
  });

  test("rejects negative mortgage rates, which the engine can't use", () => {
    expect(
      validateUserInput({ ...DEFAULTS, annualMortgageInterestRate: -1 }).annualMortgageInterestRate,
    ).toBeTruthy();
    expect(validateUserInput({ ...DEFAULTS, renewalMortgageRate: -1 }).renewalMortgageRate).toBe(
      "Must be between 0 and 20",
    );
  });

  test("ignores the mortgage fields when buying with cash", () => {
    const cash = {
      ...DEFAULTS,
      downPaymentPercentage: 100,
      renewalMortgageRate: "" as unknown as number,
      amortization: 22.5,
    };
    expect(validateUserInput(cash)).toEqual({});
  });
});
