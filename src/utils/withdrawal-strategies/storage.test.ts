import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, DEFAULTS } from "./presets";
import { loadInput, loadOptions, saveInput, saveOptions } from "./storage";

afterEach(() => localStorage.clear());

describe("withdrawal strategies storage", () => {
  it("falls back to the defaults when nothing is saved", () => {
    expect(loadInput()).toEqual(DEFAULTS);
    expect(loadOptions()).toEqual(DEFAULT_OPTIONS);
  });

  it("round-trips inputs", () => {
    const saved = { ...DEFAULTS, equityPct: 80, floorPct: 10, years: 40 };
    saveInput(saved);
    expect(loadInput()).toEqual(saved);
  });

  it("keeps only valid numeric fields and fills the rest from the defaults", () => {
    localStorage.setItem(
      "withdrawal_input",
      JSON.stringify({ equityPct: 70, ceilingPct: "high", years: 30.5, floorPct: 95, unknown: 3 }),
    );
    expect(loadInput()).toEqual({ ...DEFAULTS, equityPct: 70 });
  });

  it("ignores corrupt data", () => {
    localStorage.setItem("withdrawal_input", "{nope");
    localStorage.setItem("withdrawal_options", "{nope");
    expect(loadInput()).toEqual(DEFAULTS);
    expect(loadOptions()).toEqual(DEFAULT_OPTIONS);
  });

  it("round-trips the settings and ignores unknown values", () => {
    saveOptions({ rateMode: "same", skipInflationRaise: false });
    expect(loadOptions()).toEqual({ rateMode: "same", skipInflationRaise: false });
    localStorage.setItem(
      "withdrawal_options",
      JSON.stringify({ rateMode: "fastest", skipInflationRaise: "yes" }),
    );
    expect(loadOptions()).toEqual(DEFAULT_OPTIONS);
  });
});
