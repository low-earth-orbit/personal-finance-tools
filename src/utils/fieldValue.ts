import type { FieldValue } from "@/types";

/**
 * A number field's value as a tool stores it. What is still being typed ("", "-", "-0", "-0.")
 * stays text: as a number it would lose the minus sign, and a negative value such as a
 * correlation could not be typed. Validation flags text until it is a number.
 */
export function fieldValue(value: FieldValue): FieldValue {
  if (typeof value === "number") return Object.is(value, -0) ? "-0" : value;
  if (value === "" || /^-0*\.?0*$/.test(value)) return value;
  return +value;
}
