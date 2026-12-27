import { FIELD_CONSTRAINTS as SWR_CONSTRAINTS } from "@/utils/swr/validation";
import { FIELD_CONSTRAINTS as WITHDRAWAL_CONSTRAINTS } from "@/utils/withdrawal-strategies/validation";
import { MAX_OPT_PATHS } from "./engine";
import { DEFAULTS, MIN_GUARANTEED_INCOME, isBorrowCostUsed } from "./presets";
import type {
  GlidePathErrors,
  GlidePathInput,
  GlidePathInputKey,
  GlidePathReturnMode,
} from "./types";

interface Constraint {
  min: number;
  max: number;
  step: number;
  label: string;
}

export const FIELD_CONSTRAINTS: Record<GlidePathInputKey, Constraint> = {
  startAge: { min: 18, max: 90, step: 1, label: "Start age" },
  retirementAge: { min: 30, max: 90, step: 1, label: "Retirement age" },
  planningAge: { min: 60, max: 110, step: 1, label: "Plan until age" },
  startSavings: {
    min: 0,
    max: 100_000_000,
    step: 10000,
    label: "Start savings",
  },
  annualContribution: {
    min: 0,
    max: 100_000_000,
    step: 10000,
    label: "Annual contribution",
  },
  guaranteedIncome: {
    min: MIN_GUARANTEED_INCOME,
    max: 100_000_000,
    step: 10000,
    label: "Guaranteed income",
  },
  guaranteedStartAge: { min: 30, max: 110, step: 1, label: "Guaranteed income start age" },
  // Below 3% the portfolio almost never runs out, every allocation pays about the same income
  // and the optimum is noise (methodology §2f).
  withdrawalRate: { min: 3, max: 10, step: 0.1, label: "Withdrawal rate" },
  // The withdrawal-strategies tool's floor-and-ceiling rule, with the same limits.
  floorPct: { ...WITHDRAWAL_CONSTRAINTS.floorPct, label: "Maximum spending cut" },
  ceilingPct: { ...WITHDRAWAL_CONSTRAINTS.ceilingPct, label: "Maximum spending raise" },
  gamma: {
    min: 0.5,
    max: 15,
    step: 0.5,
    label: "Retirement spending risk aversion (γ)",
  },
  beta: {
    min: 0.9,
    max: 1,
    step: 0.005,
    label: "Retirement time preference (β)",
  },
  bequestWeight: { min: 0, max: 0.5, step: 0.25, label: "Leave money to heirs" },
  maxEquityPct: { min: 100, max: 200, step: 5, label: "Max equity %" },
  retirementMaxEquityPct: { min: 0, max: 200, step: 5, label: "Retirement max equity %" },
  borrowCost: { min: 0, max: 10, step: 0.25, label: "Borrow cost" },
  // The SWR tool's simulated return model, with the same labels and limits.
  stockVr: SWR_CONSTRAINTS.stockVr,
  bondVr: SWR_CONSTRAINTS.bondVr,
  // Max matches the engine's MAX_OPT_PATHS hard cap
  numPaths: {
    min: 5000,
    max: MAX_OPT_PATHS,
    step: 5000,
    label: "Monte Carlo paths",
  },
  inflation: { min: 0, max: 5, step: 0.1, label: "Inflation" },
  interval: { min: 1, max: 10, step: 1, label: "Glide-step interval" },
};

const KEYS = Object.keys(DEFAULTS) as GlidePathInputKey[];

/** Inputs history sets under "forward-block"; the form hides them there and nothing reads them. */
const SIMULATED_ONLY_KEYS: readonly GlidePathInputKey[] = ["stockVr", "bondVr"];

export function validateGlidePathInput(
  input: GlidePathInput,
  returnMode: GlidePathReturnMode = "simulated",
): GlidePathErrors {
  const errors: GlidePathErrors = {};

  for (const key of KEYS) {
    // The form hides the borrow cost when it cannot matter; a bad value must not block the result.
    if (key === "borrowCost" && !isBorrowCostUsed(input)) continue;
    if (returnMode === "forward-block" && SIMULATED_ONLY_KEYS.includes(key)) continue;
    const value = input[key];
    const { min, max, label } = FIELD_CONSTRAINTS[key];
    if (typeof value !== "number" || Number.isNaN(value)) {
      errors[key] = `${label} is required.`;
      continue;
    }
    const hasMin = min != null;
    const hasMax = max != null;
    if ((hasMin && value < min) || (hasMax && value > max)) {
      if (hasMin && hasMax) {
        errors[key] = `Must be between ${min} and ${max}`;
      } else if (hasMin) {
        errors[key] = `Must be at least ${min}`;
      } else {
        errors[key] = `Must be at most ${max}`;
      }
    }
  }

  // Phases are whole years; the engine rounds their lengths but not the ages shown.
  for (const key of [
    "startAge",
    "retirementAge",
    "planningAge",
    "guaranteedStartAge",
    "interval",
  ] as const) {
    if (!errors[key] && !Number.isInteger(input[key])) {
      errors[key] = "Must be a whole number of years.";
    }
  }

  // Cross-field: phases must have positive length.
  if (!errors.retirementAge && !errors.startAge && input.retirementAge <= input.startAge) {
    errors.retirementAge = "Retirement age must be after your start age.";
  }
  if (!errors.planningAge && !errors.retirementAge && input.planningAge <= input.retirementAge) {
    errors.planningAge = "Plan-until age must be after retirement.";
  }
  if (
    !errors.guaranteedStartAge &&
    !errors.planningAge &&
    input.guaranteedStartAge >= input.planningAge
  ) {
    errors.guaranteedStartAge = "Must be before your plan-until age.";
  }
  if (
    !errors.retirementMaxEquityPct &&
    !errors.maxEquityPct &&
    input.retirementMaxEquityPct > input.maxEquityPct
  ) {
    errors.retirementMaxEquityPct = "Must not exceed max equity.";
  }

  // Nothing saved means nothing to withdraw: every allocation gives the guaranteed income alone.
  if (
    !errors.startSavings &&
    !errors.annualContribution &&
    input.startSavings === 0 &&
    input.annualContribution === 0
  ) {
    errors.annualContribution = "Enter current savings or annual savings above $0.";
  }

  return errors;
}
