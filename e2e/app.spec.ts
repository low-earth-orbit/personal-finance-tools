import { test, expect } from "@playwright/test";

test.beforeEach(async ({ context }) => {
  // The first-visit disclaimer modal now mounts on every route. Pre-accept it
  // so its overlay doesn't sit over the app during these flows.
  await context.addInitScript(() => {
    window.localStorage.setItem("rvb_disclaimerAccepted", "true");
  });
});

test("hub landing page lists the available tools", async ({ page }) => {
  await page.goto("/");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Free personal finance calculators for Canadians",
    }),
  ).toBeVisible();

  // The rent-vs-buy tool is linked from the hub.
  await expect(page.getByRole("link", { name: /rent vs buy/i })).toBeVisible();
});

test("allocator requires input review before showing the split", async ({ page }) => {
  await page.goto("/allocator");

  await expect(
    page.getByRole("heading", {
      name: "Where to Invest: TFSA, RRSP or Non-Reg?",
    }),
  ).toBeVisible();
  await expect(page.getByText("Review your numbers first")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Invest about/ })).toHaveCount(0);

  await page.getByRole("button", { name: "Show split" }).click();
  await expect(page.getByRole("heading", { name: "Invest about $50,000" })).toBeVisible();
  await expect(page.getByText("Why this split")).toBeVisible();

  await page.getByLabel("Lump sum to invest now").fill("51000");
  await expect(page.getByRole("heading", { name: "Invest about $50,000" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Invest about $51,000" })).toBeVisible();

  // The assumptions are always on the page, not folded behind a click.
  await expect(page.getByRole("heading", { name: "Detailed model assumptions" })).toBeVisible();
  await expect(page.getByText(/Uses 2026 federal, New Brunswick/)).toBeVisible();
});

test("a tool links to its methodology page", async ({ page }) => {
  await page.goto("/swr");
  await page.getByRole("link", { name: "full methodology" }).click();
  await expect(page).toHaveURL(/\/methodology\/swr$/);
  await expect(page.getByRole("heading", { name: "Check your results" })).toBeVisible();
});

test("loads the calculator and renders the net worth chart", async ({ page }) => {
  await page.goto("/rent-vs-buy");

  await expect(page.getByRole("heading", { name: "Is it better to rent or buy?" })).toBeVisible();

  // The chart is rendered client-side after the Monte Carlo worker responds.
  await expect(page.getByRole("img", { name: /net worth projection chart/i })).toBeVisible();
});

test("retirement planner shows an earliest retirement age and chart", async ({ page }) => {
  await page.goto("/retirement");

  await expect(page.getByRole("heading", { name: "When can I retire?" })).toBeVisible();

  // The Summary headline reports a retirement age on the default inputs.
  await expect(page.getByText(/retire/i).first()).toBeVisible();

  await expect(
    page.getByRole("img", { name: /retirement portfolio projection chart/i }),
  ).toBeVisible();
});

test("swr shows the safe withdrawal rate table", async ({ page }) => {
  await page.goto("/swr");

  await expect(page.getByRole("heading", { name: "Safe Withdrawal Rates" })).toBeVisible();
  const table = page.getByRole("table");
  await expect(table).toBeVisible();
  const row = table.getByRole("row").filter({ hasText: "60/40" });
  await expect(row).toBeVisible();
  const simulated = await row.textContent();

  // A negative correlation is typed key by key; the minus sign and the zero must survive.
  const correlation = page.locator("#correlation");
  await correlation.fill("");
  await correlation.pressSequentially("-0.25");
  await expect(correlation).toHaveValue("-0.25");

  // The historical model runs in the same worker; it hides the VR inputs and labels the table.
  await page.getByText("Historical sequences", { exact: true }).click();
  await expect(page.getByText(/· historical sequences$/)).toBeVisible();
  await expect(row).not.toHaveText(simulated ?? "");
  await expect(page.locator("#stockVr")).toHaveCount(0);
});

test("withdrawal strategies compares the five methods", async ({ page }) => {
  await page.goto("/withdrawal-strategies");

  await expect(page.getByRole("heading", { name: "Withdrawal Strategies" })).toBeVisible();
  const table = page.getByRole("table");
  await expect(table).toBeVisible();
  const lowest = table.getByRole("row", { name: /^Lowest year, poor market/ });
  await expect(lowest).toContainText("(−15%)");
  await expect(page.getByRole("img", { name: /yearly income over 30 years/ })).toHaveCount(5);

  // A rule parameter reruns the comparison in the worker.
  await page.locator("#floorPct").fill("10");
  await expect(lowest).toContainText("(−10%)");

  // The return models of the SWR tool: historical sequences hides the VR inputs and reruns.
  const rates = table.getByRole("row", { name: /^First-year withdrawal rate/ });
  const simulated = await rates.textContent();
  await page.getByRole("button", { name: /^Return dynamics/ }).click();
  await expect(page.locator("#stockVr")).toBeVisible();
  await page.getByText("Historical sequences", { exact: true }).click();
  await expect(page.getByText(/· historical sequences$/)).toBeVisible();
  await expect(rates).not.toHaveText(simulated ?? "");
  await expect(page.locator("#stockVr")).toHaveCount(0);

  // Each method at its cut-limited safe rate: income holds in the target share of markets.
  await page.getByText("Cut-limited safe rate", { exact: true }).click();
  await expect(page.getByText(/^Each method at its cut-limited safe rate/)).toBeVisible();
  const held = table.getByRole("row", {
    name: /^Markets in which it lasts and income never falls more than/,
  });
  await expect(held.getByRole("cell", { name: "90%" })).toHaveCount(5);

  // The same starting rate for every method.
  await page.getByText("The same rate", { exact: true }).click();
  await expect(page.getByText(/^Every method starting at 4\.0%/)).toBeVisible();
  await expect(page.locator("#startRate")).toBeVisible();
});

test("lifecycle allocation generates a recommendation under both return models", async ({
  page,
}) => {
  // Two optimizer runs in a dev-mode worker; allow for a slow CI machine.
  test.setTimeout(120_000);
  await page.goto("/glide-path");

  await expect(page.getByRole("heading", { name: "Lifecycle Allocation" })).toBeVisible();

  const generate = page.getByRole("button", { name: "Generate allocation paths" });
  await generate.click();
  await expect(page.getByText(/preferred allocation/i)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("img", { name: /equity weight by age/i })).toBeVisible();
  await expect(page.getByText(/VR\(10\) of 0\.9 for stocks and 1\.5 for bonds/)).toBeVisible();
  // The defaults recommend two numbers, with the other two allocations as alternatives.
  await expect(page.getByRole("heading", { name: "100% equity until 65, then 55%" })).toBeVisible();
  await expect(page.getByText("Alternative — Optimized glide path")).toBeVisible();
  await expect(page.getByText("Alternative — Constant 100% equity")).toBeVisible();

  // Switching the return model marks the result stale until it is generated again. The VR inputs
  // belong to the simulated model.
  await page.getByRole("button", { name: "Simulation", exact: true }).click();
  await expect(page.locator("#stockVr")).toBeVisible();
  await page.getByText("Historical sequences", { exact: true }).click();
  await expect(page.locator("#stockVr")).toHaveCount(0);
  await expect(page.getByText(/Inputs changed/)).toBeVisible();

  await generate.click();
  await expect(page.getByText(/stationary block bootstrap from JST Macrohistory/)).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText(/Inputs changed/)).toHaveCount(0);
});

test("expected return tool recomputes from user inputs", async ({ page }) => {
  await page.goto("/expected-return");

  await expect(page.getByRole("heading", { name: "Expected Stock Returns" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "6.6% a year" })).toBeVisible();
  await expect(page.getByRole("table", { name: /By region and view/ })).toBeVisible();

  await page.getByRole("textbox", { name: "Long-run real return" }).fill("6");
  await expect(page.getByRole("heading", { name: "6.8% a year" })).toBeVisible();
});
