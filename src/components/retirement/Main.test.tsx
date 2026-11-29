import { afterEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { DEFAULTS } from "@/utils/retirement/presets";
import Main from "./Main";

afterEach(() => window.localStorage.clear());

describe("retirement Main with a saved fractional age", () => {
  it("renders and flags the field instead of crashing", () => {
    window.localStorage.setItem("ret_input", JSON.stringify({ ...DEFAULTS, currentAge: 35.5 }));
    renderWithMantine(<Main />);
    expect(screen.getByText("Must be a whole number of years.")).toBeInTheDocument();
  });
});
