# Review: `/expected-return` (Expected stock returns)

Reviewed 2026-11-28 on branch `fix/rent-vs-buy-preset-refresh` (commit `cabdc23`). No repo file was changed other than this report; the throwaway scratch test was deleted.

## Verdict

The engine is correct: every one of the five views, the blend, the cost subtraction and the nominal and arithmetic conversions match the methodology doc and my hand calculations, and every number the doc quotes for the defaults reproduces. I found no case where valid inputs produce a materially wrong return, so there is no high-severity finding. The real problems sit around the engine: the form mangles some keystrokes (typing `-0.5` silently becomes `+0.5`, and editing a decimal can turn 0.2% into 3%), and the default "real bond yield" of 2.0% is shown as the Nov 12 TIPS yield when the cited market value is 2.78%, which is worth 0.2 to 0.3 points on the headline.

How findings were established: "reproduced" means I ran code (a temporary Vitest file, jsdom, `@testing-library/user-event`) and saw it; "traced" means I followed the code by reading; "suspected" means I could not confirm it. Nothing was checked in a real browser, because the dev server, the build and Playwright were off limits for this review. All UI findings therefore come from code and jsdom.

## Findings

### 1. Typed input is converted to a number on every keystroke, which drops minus signs and decimal points (medium, reproduced)

`src/components/expected-return/Main.tsx:30` (`coerce`), used at lines 63 and 68.

Mantine's number field deliberately hands the parent a string, not a number, while the text is still in progress: `"-"`, `"-0"`, `"1."`, `"2.0"`. That lets the parent hand the same text back so the field keeps showing it. `coerce` turns every such string into a number straight away (`Number("-0")` is `-0`, `Number("1.")` is `1`, `Number("-")` is `NaN`). The field is then re-rendered from that number and the in-progress characters are lost. The other tools on the site store the string as typed and do not have this problem; `src/components/allocator/Main.tsx:87` has the same conversion (outside my surface, noted for whoever owns it).

Scenarios I ran against the real `Main` component:

- **Minus sign lost, silently.** Clear "Canada: Net buyback yield" and type `-`, `0`, `.`, `5`. The field shows `-`, then `0%`, `0.%`, `0.5%`. The saved value is `0.5`, no error appears, and the headline stays at 4.2%. Setting the field to `-0.5` in one step (as a paste does) gives the intended 4.1%. The same happens in "Real bond yield" (`-0.5` typed becomes `0.5%`) and will happen in "Real earnings growth"; these are the three fields that allow negatives. Typing `-1.5` works, and so does `-.5`; it is specifically the `-0` step that loses the sign. Negative values starting with `-0.` are ordinary here: the field help itself says buyback yields are negative in emerging markets, and TIPS yields were negative in 2020 and 2021.
- **Decimal point lost when editing the last digit.** "Canada: Real earnings growth" shows `1.5%`. Put the caret after the 5, press Backspace: the field shows `1%`, not `1.%`. Type `2` to make it 1.2 and the field shows `12%`, with a range error and a paused result. That one is at least visible.
- **Same edit, but the result stays in range, so nothing flags it.** "Fund MER" shows `0.2%`. Backspace then `3` (intending 0.3%) gives `3%`, saved as 3, no error, headline 1.4% instead of about 4.1%. "Dividend yield" at `0.5%`, Backspace then `8` (intending 0.8%) gives `8%`, no error, headline 4.9%.

Typing a fresh decimal from an empty field works (`2`, `.`, `0`, `5` gives `2.05%`), because the numeric value does not change at the `.` and `0` steps and the field keeps its own text.

What it should do: keep the raw string in state while it is not yet a finished number (convert only when the field hands over a real number), and let validation treat an unfinished string as incomplete, as the other tools do. The existing component tests use `fireEvent.change` with a complete value, which is why they pass.

### 2. The default "Real bond yield" is 2.0%, but the UI presents it as the US 10-year TIPS yield as of Nov 12, 2026, which was about 2.8% (medium, reproduced for the numbers, verified against FRED)

