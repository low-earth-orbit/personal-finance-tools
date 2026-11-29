# Review: Safe withdrawal rates (`/swr`)

## Verdict

The default table is right. Every one of the 77 cells matches a brute-force search over the same paths, an independently written generator reproduces the table within Monte Carlo noise, and the methodology's quoted numbers all check out. I found no high-severity defect.

The real problems sit at the edges: a negative correlation cannot be typed into the field (the sign is silently dropped), and the "best mix" highlight is decided by differences smaller than the table's own seed noise.

How things were established: engine claims were run in a throwaway Vitest file (since deleted) at the production 10,000 paths × 50 years unless stated. UI claims come from reading code, and where marked "reproduced in jsdom" from rendering the real `Main` component in Vitest. No dev server, browser, build or Playwright run was used.

## Findings

Findings fixed in the working tree after the review have been removed (2026-11-29); the remaining findings keep their original numbers so cross-references still hold.

### 1. A negative correlation cannot be typed; the minus sign is silently dropped

- **Severity:** medium
- **Where:** `src/components/swr/Main.tsx:91` (the field is set up to accept a minus at `src/components/swr/InputForm.tsx:65-66`)
- **Established:** reproduced in jsdom with the real component; not checked in a browser

**Scenario.** Clear the "Stock-bond correlation" field and type `-0.2`. The field ends up showing `0.2` and the table is computed for +0.2. Selecting the existing value and typing `-0.4` over it gives `0.4`. Editing an existing negative value also loses the sign: from `-0.05`, Backspace then `5` gives `5`.

**Why.** While the user is mid-entry the number input hands the handler the string `"-"`. Line 91 converts every non-empty value with `+value`, which turns `"-"` into `NaN`. The field is then re-rendered from `NaN` as empty, so the next digit starts a new positive number. Observed after typing `-`: the saved correlation is `null` (how `NaN` serialises).

**What still works.** Typing the number first and then putting the minus in front of it (`0.2`, caret to start, `-` gives `-0.2`), pasting `-0.25`, and the down arrow from `0` (gives `-0.05`).

**Why it matters.** The form accepts −0.9 to 0.9 and the sign changes the table a lot. At the other defaults, 90% success:

| Correlation | 60/40, 30 yrs | 60/40, 50 yrs | 40/60, 30 yrs |
| ----------- | ------------- | ------------- | ------------- |
| +0.3        | 3.92%         | 2.86%         | 3.81%         |
| −0.3        | 4.21%         | 3.13%         | 4.15%         |

The field does show the positive number, so an attentive user can see it, but nothing flags it.

**Instead.** Keep intermediate strings that do not parse to a finite number (`"-"`, `"-0."`) as typed and let validation flag them, converting only once the text is a number. The Expected stock returns tool uses the same `Number(value)` pattern on fields that allow negatives (`src/components/expected-return/Main.tsx:30`); I did not test it, but it is worth the same check.

### 3. The "highest rate for each horizon" highlight is decided by noise

- **Severity:** medium (misleading; the rates themselves are right)
- **Where:** `src/components/swr/Result.tsx:39,76-77,89`; path count at `src/utils/swr/presets.ts:10`
- **Established:** reproduced

**Scenario.** At the defaults the bold green cell in each column beats the runner-up by 0.004, 0.006, 0.011, 0.013, 0.003, 0.008 and 0.007 percentage points (20 to 50 years). The spread of a single cell across random seeds is 0.012 to 0.018 points. So which mix is bold depends on the seed.

Rerunning with 30 independent seeds (independent generator, same model), the best row at 90% success was:

| Horizon | Best row across 30 seeds       |
| ------- | ------------------------------ |
| 20 yrs  | 60/40 ×26, 70/30 ×4            |
| 25 yrs  | 70/30 ×20, 60/40 ×9, 80/20 ×1  |
| 30 yrs  | 70/30 ×27, 80/20 ×2, 60/40 ×1  |
| 35 yrs  | 70/30 ×16, 80/20 ×13, 90/10 ×1 |
| 40 yrs  | 80/20 ×27, 70/30 ×2, 90/10 ×1  |
| 45 yrs  | 80/20 ×26, 90/10 ×4            |
| 50 yrs  | 80/20 ×17, 90/10 ×13           |

At 99% it is the same picture (50 yrs: 50/50 ×17, 60/40 ×13).

A second, visible symptom: the comparison uses unrounded rates while the cells show one decimal, so two neighbouring cells can both read "3.9%" with only one of them bold.

**Instead.** Highlight every cell that rounds to the column's top displayed value (or is within about 0.05 points of the maximum), and word the legend as "about the highest". Raising the path count alone would not fix it; the top three or four rows are genuinely within a few hundredths of a point.

### 4. At 99% success the last displayed digit is not stable, especially in the historical model

- **Severity:** low
- **Where:** `src/utils/swr/presets.ts:10` (10,000 paths), `src/utils/swr/engine.ts:215`
- **Established:** reproduced

