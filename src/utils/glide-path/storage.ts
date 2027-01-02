import { DEFAULTS, INTERVAL_OPTIONS, withFixedSettings } from "./presets";
import { FIELD_CONSTRAINTS } from "./validation";
import type { GlidePathInput, GlidePathInputKey, GlidePathReturnMode } from "./types";

const KEY = "glide_input";

interface LegacyGlidePathInput extends Partial<GlidePathInput> {
  pensionPct?: number;
  preRetirementIncome?: number;
  /** Spending target of the versions before the withdrawal-rate rule. */
  targetIncome?: number;
  /** Under that rule: 0 = the target every year, 1 = the withdrawal rate × the current balance. */
  flexibility?: number;
}

/**
 * Inputs saved under the former spending-target rule. A fully flexible plan withdrew its rate
 * from the current balance every year, which the widest spending limits come closest to; any
 * other plan spent toward a dollar target, which no withdrawal rate stands for, so it starts from
 * the new default. A household or time preference left at the former defaults takes the new ones;
 * the other inputs are kept.
 */
function fromSpendingTarget(
  saved: Partial<GlidePathInput>,
  flexibility: number | undefined,
): Partial<GlidePathInput> {
  const kept = { ...saved };
  if (flexibility === 1) {
    kept.floorPct = FIELD_CONSTRAINTS.floorPct.max;
    kept.ceilingPct = FIELD_CONSTRAINTS.ceilingPct.max;
    if (kept.withdrawalRate !== undefined) {
      kept.withdrawalRate = Math.max(kept.withdrawalRate, FIELD_CONSTRAINTS.withdrawalRate.min);
    }
  } else {
    delete kept.withdrawalRate;
  }
  if (kept.beta === 0.985) delete kept.beta;
  if (kept.startAge === 35 && kept.startSavings === 100000 && kept.annualContribution === 15000) {
    delete kept.startAge;
    delete kept.startSavings;
    delete kept.annualContribution;
  }
  return kept;
}

export function loadInput(): GlidePathInput {
  if (typeof window === "undefined") return { ...DEFAULTS };
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as LegacyGlidePathInput;
    const saved = Object.fromEntries(
      (Object.keys(DEFAULTS) as GlidePathInputKey[])
        .filter((key) => typeof parsed[key] === "number")
        .map((key) => [key, parsed[key]]),
    ) as Partial<GlidePathInput>;
    const current =
      "targetIncome" in parsed ? fromSpendingTarget(saved, parsed.flexibility) : saved;
    const guaranteedIncome =
      typeof current.guaranteedIncome === "number"
        ? current.guaranteedIncome
        : typeof parsed.pensionPct === "number"
          ? (parsed.pensionPct / 100) *
            (typeof parsed.preRetirementIncome === "number" ? parsed.preRetirementIncome : 100000)
          : DEFAULTS.guaranteedIncome;
    // Saved before the start-age input existed: guaranteed income began at retirement.
    const guaranteedStartAge =
      typeof current.guaranteedStartAge === "number"
        ? current.guaranteedStartAge
        : (current.retirementAge ?? DEFAULTS.retirementAge);
    // Older versions allowed steps of up to 10 years, which the form can no longer show.
    const interval =
      INTERVAL_OPTIONS.find((years) => years === current.interval) ?? DEFAULTS.interval;
    return withFixedSettings({
      ...DEFAULTS,
      ...current,
      guaranteedIncome,
      guaranteedStartAge,
      interval,
    });
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveInput(input: GlidePathInput): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(input));
  } catch {
    // localStorage may be unavailable (private mode, quota); ignore.
  }
}

const RETURN_MODE_KEY = "glide_return_mode";
export const DEFAULT_RETURN_MODE: GlidePathReturnMode = "simulated";

/** Saved return model; anything else (including the former "iid-mc") is the default. */
export function loadReturnMode(): GlidePathReturnMode {
  if (typeof window === "undefined") return DEFAULT_RETURN_MODE;
  try {
    const raw = window.localStorage.getItem(RETURN_MODE_KEY);
    if (raw === "simulated" || raw === "forward-block") return raw;
  } catch {
    // ignore
  }
  return DEFAULT_RETURN_MODE;
}

export function saveReturnMode(mode: GlidePathReturnMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RETURN_MODE_KEY, mode);
  } catch {
    // ignore
  }
}