`src/utils/expected-return/presets.ts:70-71`; UI copy at `src/components/expected-return/InputForm.tsx:209-210`, `Main.tsx:84` ("Defaults as of Nov 12, 2026"), `Notes.tsx:107-110` and `126-129`; doc at `docs/expected-return/methodology.md:114`.

The methodology doc is open about this: "Set below the US 10-year TIPS yield of 2.78% on Nov 10, 2026 (FRED DFII10)". So the choice is deliberate and I am not calling the value itself a bug. The problem is that the doc gives no reason, and the page never says it. The field is described as "US 10-year TIPS yield", the column header says "Defaults as of Nov 12, 2026", and the notes say "The defaults are based on market data from November 12, 2026". A reader takes 2.0% to be the TIPS yield that day. It also sits oddly with the doc's own description of this view as "anchored to today's inflation-linked bond market" and "the view that moves with interest rates".

I checked FRED series DFII10 directly: 2.78% on Nov 10, 2.86% on Nov 12, 2.73% on Nov 25 (latest). The first version of the tool (commit `1c74abe`) used 2.8; commit `d421a41` changed it to 2.0 together with the premium.

Effect, computed with the engine and all other defaults unchanged:

| Real bond yield | Equal (headline)   | Planner-style | Asset-manager-style |
| --------------- | ------------------ | ------------- | ------------------- |
| 2.0 (default)   | 4.22% → shows 4.2% | 4.83% → 4.8%  | 3.72% → 3.7%        |
| 2.78 (Nov 10)   | 4.37% → shows 4.4% | 5.14% → 5.1%  | 3.72% → 3.7%        |
| 2.86 (Nov 12)   | 4.39% → shows 4.4% | 5.17% → 5.2%  | 3.72% → 3.7%        |

The top of the "five views range" line would move from 5.7% to 6.4%. Hand check: bond + premium has 20% weight in Equal, so 0.78 × 0.20 = 0.156 points; 40% in Planner-style, so 0.312 points.

What it should do: either use the market value, or keep 2.0 and say so where the user reads it (field description and notes), with the reason, so nobody "refreshes" it by following the page's own instructions and gets a different answer than the documented one without knowing why. The equity premium default has the same kind of haircut (4.0 against a 4.41 headline), but there the doc and the field help both explain it, so I do not count it.

### 3. Saved inputs keep every old default, while the page still says "Defaults as of" the new date (low now, reproduced)

`src/components/expected-return/Main.tsx:55-58` and `:84`; `src/utils/expected-return/storage.ts:17-33`.

Any edit saves the whole input object, including the fields the user never touched. On the next visit those saved numbers win over the defaults. So after a default refresh, anyone who ever changed one field keeps all the old market values, under a header that reads "Defaults as of <new date>".

This has already happened once: the first release had real yield 2.8, premium 4.4, developed dividend yield 3.5 and emerging 2.5; the next commit changed all four. I loaded a saved object with those four old values and a horizon of 25: the page showed 4.4% a year with the banner "Defaults as of Nov 12, 2026". The window between those two commits was about a day, so few people are affected today. The doc says the market defaults "should be refreshed before use", so it will recur at each refresh.

What it should do: save only the fields the user changed (or save the defaults date alongside and tell the user their saved inputs predate the current defaults).

### 4. Foreign withholding default of 0.14% looks low against the tool's own dividend assumptions (low, suspected)

`src/utils/expected-return/presets.ts:85`; doc at `methodology.md:112` and `:122`.

The dividend yields for international developed and emerging markets are grossed up by dividing by 0.85, that is, they assume 15% is withheld. Applying 15% to the default gross yields of the three foreign regions gives 0.15 × (1.1 × 0.45 + 4.0 × 0.18 + 2.8 × 0.07) = 0.21% a year, not 0.14%. A calculator-based estimate I found by web search puts VEQT's drag in a TFSA or RRSP at 0.22%. I could not find where 0.14 comes from, and real treaty rates differ by country, so this is plausibility only. If 0.21 were used, the headline would be 4.2166 − 0.0716 = 4.145%, which displays as 4.1% rather than 4.2%.

