# Review: /retirement ("When can I retire?")

Reviewed 2026-11-28 on branch `fix/rent-vs-buy-preset-refresh`. Engine findings were run in a throwaway Vitest file (since deleted). UI findings come from reading the code plus a few jsdom renders; the dev server, the production build and Playwright were not run, so nothing here was seen in a real browser.

## Verdict

The core engine is sound: the return conversion, the mid-year cash flows, CPP/OAS adjustments, the methodology table and the Python cross-check all agree with each other, and the worker request-id handling is correct. The main problems are a place where the screen describes something different from what is simulated (dollar amounts that are secretly percentages of income) and a volatility rule that makes the headline age jump when a return is nudged by 0.01 points.

## Findings

Findings fixed in the working tree after the review have been removed (2026-11-29); the remaining findings keep their original numbers so cross-references still hold.

### 3. Nudging a return by 0.01 points moves the headline by a year, sometimes the wrong way

Severity: medium. Established: reproduced.

Where: `src/utils/retirement/monteCarlo.ts:19-21` and `:33-43`; `src/components/retirement/InputForm.tsx:66-73`.

Volatility comes from the stock/bond assumptions only when both returns exactly equal a preset pair; otherwise it comes from an exponential curve that was fitted to an older preset table. The two disagree at the preset values themselves: 40/60 is 6.59% by preset and 7.42% by curve; 60/40 is 8.14% versus 8.55%; 80/20 is 9.99% versus 9.71%; 100/0 is 12.00% versus 10.88%. The methodology doc says custom returns use the curve (line 86), but not that the result jumps at the boundary, and the screen says nothing.

Observed:

- "80/20 then 40/60" preset (5.98 / 4.99): age 64, success 90.9%. Raise the retirement return to 5.00: age 65. A higher return gives a later retirement.
- 100/0 preset at 6.4 / 6.4: age 64. Change the retirement return to 6.41 or 6.39: age 63 either way.
- Default preset 5.98 / 5.51: success 91.5%. At 5.50 or 5.52: 90.0%.

A second consequence: the form highlights a preset when the returns are within 0.001 of it, while the engine needs exact equality, so a value such as 5.9805 shows the preset label while being simulated with curve volatility. And changing only one of the two returns moves both phases onto the curve.

What it should do: derive volatility from one continuous rule. The preset table already implies one (interpolate volatility along the stock/bond frontier by return), which would reproduce the preset values exactly and remove the jump.

### 4. Dollar amounts are stored as a share of income, so editing income silently changes them

Severity: medium. Established: reproduced in jsdom for the pension field; the other two fields are traced.

Where: `src/components/shared/UserInputFormItem.tsx:99-100` and `:114-115`; `src/components/retirement/InputForm.tsx:142-147`, `:166-171`, `:222-228`.

"Workplace pension" opens in dollar mode by default, but the value kept is a percentage of current income. "Annual savings" and "Target income" behave the same way when switched to dollars.

Observed: with income $100,000, type a pension of $30,000 (stored as 30). Change income to $150,000. The pension field now reads $45,000 and the plan uses $45,000. Nothing on screen says the figure moved. A user who types a $60,000 target in dollar mode and then corrects their income gets a $90,000 target the same way.

What it should do: a figure the user typed in dollars should stay that figure. Either store the unit alongside the value, or re-derive the percentage when income changes while the field is in dollar mode. At minimum the pension, which is a fixed dollar entitlement for most people, should not scale with salary.

### 5. Returning visitors keep the retired default returns, labelled "custom returns"

Severity: medium. Established: mechanism traced; numbers reproduced.

Where: `src/utils/retirement/storage.ts:15`.

The return presets changed on 2026-11-15 (commit `faf779f`); the defaults went from 6.29 / 5.67 to 5.98 / 5.51. Inputs are saved as raw numbers and loaded with no migration, so anyone who used the tool before that date still has 6.29 / 5.67. Those no longer match any preset, so the "Market assumptions" summary reads "custom returns" (collapsed by default) and the engine uses curve volatility.

Observed, all other inputs at defaults: old saved returns give age 64, $1,145,458 at retirement, 94.1% success, $1,052,398 left at 95. Fresh defaults give age 64, $1,079,066, 91.5%, $783,210. The headline age happens to match here; the savings figure is 6% higher and the money left is 34% higher than a new visitor sees for the same answers. Rent-vs-buy has `src/utils/inputMigration.ts` for exactly this situation; retirement has nothing.

What it should do: store the preset id when a preset is active (so a preset refresh follows through), or add a one-off migration that maps the old default pair to the new one.

### 6. A pension that starts before retirement is banked in full, and the screen does not say so

Severity: medium (a documented assumption that the UI never discloses and that moves the answer). Established: reproduced.

Where: `src/utils/retirement/projection.ts:138-151`; `src/utils/retirement/monteCarlo.ts:259`; field help at `src/components/retirement/InputForm.tsx:221`; `src/components/retirement/Assumptions.tsx`.

