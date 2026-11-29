# Review: `/glide-path` (Lifecycle Allocation)

## Verdict

I found no error in the engine's maths. The TypeScript engine and the Python engine give the same numbers when fed the same random draws, the bundled history matches a fresh Python re-derivation, and the default household reproduces the figures in the methodology doc. The defects are at the edges: well-funded plans under "Historical sequences" whose reported "preferred" weight is the midpoint of an exact tie with no warning, and a few low-severity copy and state issues.

UI findings come from reading the code and from rendering the real components in jsdom (Vitest + Testing Library). I did not run the dev server, a browser, or Playwright.

## Findings

Findings fixed in the working tree after the review have been removed (2026-11-29); the remaining findings keep their original numbers so cross-references still hold.

### 1. A saved out-of-range value in a collapsed section disables Generate with the error out of sight — low — traced

Where: `src/components/glide-path/InputForm.tsx:71` (sections start collapsed), `:275` (button disabled on any error).

The "Spending & risk" and "Simulation" sections start collapsed. A saved out-of-range value in one of them (e.g. β 0.5) disables Generate on load with the error inside a collapsed panel; the section header gives no sign of it. In jsdom the error node exists but only inside the closed panel. Fix: open the section that holds the first error, or mark its header.

### 2. "Historical sequences": well-funded plans tie exactly over a range of weights, are not flagged over-funded, and the midpoint is shown as the model's preference — medium — reproduced

Where: `src/utils/glide-path/engine.ts:754-771` (over-funded flag and best-constant pick), `:76` (`tieMiddleArgmax`), `src/components/glide-path/Result.tsx:391-393`, `:406-411`, `:414-424`, `:478-483`, `:586-595`.

The over-funded flag requires every constant weight from 0% equity upward to deliver the target. Under forward-block the bond-heavy weights do fail occasionally (historical bond sequences), so the flag stays off even when every weight from about 40% up funds the target in every simulated path. Those weights then tie exactly, and the reported constant is the middle of the tied range. The methodology doc documents middle-of-tie for plans it flags as over-funded (§1.5 "Overfunded plans and ties"); this case is a tie it does not flag.

Scenario: defaults with Current savings $5,000,000, Historical sequences, seeds 0 and 1.

- Constant allocation: 70%. Optimized path: 65% in every step. Both CE income $60,000 and 0.0% shortfall. `overFunded` is false.
- The "preferred" constant follows the Max equity setting, which shows it is a midpoint and not a preference: ceiling 100 gives 70%, 95 or 90 gives 65%, 80 gives 60%, 50 gives 45%. The optimized path gives constant 65 / 60 / 60 / 55 / 40 for the same ceilings.
- With the ceiling at 5%, shortfall is 0.14% and CE about $59,900, which is why the flag is off.
- $2,500,000: optimized path constant 55% (seed 0) or 70% (seed 1), constant 80%, CE $60,000 for both.
- The same $5M plan under Independent returns is flagged over-funded.

What the user sees (traced through `Result.tsx`): no "This scenario is over-funded" notice; a primary card "Model's preferred allocation — Constant 70%"; a second card "Alternative — Optimized glide path" that is a flat 65%; the reason "the optimized glide path is not clearly better"; and the "Low shortfall… these inputs have slack" notice. Nothing says the 70% is arbitrary.

Fix: flag the tie itself. If the best constant's utility is tied (the same 1e-12 rule) with a run of other weights, or the best constant and the optimized path both hit the target CE with zero shortfall, show the over-funded notice with the tied range ("anything from 40% to 100% funds the target in every path") in place of a single preferred weight.

How much this matters: the plan is safe either way, so the harm is a spurious recommendation, not a dangerous one. Less extreme plans do not tie exactly and behave as designed (e.g. age 55 with $2M, forward-block: constant 60%, CE $59,906, shortfall 0.16%).

### 4. Over-funded copy says "the middle of that tie" when the weight is not a tie midpoint; the two cards then show two different constants — low — reproduced