The 99% cell is the 100th-worst of 10,000 paths. Spread of a cell across 30 seeds:

| Model      | 90% success     | 99% success     |
| ---------- | --------------- | --------------- |
| Simulated  | 0.009–0.018 pts | 0.014–0.047 pts |
| Historical | 0.014–0.033 pts | 0.021–0.097 pts |

At 99% most 60/40 cells flip between two adjacent displayed tenths across seeds (sometimes three). The shipped historical seed happens to sit on the high side at 99%: it ranks 20th to 28th of 30 seeds in the cells I looked at, 0.02 to 0.06 points above the cross-seed mean (for example 0/100 over 50 years: 0.82 shown, mean 0.76). That is luck of the draw, not a bug, and the simulated table shows no such lean. The Notes section already warns that long historical horizons rest on few episodes. A higher path count for the 95% and 99% settings, or a line saying the 99% column is good to roughly ±0.1, would cover it.

### 5. High volatility inputs deliver less than the stated compound return

- **Severity:** low
- **Where:** `src/utils/returns.ts:15-26`, `src/utils/swr/engine.ts:80-89`
- **Established:** reproduced

The input is labelled a compound return. It is converted to an arithmetic mean with the lognormal formula, but yearly returns are then drawn from a normal distribution, whose compound return is lower for the same mean and volatility. With independent years and 20,000 paths, for a stated real compound stock return of 4.21%:

| Stock vol     | Realised compound return | Shortfall | 100/0, 30 yrs: as is → if matched |
| ------------- | ------------------------ | --------- | --------------------------------- |
| 12% (default) | 4.18%                    | 0.03 pts  | 3.75 → 3.76                       |
| 16%           | 4.14%                    | 0.07 pts  | 3.13 → 3.17                       |
| 20%           | 4.06%                    | 0.15 pts  | 2.56 → 2.62                       |
| 25%           | 3.83%                    | 0.37 pts  | 1.87 → 2.00                       |

Negligible at the defaults; about 0.1 points of safe rate on all-stock rows at 25%. The normal model is documented; this particular consequence is not. A calibration step that shifts the mean so the simulated compound return matches the input would remove it.

### 6. When the correlation is capped, the miss is large and the notice understates it

- **Severity:** low
- **Where:** `src/utils/swr/engine.ts:42-51`, `src/components/swr/Result.tsx:92-97`
- **Established:** reproduced

With stock VR 3, bond VR 0.5 and correlation −0.9, the shock correlation is capped at −0.99 and the simulated same-year correlation is −0.63, not −0.9. The first year has −0.90 (it is drawn from the stationary distribution with the target), and it drifts to −0.63 by year 49. The notice says the correlation "can't be matched exactly". The cap starts biting at correlation 0.7 with VRs 0.5 and 3 (0.6 is still fine). Reporting the correlation actually achieved would be more honest than "approximate"; it is a closed-form number.

### 7. The 80% and 90% settings read one path too low

- **Severity:** low (at most 0.007 points; invisible at one decimal)
- **Where:** `src/utils/swr/engine.ts:215`
- **Established:** reproduced

`Math.floor((1 - successRate) * paths)` is evaluated in floating point: `(1 − 0.9) × 10000` is 999.9999999999998 and floors to 999 instead of 1000; `(1 − 0.8) × 10000` floors to 1999. So at the default 90% the table reports the rate at which 9,001 paths survive rather than 9,000. Brute force agrees with the engine to 1e-15 at 85%, 95% and 99%, and differs at 80% and 90% by up to 0.0036 points (simulated, 100/0 over 50 years: 2.89004 against 2.89360) and 0.0067 points (historical, 100/0 over 40 years: 3.31176 against 3.31845). Use `Math.round`, or compute the index as `paths − Math.round(successRate × paths)`. The existing brute-force test cannot see this (see Test gaps).

### 9. Smaller items

All low, all traced from code unless noted.

- **Header and footnote can describe a different table for a moment.** `Result.tsx:51,102` print the live success rate, while the table is from the previous inputs until the 150 ms debounce and the computation finish. After clicking 99% the page briefly says "99% success" over the 90% table, with no loading indicator.
- **Withdrawal timing is not stated on the page.** The engine withdraws mid-year (documented in the methodology). On 60/40 over 30 years that gives 3.918%, against 3.886% for start-of-year and 3.944% for end-of-year (reproduced). The footnote ties the method to the Trinity study without saying which timing.
- **The Return model control has no accessible name.** The "Return model" heading is not associated with the radio group; in jsdom the group has neither `aria-label` nor `aria-labelledby` (`InputForm.tsx:173-182`). A screen reader announces two unlabelled radio buttons.
- **Results are not announced.** There is no live region around the table, and the spinner's `aria-label` sits on an element with no role (`Result.tsx:27`), so the "Calculating" state and the updated table are silent.
- **Emptying the inflation field shows a wrong hint.** `InputForm.tsx:111` compares the empty string numerically, so a blank field shows the "lower rates make your plan look more feasible" warning.

