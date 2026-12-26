import { describe, expect, it } from "vitest";
import { fieldValue } from "./fieldValue";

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