### 5. "1.015^5 ≈ 1.075" is 1.0773 (low, reproduced)

`src/utils/expected-return/engine.ts:39`; copy at `InputForm.tsx:285-287`, `Notes.tsx:66-67`, `methodology.md:53`.

1.015^5 = 1.07728. The engine uses 1.075. The effect is nil in practice (US earnings yield 2.688% against 2.693%; about 0.002 points on the headline), but the page states the identity three times, and the nearest round figure is 1.077. Either say "about 7.5%" without the identity, or use 1.077.

### 6. Error and "paused" messages are live regions that are mounted together with their text (low, traced)

`src/components/expected-return/InputForm.tsx:156` and `:304`; `Result.tsx:31`.

These `aria-live="polite"` elements are rendered only when there is a message. Screen readers generally announce changes inside a live region that already exists, and often miss a region inserted with its content. Keeping the element mounted and changing its text is the reliable pattern. Not tested with a screen reader.

### 7. Two small doc inaccuracies (low, reproduced for the first, arithmetic for the second)

- `methodology.md:69` says cross terms are "below 0.05%". For the US at the defaults, yield + growth × drag is 4.1% × 1.36% = 0.056%. On the headline it is under 0.01 points, so only the sentence is off.
- `methodology.md:112` describes the dividend defaults as fund yield ÷ 0.85 plus the fund's fee. For EFA that is 3.21 / 0.85 + 0.32 = 4.10 (default 4.0), and for EEM 1.82 / 0.85 + about 0.70 = 2.84 (default 2.8). Both are rounded down rather than to nearest; the effect is under 0.01 points. Fund fees here are from memory, not checked.

## Defaults checked

"Verified" means I read the figure at the cited source during this review. "Plausibility" means I judged it from memory or arithmetic only.