## Test gaps

- **The brute-force test cannot catch a quantile error.** `src/utils/swr/engine.test.ts:119-151` checks one cell, with 2,000 paths, to three decimals of a fraction (±0.05 percentage points). The off-by-one in finding 7 is 100 times smaller than that tolerance. A check of all cells at all five success rates, to 1e-9, runs in a few seconds and fails today at 80% and 90%.
- **Nothing tests that the simulated paths have the stated statistics.** The mean, volatility, VR(10) and correlation of generated paths are never measured; only the φ mapping and the final table are pinned. A wrong `√(1−φ²)` factor would be caught only through the pinned table values.
- **"Falls as the horizon lengthens" (`engine.test.ts:91`) cannot fail.** It is true by construction of the calculation, as is the success-rate version.
- **The correlation tests use 0.48** (`engine.test.ts:44,50`), a leftover; the tool's value is 0.3 / 0.29.
- **Few tests of extreme inputs.** Only the historical model's −100% floor is tested at high volatility; nothing covers the simulated model near the top of the accepted range.
- **`Main.tsx` has no test at all.** Typing into fields (finding 1), the debounce, stale worker replies, the worker-error fallback, the invalid-to-valid transition and Reset are all untested. The e2e test only checks that the default table renders.
- **No test for the path-count noise** that the highlight depends on.

## Checked and found correct

- **VR(10) to φ.** Matches an independent closed form to 8 decimals; strictly increasing over the search interval; round-trips. φ = −0.0584 for VR 0.9 and 0.2230 for VR 1.5, as documented; VR 1 gives exactly 0.
- **Simulated paths reproduce the inputs.** At the defaults: stock mean 4.86% (target 4.86%), volatility 11.74% (11.75%), VR(10) 0.904 (0.9); bonds 1.81% (1.81%), 5.40% (5.39%), VR(10) 1.502 (1.5); correlation 0.3003 (0.3). First and last years have the same volatility and correlation. At the VR bounds 0.5 and 3: 0.503 and 3.005, correlation 0.2997. Real compound returns 4.20% and 1.66% against the stated 4.21% and 1.67%.
- **The exact shortcut.** All 77 cells equal a brute-force bisection on the withdrawal rate to 1e-15 at 85%, 95% and 99%, in both models (80% and 90% differ only by finding 7).
- **An independent implementation agrees.** A separately written generator (different random number generator, different normal method, own AR(1) loop) over 30 seeds: the shipped table is within 0.016 points of the independent mean at 90% (largest deviation 1.3 standard deviations). An independently written block sampler agrees with the historical table within 0.020 points at 90%.
- **Horizon and timing.** With a constant return the engine equals the closed form to four decimals; at zero return it gives exactly 1/H (5.0000% at 20 years, 2.0000% at 50). No off-by-one.
- **Random streams.** The stock and bond streams are uncorrelated (0.0012) and their seeds are about 598 million draws apart, against 500,000 used. Identical inputs give identical tables.
- **Block bootstrap.** Mean block length 10.02 years; no step crosses a country or data-gap boundary; all 2,212 country-years are used evenly (184 to 288 times, mean 226). Sampled paths at the defaults have stock mean 4.88% and volatility 11.73%, correlation 0.296. The data are 22 runs because the 16 countries are split at gaps, as the methodology says.
- **Methodology numbers.** Defaults 60/40: 3.92% at 30 years, 2.86% at 50. Independent years: 3.90%. 0/100 at 30 years: 3.42% independent, 3.24% default. Historical model: 3.96 / 2.97, 3.77 / 2.72, 3.09 / 1.93. All match the document.
- **Table sanity.** No cell rises with horizon or with success rate, and none is negative or non-finite, across five input sets in both models, including negative real returns (0% nominal with 10% inflation gives small positive rates).
- **Saved state.** Corrupt JSON, `null` and non-numeric fields fall back to defaults.
- **Async logic, by reading.** Stale worker replies are discarded by request id, the result is cleared when inputs become invalid, and a worker error falls back to computing on the main thread. Switching to the historical model with an empty VR field correctly shows a table, since those fields are unused there (confirmed in jsdom).

## Not checked

- **Anything in a real browser.** No dev server, build or Playwright. Finding 1 was reproduced in jsdom with the real component, which is strong but not the same as Chrome; the visual and screen-reader items are from code.
- **The Web Worker path as executed.** jsdom has no Worker, so the tests ran the main-thread fallback. The staleness and error handling were read, not run.
- **The JST bundle against its source.** I took `src/utils/jst/jstData.ts` as given and did not regenerate it or compare it with the raw JST data.
- **Methodology §5.** Its comparison figures come from an uncommitted Python script at 100,000 and 20,000 paths. I reproduced the AR(1) rows within 0.02 points at 10,000 paths but could not rerun the bootstrap row as described.
- **The full test suite** was not rerun, as instructed.