Where: `src/components/glide-path/Result.tsx:419-420` (reason text), `:391-393` (`glideIsConstant` compares against the constant card's weight), `:563-582` (alternative card).

Under Independent returns an over-funded plan is flagged by tolerance (CE within 0.5%), so the constants are near-tied, not exactly tied, and the reported weight is the best of them on that sample. Age 55 with $2,000,000, iid: seed 0 gives constant 30% and an optimized path of 25% in every step; seed 1 gives constant 25% and an optimized path of 35%. `overFunded` is true, CE $60,000 for all. A true tie midpoint over 0–100% would be 50%.

The user sees "this weight is the middle of that tie" beside 30%, and below it "Alternative — Optimized glide path" which is a flat 25%. Fix: when over-funded, show one card and say the weight is not meaningful, or word it as "one of many weights that deliver the target".

### 5. "Expected retirement balance" is the median-path balance — low — traced

Where: `src/components/glide-path/Result.tsx:222` and the drawdown tooltip at `:47-48`; computed by `deterministicAccumBalance` at `src/utils/glide-path/engine.ts:364-373`.

The figure compounds contributions at the geometric return of the chosen weights, which is the median path. The methodology doc calls it the "median retirement balance" (§1.2, line 151). The mean is higher (default plan: $1,135,646 shown; the arithmetic-mean balance at 80% equity over 30 years is several percent above that). The year-1 draw percentage is measured against the same figure. Fix: label it "Median retirement balance".

### 6. Editing a field and restoring it leaves the result marked stale — low — traced

Where: `src/components/glide-path/Main.tsx:177-180` (`computed.input !== input` compares object identity) and `:146-150` (every change builds a new object).

Change Current age 35 → 36 → 35 after generating: the result stays dimmed with "Inputs changed" and the re-roll button stays disabled, although the inputs equal the ones the result was computed for. Regenerating clears it. Fix: compare field values.

### 7. Engine docstring says forward-block honours the caller's return assumptions; it does not — low — traced

Where: `src/utils/glide-path/engine.ts:545-547` against `:639-645`.

In forward-block mode the `curve` argument and `input.inflation` are ignored: the bundle is pre-rescaled to the default curve at 2.1% inflation. The web app fixes both, so no user is affected. It would mislead a future caller that passes a custom curve. Python rescales at run time and does honour a custom curve (`--curve` with forward-block).

## TypeScript vs Python parity

What I compared, all on identical random inputs (I dumped the TypeScript samples to disk and fed them to the Python functions):

- **History bundle.** Reloaded pooled JST in Python and rescaled it to the forward anchors: matches `src/utils/jst/jstData.ts` to 2.8e-8 (float32 rounding), segment arrays identical. 2,212 observations, 22 country segments; equity mean 4.864% / vol 11.753%, bonds 1.807% / 5.387%, correlation 0.294. These equal the default curve's endpoints to about 1e-10. The TypeScript curve equals Python's `CMA_CURVE` exactly.
- **Simulation kernel.** 11 cases (default in both modes, seeds 0 and 2; γ 15 with flexibility 0.5; γ 1 with flexibility 1; a retire-at-55 bridge in both modes; 200% leverage in both modes; γ 0.5 with β 0.95): CE income equal to the dollar, balances, median bequest and income variability equal, shortfall rates equal to four decimals. Example: default iid seed 0, optimized path, TS $48,783 vs Python $48,782.5.
- **Optimizer.** 7 input sets × 2 modes × 3 seeds: the TypeScript schedule equals Python's `optimize_blocks` with 6 passes in all 42 cases.
- **Block bootstrap.** Same algorithm in both; measured restart rate 0.0995 (target 0.1), continuations wrap inside the country segment.

Differences found, all documented:

- The app runs 6 coordinate-ascent passes, Python 10–12 (doc §1.5). With 40 passes the schedule changed in 3 of 42 cases, all with 200% leverage, by one 5-point step in one or two blocks; the in-sample utility gain was at most 3.6e-4 relative. Not material.
- Python accepts a plan with zero accumulation years; the web form rejects retirement age ≤ current age. Python also keeps bequest weight, interval, inflation and the retirement ceiling as inputs.
- Different random generators and path counts, so end-to-end outputs differ by sampling noise only.

## Test gaps

- No test ties TypeScript to Python: nothing checks the bundle against a Python rescale, or the kernel on shared samples. A handful of pinned CE values from the comparison above would catch drift on either side.
- `engine.test.ts` runs at 200 paths and asserts ranges, shapes and monotonicity. No test pins a documented number (default household: best constant 80%, CE about $48.3k).
- No test for a partial tie under forward-block.
- `Main.test.tsx` mocks `InputForm` and `Result`, so no test types into the real form. `Result.test.tsx` covers the over-funded notice only with a hand-built result.
- `storage.test.ts` does not cover malformed JSON or out-of-range saved numbers. (The behaviour for malformed JSON is correct by reading: it falls back to defaults.)
- The bundle moment test allows ±0.0005; the actual agreement is about 1e-10.
- Nothing pins the 6-pass limit or the exact-tie rule in the optimizer.

## Checked and found correct

- CRRA utility including the log case at γ = 1, the CE inverse, discounting, the bridge consumption floor, and the $1 numeric floor: correct by reading and by parity. γ 1, 0.5 and 15 all run cleanly.
- Geometric-to-arithmetic conversion, real vs nominal handling, and the leverage formula (w·equity − (w−1)·real borrow cost, vol scaled by w).
- Mid-year contributions and withdrawals, 5-year block boundaries, the final block extending to the plan-until age: no off-by-one found.
- Default household matches the doc: iid best constant 80% on seeds 0–3; seed 0 CE $48,783 (path) vs $48,343 (constant), a 0.91% edge, so the constant is shown; seed 1 edge 1.29%, so the path is shown. Forward-block: 100% equity, CE $49.8k–$50.5k.
- Determinism per seed; the three samples (optimize, select, report) use distinct seeds.
- Edge inputs: zero savings and zero contributions (CE equals guaranteed income, shortfall 100%, funding ratio blank), a $100M target, one-year phases, flexibility 1 (shortfall 0, disclosed in the tooltip). No crash or NaN.
- Worker handling: one worker per run, request-id guard, cancel on any input change, re-roll disabled while stale or updating, worker errors reach an error state.
- Saved-state handling: malformed JSON, `null`, and non-number values fall back to defaults; removed settings are overwritten.
- The lead from other reviewers (converting field text to a number on every keystroke): `Main.tsx:148` does apply `+value` on each change, but typing is not affected. In jsdom with simulated typing, "0.97", "0.905", "1.0", "4.05", "10.0", "2.5", "35.5" and "100000.50" all kept their intermediate text ("0.", "4.0") and stored the right number. No field allows a minus sign.
- Not reported because documented: γ barely moves the answer at flexibility 0; shortfall reads near 0 at high flexibility; tent ties go to the retirement side; middle-of-tie for flagged over-funded plans; iid vs historical disagreement on the equity level.

## Could not check

- Anything that needs a browser: layout, focus order, the chart, real timing of the worker, memory at 50,000 paths, and the Playwright test (read, not run).
- The custom risk-aversion popover: in jsdom its dropdown went to `display: none` after the first edit while the field still accepted typing. I believe this is jsdom having no layout (Mantine hides a popover whose target it measures as detached), but I could not confirm in a browser. Worth a 10-second manual check: open Custom, clear the field, type 2.5.
- Python end-to-end runs at its own default path counts against the doc's tables (I ran the Python kernel and optimizer on TypeScript samples instead).
- The research sections of the methodology doc (§2–§4, real bonds, regime tests) were not re-derived; they are Python-only and outside what the app shows.
- A curiosity, not verified for effect: all three samples come from one counter-based generator, and at the 37th re-roll (seed 36) the selection sample starts 445,372 draws before the optimization sample, so about 35,000 draws overlap in a 60-year iid plan. Seeds 0–35 are disjoint.