| Default | Value in code | What the doc cites | What I found | Status |
| --- | --- | --- | --- | --- |
| Real bond yield | 2.0% | "Set below" DFII10 of 2.78% on Nov 10, 2026 | FRED DFII10: 2.78 (Nov 10), 2.86 (Nov 12), 2.73 (Nov 25) | Cited figure verified; default is 0.78 below it (finding 2) |
| Equity risk premium | 4.0% | Damodaran, Nov 1, 2026: 3.79 / 4.01 / 4.41 | Damodaran's home page: 4.41% (trailing 12 months, adjusted payout), 3.79% (trailing 12-month cash yield); premiums are 0.22 higher against his adjusted risk-free rate, which gives the 4.01 | Verified. Note 4.01 is measured against a risk-free rate 0.22 lower than the Treasury yield, so it pairs with TIPS minus 0.22, not raw TIPS; immaterial at a default of 4.0 |
| US CAPE | 40 | multpl.com 40.1, Nov 12 | multpl.com refused the connection. News reports give 39.70 at the Nov 10 close and 41.04 on Oct 28 | Corroborated by secondary sources, not verified at source |
| Canada / developed / emerging CAPE | 25 / 21 / 18 | Estimated from trailing P/E (XIC 21.7, EFA 19.3, EEM 18.2) | A search snippet shows XIC P/E 20.70 in July 2026. Emerging CAPE (18) is at or below its trailing P/E (18.2), which fits flat emerging-market earnings but not the 1.075 uplift applied to it | Plausibility |
| Dividend yields | 2.0 / 1.1 / 4.0 / 2.8% | XIC 1.94, IVV 1.11, EFA 3.21, EEM 1.82, grossed up | Arithmetic: 1.94 + 0.06 = 2.00; 1.11 + 0.03 = 1.14; 3.21/0.85 + 0.32 = 4.10; 1.82/0.85 + 0.70 = 2.84. A search snippet shows XIC trailing yield 1.99% in July 2026. Fund pages for Nov 12 not retrieved | Plausibility; arithmetic consistent to within 0.1 |
| Target CAPE | 20 / 25 / 20 / 15 | Judgment; Shiller medians 16.5, 20, 26.5 | Not recomputed from Shiller's file | Plausibility |
| Real earnings growth, net buyback | 1.5/2.0/1.2/3.5; 0.5/1.0/0.5/−1.5 | Judgment | Implied real per-share growth: Canada 2.0, US 3.0, developed 1.7, emerging 2.0. The US figure is at the optimistic end of its long-run record; the doc labels it judgment | Plausibility |
| Region weights | 30 / 45 / 18 / 7 | VEQT fact sheet | Not fetched; consistent with VEQT's known mix | Plausibility |
| CAPE half-life | 10 yrs | Shiller AR(1) table | Recomputed half-life = ln 0.5 / ln ρ: 7.3, 7.7, 10.3, 13.2 for ρ = 0.909, 0.914, 0.935, 0.949 (doc: 7.2, 7.7, 10.3, 13.3; rounding of ρ). Kendall correction 0.909 + (1 + 3 × 0.909)/142 = 0.935 | Arithmetic checked; estimates themselves not re-run |
| Long-run real return | 5% | DMS yearbook, JST | Matches my recollection of the global figure since 1900 | Plausibility |
| MER | 0.20% | VEQT | Search results: management fee cut to 0.17% effective Nov 18, 2025; older pages show MER 0.24 to 0.25% before the cut | Plausibility |
| Withholding drag | 0.14% | VEQT in a TFSA or RRSP | 0.21% by the tool's own 15% convention; one external estimate of 0.22% | Plausibility; looks low (finding 4) |
| Inflation | 2.1% | FP Canada guidelines | Matches my recollection; PDF not re-read | Plausibility |
| Volatility | 13% | "roughly 12 to 14%" | Reasonable for unhedged global equity in CAD | Plausibility |
| Doc result line | 4.2% real, views 3.2 to 5.7%, 6.4% nominal, 7.2% arithmetic | methodology.md:126 | Engine output: 4.2166, 3.1970 to 5.6600, 6.4051, 7.1849 | Reproduced |
| Preset table | 4.2 / 4.8 / 3.7% | methodology.md:85-87 | 4.2166 / 4.8278 / 3.7190 | Reproduced |

## Test gaps

- No test types into a field key by key. Every component test and the e2e test set a complete value in one event, so the keystroke defects in finding 1 are invisible to the suite. A `user-event` test that types `-0.5` and one that backspaces a decimal would have caught them.
- No test for "Reset to defaults" (I ran it by hand in the scratch test: it restores 4.2%, clears storage, and recovers from a paused state).
- No test that the page copes with saved inputs that are numeric but out of range (I ran it: horizon 0, half-life 0 and all weights 0 in storage give the "Complete the inputs" notice and the three errors, no crash).
- No engine test at the validation limits (horizon 5 and 60, half-life 1 and 100, CAPE 5 and 80), and none for negative real yield flowing through to the headline.
- `weightedMean` returning 0 when all weights are zero is untested. It cannot be reached from the page, since validation requires the weights to add to 100.
- The constant 1.075 is tested only against itself (`1.075 / 38`), so nothing ties it to the stated derivation.
- The e2e test checks one edit (half-life 100 gives 4.4%). It does not cover presets, an invalid state, or reload persistence.
- Tests that exist and do check what matters: the documented US example (end CAPE 26.51, drag −1.36%), the cost subtraction on headline and range, the nominal and arithmetic conversion, the preset results 4.2 / 4.8 / 3.7, and the result table's figures.

## Checked and found correct

