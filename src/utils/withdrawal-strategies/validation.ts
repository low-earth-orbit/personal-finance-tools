import { FIELD_CONSTRAINTS as SWR_CONSTRAINTS } from "@/utils/swr/validation";
import type { SwrReturnModel } from "@/utils/swr/types";
import { DEFAULTS } from "./presets";
import type { RateMode, WithdrawalErrors, WithdrawalInput, WithdrawalInputKey } from "./types";
import type { FieldValue } from "@/types";

interface Constraint {
  min: number;
  max: number;
  step: number;
  label: string;
  /** Whole numbers only (years). */
  integer?: boolean;
}

// Labels match the on-screen field labels so validation errors name the field the user sees.
export const FIELD_CONSTRAINTS: Record<WithdrawalInputKey, Constraint> = {
  equityPct: { min: 0, max: 100, step: 5, label: "Stocks" },
  years: { min: 10, max: 60, step: 1, label: "Retirement length", integer: true },
  portfolio: { min: 10_000, max: 100_000_000, step: 10_000, label: "Starting portfolio" },
  successRate: { min: 80, max: 99, step: 1, label: "Success rate" },
  startRate: { min: 0.5, max: 15, step: 0.1, label: "Starting rate" },
  maxCutPct: { min: 5, max: 90, step: 1, label: "Acceptable cut" },
  floorPct: { min: 0, max: 90, step: 1, label: "Floor" },
  ceilingPct: { min: 0, max: 200, step: 1, label: "Ceiling" },
  dynamicRaisePct: { min: 0, max: 50, step: 0.5, label: "Largest raise in a year" },
  dynamicCutPct: { min: 0, max: 50, step: 0.5, label: "Largest cut in a year" },
  guardBandPct: { min: 1, max: 90, step: 1, label: "Guardrail width" },
  guardStepPct: { min: 1, max: 50, step: 1, label: "Cut or raise" },
  guardNoCutYears: { min: 0, max: 60, step: 1, label: "No cuts in the last", integer: true },
  guardCutLimitPct: { min: 1, max: 100, step: 1, label: "Largest total cut" },
  stockReturn: { min: 0, max: 15, step: 0.1, label: "Stock return" },
  stockVol: { min: 1, max: 40, step: 0.1, label: "Stock volatility" },
  bondReturn: { min: 0, max: 10, step: 0.1, label: "Bond return" },
  bondVol: { min: 0.5, max: 25, step: 0.1, label: "Bond volatility" },
  inflationRate: { min: 0, max: 10, step: 0.1, label: "Inflation" },
  // The return-dynamics inputs are the Safe Withdrawal Rates tool's, with the same limits.
  correlation: SWR_CONSTRAINTS.correlation,
  stockVr: SWR_CONSTRAINTS.stockVr,
  bondVr: SWR_CONSTRAINTS.bondVr,
};

const KEYS = Object.keys(DEFAULTS) as WithdrawalInputKey[];

/** Inputs the historical model takes from history instead; hidden and not validated there. */
export const SIMULATED_ONLY_KEYS: readonly WithdrawalInputKey[] = [
  "correlation",
  "stockVr",
  "bondVr",
];

/**
 * Fields the form does not show are not checked: the starting rate unless every strategy starts
 * at the same rate, and the correlation and VR(10) inputs under the historical model.
 */
export function validateWithdrawalInput(
  input: WithdrawalInput,
  rateMode: RateMode = "safe",
  returnModel: SwrReturnModel = "simulated",
): WithdrawalErrors {
  const errors: WithdrawalErrors = {};
  const keys = KEYS.filter(
    (key) =>
      (rateMode === "same" || key !== "startRate") &&
      (returnModel === "simulated" || !SIMULATED_ONLY_KEYS.includes(key)),
  );

  for (const key of keys) {
    const value = input[key];
    const { min, max, label, integer } = FIELD_CONSTRAINTS[key];

    if (typeof value !== "number" || Number.isNaN(value)) {
      errors[key] = `${label} is required.`;
      continue;
    }
    if (value < min || value > max) {
      errors[key] =
        `Must be between ${min.toLocaleString("en-CA")} and ${max.toLocaleString("en-CA")}`;
      continue;
    }
    if (integer && !Number.isInteger(value)) {
      errors[key] = "Must be a whole number";
    }
  }

  return errors;
}

/**
 * A field's value as it is stored. What is still being typed ("", "-", "-0", "-0.") stays text:
 * as a number it would lose the minus sign, and a negative correlation could not be typed.
 * Validation flags text until it is a number.
 */
export function fieldValue(value: FieldValue): FieldValue {
  if (typeof value === "number") return Object.is(value, -0) ? "-0" : value;
  if (value === "" || /^-0*\.?0*$/.test(value)) return value;
  return +value;
}
