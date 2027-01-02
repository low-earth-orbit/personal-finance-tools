import { afterEach, describe, expect, it } from "vitest";
import { DEFAULTS } from "./presets";
import { loadInput, loadReturnMode, saveInput, saveReturnMode } from "./storage";

afterEach(() => {
  window.localStorage.clear();
});

describe("glide-path storage", () => {
  it("round-trips the current guaranteed-income input", () => {
    const input = { ...DEFAULTS, guaranteedIncome: 24000 };

    saveInput(input);

    expect(loadInput()).toEqual(input);
  });

  it("gives plans saved before the VR inputs their defaults and the simulated model", () => {
    const { stockVr: _stock, bondVr: _bond, ...former } = { ...DEFAULTS, gamma: 6 };
    void [_stock, _bond];
    window.localStorage.setItem("glide_input", JSON.stringify(former));
    window.localStorage.setItem("glide_return_mode", "iid-mc");
    expect(loadInput()).toEqual({ ...DEFAULTS, gamma: 6 });
    expect(loadReturnMode()).toBe("simulated");

    saveReturnMode("forward-block");
    expect(loadReturnMode()).toBe("forward-block");
  });

  it("migrates the legacy pension percentage to a guaranteed-income amount", () => {
    window.localStorage.setItem(
      "glide_input",
      JSON.stringify({
        ...DEFAULTS,
        guaranteedIncome: undefined,
        pensionPct: 25,
        preRetirementIncome: 120000,
      }),
    );

    const input = loadInput();

    expect(input.guaranteedIncome).toBe(30000);
    expect(input).not.toHaveProperty("pensionPct");
    expect(input).not.toHaveProperty("preRetirementIncome");
  });

  it("starts guaranteed income at the saved retirement age for older saved inputs", () => {
    const { guaranteedStartAge: _omit, ...legacy } = { ...DEFAULTS, retirementAge: 58 };
    void _omit;
    window.localStorage.setItem("glide_input", JSON.stringify(legacy));

    const input = loadInput();
    expect(input.guaranteedStartAge).toBe(58);
    expect(input.bequestWeight).toBe(0);
  });

  it("moves inputs saved under the spending-target rule to the new defaults", () => {
    const { floorPct: _floor, ceilingPct: _ceiling, ...rest } = DEFAULTS;
    void [_floor, _ceiling];
    const former = {
      ...rest,
      startAge: 35,
      startSavings: 100000,
      annualContribution: 15000,
      targetIncome: 60000,
      flexibility: 0,
      withdrawalRate: 5,
      beta: 0.985,
    };
    window.localStorage.setItem("glide_input", JSON.stringify(former));
    expect(loadInput()).toEqual(DEFAULTS);

    // What the user entered is kept; the former flexible-spending rate is not a withdrawal rate.
    const edited = { ...former, startAge: 42, gamma: 6, beta: 0.97, flexibility: 0.5 };
    window.localStorage.setItem("glide_input", JSON.stringify(edited));
    const input = loadInput();
    expect(input).toMatchObject({
      startAge: 42,
      startSavings: 100000,
      annualContribution: 15000,
      gamma: 6,
      beta: 0.97,
      withdrawalRate: 4,
      floorPct: 0,
      ceilingPct: 0,
    });
    expect(input).not.toHaveProperty("targetIncome");
    expect(input).not.toHaveProperty("flexibility");
  });

  it("keeps the rate of a plan that withdrew from the current balance", () => {
    const former = { ...DEFAULTS, targetIncome: 60000, flexibility: 1 };
    for (const [rate, kept] of [
      [5, 5],
      [2, 3], // below the new minimum
    ]) {
      window.localStorage.setItem(
        "glide_input",
        JSON.stringify({ ...former, withdrawalRate: rate, floorPct: undefined }),
      );
      expect(loadInput()).toMatchObject({ withdrawalRate: kept, floorPct: 90, ceilingPct: 200 });
    }
  });

  it("keeps a saved household that matches the former defaults under the new rule", () => {
    const input = { ...DEFAULTS, startAge: 35, startSavings: 100000, annualContribution: 15000 };
    saveInput(input);
    expect(loadInput()).toEqual(input);
  });

  it("keeps a saved glide step the form offers, and resets a longer one", () => {
    saveInput({ ...DEFAULTS, interval: 2 });
    expect(loadInput().interval).toBe(2);
    saveInput({ ...DEFAULTS, interval: 10 });
    expect(loadInput().interval).toBe(5);
  });

  it("ignores saved settings the web app no longer exposes", () => {
    window.localStorage.setItem(
      "glide_input",
      JSON.stringify({
        ...DEFAULTS,
        maxEquityPct: 150,
        retirementMaxEquityPct: 60,
        bequestWeight: 0.5,
        inflation: 3.5,
      }),
    );

    const input = loadInput();
    expect(input.inflation).toBe(DEFAULTS.inflation);
    expect(input.bequestWeight).toBe(0);
    expect(input.retirementMaxEquityPct).toBe(150);
  });
});