- **Yield + growth.** Dividend yield + net buyback yield + real growth of total earnings, the Grinold–Kroner form with the multiple held constant. Buybacks are not counted twice because growth is of total, not per-share, earnings, and the field help says so. All three terms are real. US: 1.1 + 1.0 + 2.0 = 4.1%.
- **CAPE reversion.** Share of the log gap closed = 1 − 0.5^(H/L); end CAPE = now^(1−s) × target^s; drag = (end/now)^(1/H) − 1, a compound annual rate over the horizon. US by hand: s = 0.875, end = exp(0.125 × ln 40 + 0.875 × ln 25) = 26.51, drag = exp(ln(26.51/40)/30) − 1 = −1.36%. Engine: 26.513 and −1.3615%. Target equal to current CAPE gives zero drag.
- **Earnings yield.** 1.075 / CAPE as a fraction; US 2.6875%. The uplift is applied in the right direction (earnings today are higher than the 10-year average, so the yield goes up).
- **Bond + premium.** Real yield + premium, both in percent, converted once. Using a TIPS yield rather than a nominal one keeps the view real; inflation is added only at the end.
- **Real against nominal.** No view mixes a nominal yield with real growth. Inflation enters once, as (1 + real)(1 + inflation) − 1: 1.042166 × 1.021 − 1 = 6.405%.
- **Compound against arithmetic.** Everything is compound until the last step; the arithmetic figure is a lognormal conversion at the nominal volatility (6.405% becomes 7.185% at 13%, a gap of 0.78, close to σ²/2 = 0.85). The doc discloses that treating yield + growth as compound is a convention.
- **Weights.** View weights and region weights are each divided by their own total, so a zero weight simply drops that view or region. Blending views per region and then regions gives the same answer as blending regions per view and then views. Portfolio by hand: 0.30 × 4.530 + 0.45 × 4.105 + 0.18 × 5.475 + 0.07 × 5.208 = 4.556%; less 0.34% costs = 4.216%.
- **Costs.** MER + withholding subtracted once from the blend and from each view in the range. The dividend yields are grossed up for withholding so it is not counted twice.
- **Units.** Percent in the inputs, fractions in the engine, one conversion each; CAPE, horizon and half-life are not converted.
- **Edge inputs.** Validation keeps CAPE in 5 to 80, horizon in 5 to 60 and half-life in 1 to 100 and requires both weight sets to add to 100 (±0.01), so zero or negative CAPE, a zero horizon (which would give NaN in the drag) and all-zero weights never reach the engine. The engine runs only on the last valid inputs.
- **State.** The result is computed during render from the last valid inputs; an invalid edit shows "Update paused" and keeps the previous result and its labels consistent (the result block reads its labels from the same last valid inputs). Preset buttons show figures from the same inputs. Reset clears storage and restores the defaults. Malformed JSON and non-numeric saved fields fall back to defaults.
- **The range line** ("The five views range from 3.2% to 5.7%") includes views whose weight is zero. That is what the doc specifies and what the sentence says, so it is not a defect, but under Planner-style or Asset-manager-style the range is wider than the views actually in the blend.
- **Preset import.** This tool has no preset file import or export; `presetFile.ts` is used only by rent-vs-buy.
- **Copy against engine.** The result footnote, the weight help texts, the notes and the doc all describe the same five formulas the engine computes. View names are used consistently.

## Could not check

- Anything in a real browser: layout, the mobile "jump to result" bar, focus order, the info popovers, and whether the keystroke defects in finding 1 behave identically outside jsdom (the mechanism is in the code, so I expect they do).
- The Playwright test and the production build were not run.
- multpl.com (connection refused), so the US CAPE of 40.1 on Nov 12 rests on news reports of 39.70 on Nov 10.
- The Nov 12 yields and P/E ratios on the iShares fund pages, VEQT's current MER and regional split, and the source of the 0.14% withholding figure.
- The AR(1) estimates on Shiller's data, the Shiller CAPE medians, the JST variance ratio of 0.91, and the claims about other institutions' methods in the doc.
- Screen-reader behaviour for finding 6.