If any guaranteed income starts while the person is still working, the model adds the whole gross amount to savings every year on top of contributions. The methodology doc states this (line 67). The field help only says "It begins at the pension start age", and the assumptions panel does not mention it.

Observed: age 50, $50,000 saved, pension of 20% of income ($20,000), everything else default. Pension start age 55: retire at 64. Start age 60: 66. Start age 64 or 65: 67. Someone whose pension is payable from 55 but in practice starts when they stop working is told 64, when a consistent answer is 66 to 67. The same applies to a 66-year-old still working with CPP and OAS in payment: $20,000 a year is assumed saved.

What it should do: say so next to the start-age column and in the assumptions panel ("income that starts while you are still working is assumed saved"), or offer "starts when I retire" for the workplace pension.

### 7. "Trimmed in weak markets" understates how often the cut applies; the number that would say so is computed and dropped

Severity: low. Established: reproduced (cut rates); the claim about the median path is derived from those runs rather than measured directly.

Where: `src/components/retirement/Result.tsx:187`, `:209`, `:216-218`; `src/components/retirement/ProjectionChart.tsx:58`; `src/utils/retirement/monteCarlo.ts:115`, `:144`.

The share of simulations with at least one cut, at the reported retirement age with otherwise default inputs: 40% at 5% or 10% flexibility, 51% at 20%, 62% at 30%, 93% at 50%. In a plan with guaranteed income (age 60, retiring at 66 with $800,000, CPP + OAS $20,000 from 65) it was 69% at 10% and 75% at 15% (measured before the spending-floor fix), and the median balance at 95 ($594,000 to $626,000) sits below the level at which the cut is active (about $771,000), so the typical simulated retirement ends with spending at the floor. The copy calls the full target "your normal-market spend". The doc says `cutRate` is not displayed (line 95), so this is a copy problem rather than a contradiction: showing "spending is trimmed at some point in about N% of simulations" would fix it with data already in the result.

A related quirk, noted rather than called a bug because the trigger is a documented simplification: the trigger compares against the withdrawal rate in the first retirement year. If that year is a bridge year (retire at 64, benefits at 65), the reference rate is the full target over the balance (5.56% for the defaults), so after 65 the cut only starts once the balance has fallen to about 56% of its starting value. With no bridge year it starts at about 83%. How much protection the flexibility setting gives therefore depends on whether retirement happens to fall a year before benefits.

### 8. With nothing saved, a plan fully covered by guaranteed income is reported a year late

Severity: low. Established: reproduced.

Where: `src/utils/retirement/monteCarlo.ts:347`.

The age search skips any age where the balance is zero, even if the portfolio needs to supply nothing. Observed: age 66, $0 saved, 0% savings rate, target $20,000, CPP + OAS $20,000 already in payment: the tool says age 67 (with $20,380 "saved" from benefits) instead of "Now". The same person at 60 gets 66 instead of 65. It should skip an age only when the balance is zero and some withdrawal is needed.

### 9. The age range is wrong when the real return is negative over a long horizon

Severity: low (needs extreme but valid inputs). Established: reproduced.

Where: `src/utils/retirement/monteCarlo.ts:204-205`.

The search for "wealth needed to retire at age X" stops at 100 times the annual target, on the stated grounds that this funds any horizon at a zero return. That holds for a zero real return, not a zero nominal one. Observed with 0% returns, 3% inflation, plan to 110, age 40, no CPP/OAS, $12,000,000 saved: at $6,000,000 (the ceiling) success at ages 40 to 50 is 0%, yet the ceiling is taken as sufficient, so the screen says age 73 with "in half of the simulations, between ages 63 and 77" and a range median of 63. The headline age itself is unaffected. Raising the ceiling when the bisection never finds a passing balance would fix it.

### 10. Live inputs are shown beside a result computed for older inputs, with no pending state

Severity: low. Established: traced.

Where: `src/components/retirement/Main.tsx:103`; `src/components/retirement/Headline.tsx:41`; `src/components/retirement/ProjectionChart.tsx:56-57`, `:130-132`; `src/components/retirement/Result.tsx:144-158`, `:248-249`.

`Result` gets the current form values but the last finished result. Click 99% with a 90% plan on screen: until the worker replies (150 ms debounce plus roughly 300 ms of compute on a desktop, longer on a phone) the eyebrow reads "99% confidence" above the age computed for 90%, and the chart text reads "in about 92% of simulated markets — within your 99% confidence target". The same applies to the planning age, the flexibility percentage, the income phases and the floor figure. Nothing dims or marks the result as updating. Passing the debounced input that produced the result (or dimming while a request is in flight) would remove the mismatch.

### 11. Start-age errors appear under the wrong field and do not name it

Severity: low. Established: traced.

Where: `src/components/retirement/InputForm.tsx:105`, `:189`, `:204`, `:219`; `src/utils/retirement/validation.ts:11-12`, `:75-79`, `:92`.

