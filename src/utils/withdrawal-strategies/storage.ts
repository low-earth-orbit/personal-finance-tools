import { DEFAULT_OPTIONS, DEFAULTS } from "./presets";
import { FIELD_CONSTRAINTS } from "./validation";
import type { WithdrawalInput, WithdrawalInputKey, WithdrawalOptions } from "./types";

const INPUT_KEY = "withdrawal_input";
const OPTIONS_KEY = "withdrawal_options";

export function loadInput(): WithdrawalInput {
  if (typeof window === "undefined") return { ...DEFAULTS };
  try {
    const raw = window.localStorage.getItem(INPUT_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<Record<WithdrawalInputKey, unknown>>;
    // Keep only numeric fields inside their allowed range; anything else falls back to the
    // default, so saved data can't leave an invalid value in a field the form doesn't show.
    const current = Object.fromEntries(
      (Object.keys(DEFAULTS) as WithdrawalInputKey[])
        .filter((key) => {
          const value = parsed[key];
          const { min, max, integer } = FIELD_CONSTRAINTS[key];
          return (
            typeof value === "number" &&
            value >= min &&
            value <= max &&
            (!integer || Number.isInteger(value))
          );
        })
        .map((key) => [key, parsed[key]]),
    ) as Partial<WithdrawalInput>;
    return { ...DEFAULTS, ...current };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveInput(input: WithdrawalInput): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(INPUT_KEY, JSON.stringify(input));
  } catch {
    // localStorage may be unavailable (private mode, quota); ignore.
  }
}

/** Saved settings; anything unrecognised (including nothing saved) falls back to the default. */
export function loadOptions(): WithdrawalOptions {
  if (typeof window === "undefined") return { ...DEFAULT_OPTIONS };
  try {
    const raw = window.localStorage.getItem(OPTIONS_KEY);
    if (!raw) return { ...DEFAULT_OPTIONS };
    const parsed = JSON.parse(raw) as Partial<Record<keyof WithdrawalOptions, unknown>>;
    return {
      rateMode:
        parsed.rateMode === "safe" || parsed.rateMode === "incomeSafe" || parsed.rateMode === "same"
          ? parsed.rateMode
          : DEFAULT_OPTIONS.rateMode,
      skipInflationRaise:
        typeof parsed.skipInflationRaise === "boolean"
          ? parsed.skipInflationRaise
          : DEFAULT_OPTIONS.skipInflationRaise,
      returnModel:
        parsed.returnModel === "simulated" || parsed.returnModel === "historical"
          ? parsed.returnModel
          : DEFAULT_OPTIONS.returnModel,
    };
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}

export function saveOptions(options: WithdrawalOptions): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(OPTIONS_KEY, JSON.stringify(options));
  } catch {
    // localStorage may be unavailable (private mode, quota); ignore.
  }
}