Set CPP start age to 59: the start-age box turns red, and the text "Must be between 60 and 70" appears under the "CPP at 65" dollar amount, which is valid. The same happens for OAS and the pension. Separately, percentage limits are reported in percent while the field is in dollar mode: type $120,000 annual savings on a $100,000 income and the message is "Must be between 0 and 100". The comment at `validation.ts:11-12` says labels match the on-screen labels; four of them do not ("Current annual income", "Planning age", "Success target", "Spending flexibility" versus "Annual income", "Plan until", "Plan success rate", "Max spending cut"), though they are only used in the "is required" message.

### 12. Smaller items

All low, all traced.

- An infeasible plan still shows the "Retirement income" breakdown as though the user retired today (`src/components/retirement/Result.tsx:144`, `:255`), directly under an alert saying the plan does not work.
- The chart footnote says "Accumulation is shown on mean returns" (`src/components/retirement/ProjectionChart.tsx:254`). It uses the compound (geometric) return, which is what the assumptions panel says. The component `AGENTS.md` repeats "mean-return".
- A pension start age equal to the planning age (80 and 80) is accepted but never paid: the check at `src/utils/retirement/validation.ts:101` uses `>` where the model needs `>=`.
- The chart is a single `role="img"` with a generic label (`ProjectionChart.tsx:134-136`); a screen-reader user gets the sentence above it but none of the plotted figures.
- The assumptions panel does not mention that salary and contributions are flat in real terms (no real wage growth), which is the other assumption that most moves a young saver's answer.
- `loadInput` does no type checking. Wrong types are caught by validation as "X is required", so this is safe. Any saved object missing the CPP/OAS keys loads them as 0, as intended for old saves.

## Test gaps

- No test pins what the flexibility cut is a percentage of. `monteCarlo.test.ts:194` ("retires no later with spending flexibility") wraps its only assertion in an `if`, so it passes if either result is null. `:249` only checks the cut rate is in (0, 1].
- `monteCarlo.test.ts:128` uses a 75% target, which validation rejects, so it tests a state the app cannot reach.
- `monteCarlo.test.ts:160` allows the headline age to sit one year below the 25th percentile. In an 81-case grid I ran, the headline was always inside the range.
- The `safeWithdrawalRate` tests (`monteCarlo.test.ts:204`) use 5.67 / 8.79, the pre-November preset. No test ties the doc's 3.87% (30 years) or 2.85% (50 years) to the engine with current presets; I confirmed by hand that they match today.
- No test covers a custom return next to a preset value (finding 3) or zero savings with full guaranteed cover (finding 8).
- `projectPath` and `phaseRealMean` are tested but the app no longer calls them.
- `Main.tsx` has no test: worker path, debounce, dropping stale replies, the `onerror` fallback, and invalid-to-valid transitions are all unexercised. `Result`'s income summary and flexibility copy, and `ProjectionChart`, have none either.
- Storage tests do not cover malformed JSON, wrong types, or returns saved under an old preset. Validation tests do not cover the cross-field rules or empty-string values.
- The e2e test (`e2e/app.spec.ts:58-69`) asserts `getByText(/retire/i).first()`, which matches the page heading, so only the chart assertion proves a result rendered. Nothing edits an input or reaches the infeasible state.

## Checked and found correct

- Nominal compound to real arithmetic conversion and real volatility; hand-checked against the doc (60/40: 3.65% real arithmetic, 7.97% real volatility).
- Mid-year contributions and withdrawals; the JS engine and `analysis/retirement/jst_swr_bootstrap.py` use the same dynamics.
- CPP and OAS adjustment factors, the 10% OAS increase at 75, and the percentages quoted in the field help.
- The doc's safe-withdrawal table reproduces from the engine: 5.31% (20 years), 3.87% (30), 3.23% (40), 2.85% (50).
- Success rate rises monotonically with retirement age (ages 50 to 72) for five input sets, so "first age that passes" is a valid search.
- The headline age equals the range median or is one year later, and always lies inside the 25th to 75th percentile range, across an 81-case grid.
- Default result is stable and seeded: age 64, $1,079,066, 91.5%, range 61 to 67; about 300 ms per run.
- Worker handling: stale replies are dropped by request id, the id is bumped on invalid input, the result is cleared when inputs go invalid, the StrictMode double effect is harmless, and a worker that fails to load falls back to the main thread.
- The headline discloses that the confidence figure covers the drawdown phase only, as the doc says it does.
- Retirement has no preset-file import and does not use `inputMigration.ts` or `presetFile.ts`; those are rent-vs-buy only.

## Could not check

- Anything in a real browser: layout, focus order, contrast.
- Worker timing on a slow phone, which sets how long the stale-result window in finding 10 lasts.
- The Python JST validation was read, not re-run.
- The share of retirement years spent at the spending floor was not measured directly; finding 7 rests on cut rates and median balances.
