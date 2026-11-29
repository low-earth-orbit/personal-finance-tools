# Review: /allocator ("Where to invest: TFSA, RRSP or Non-Reg?")

Reviewed 2026-11-28/29 on branch `fix/rent-vs-buy-preset-refresh`. Engine findings were executed in a throwaway Vitest file (since deleted). UI findings come from reading the code and from jsdom renders of the components; the dev server, a real browser, `npm run build` and Playwright were not run, as instructed.

## Verdict

The tax engine and the 2026 constants are sound: every bracket, rate, credit and limit I could look up matches a published source, and the account ledgers put TFSA and RRSP on a fair after-tax footing. The weak part is the optimizer. It only ever tests moves of one grid step, so whenever the best RRSP deduction has to reach more than one step down to a band of higher marginal tax (the Ontario health-premium steps, the Ontario low-income tax reduction, the BC reduction phase-out) it reports "all TFSA" or "deduct now" when a different split is worth more under its own model, by a few hundred dollars typically and up to about 5% of the result in the worst case found. The rest are display and state defects: rounded instructions that exceed the room the user entered, a refund figure quoted in retirement-year dollars beside a timeline that shows the real cheque, and saved state that silently changes what is being computed.

Amounts below are in the engine's real (today's) dollars at retirement unless marked nominal. "w" is the entered RRSP withdrawal tax rate. Unless stated, the other inputs are the tool's defaults (age 35 to 65, Ontario, modest income curve, 5.51% return, 2.1% inflation, 2% yield, 15% capital-gains rate).

## Findings

Findings fixed in the working tree after the review have been removed (2026-11-29); the remaining findings keep their original numbers so cross-references still hold.

### 1. The optimizer misses better splits when the higher tax band is more than one grid step below income

- Severity: high. The recommended account can flip entirely (all TFSA where mostly RRSP is better). In dollars the loss is modest: usually 0.4% to 1.8% of the retirement value, up to 5.4% in the worst case found.
- Where: `src/utils/allocator/allocate.ts` lines 312-326 (`bestAddition`) and 328-363 (`improveByExchange`); grid sizes at lines 45-60.
- Established: reproduced.

What happens. The search builds the plan by adding one grid unit at a time (the unit is at least $1,000 on the first pass) to whichever bucket gains most, then tries swapping one unit between two buckets, at grids shrinking to $1. It never tries a move of two or more units. A deduction's value is not smooth in Ontario and BC: just below some incomes sits a narrow band where each dollar deducted saves much more tax (25 percentage points extra across the $600 health-premium steps at $48,000 and $72,000; about 30% instead of 19% in the Ontario tax-reduction zone below roughly $24,870). If the first $1,000 of RRSP deduction does not reach the band, that $1,000 looks worse than TFSA, so the search stops at "no RRSP" and never sees that $2,000 or more would have paid. Finer grids do not help, because a smaller step reaches even less far.

Scenario A (default withdrawal rate of 30%). Ontario, income $74,000, lump sum $10,000, everything else default.

- Tool: all $10,000 to TFSA, value 26,794 (nominal $49,981).
- Alternative: TFSA $8,000, RRSP $2,000 deducted now, value 27,024 (nominal $50,410). Better by 230 real, $429 nominal, 0.86%.
- Hand check: a $2,000 deduction takes income from $74,000 to $72,000. The first $1,400 saves 29.65%, the last $600 saves 54.65% (the health premium falls from $750 to $600). Refund $743, or 37.2% of the contribution, against a 30% withdrawal rate. The first $1,000 alone refunds only $296.50 (29.65%), which is why the search turns away.
- The result jumps with income: at $72,500 the tool recommends RRSP $500 (value 27,068), at $73,000 RRSP $1,000 (27,094), and at $73,500, $74,000, $75,000 and $76,000 nothing in the RRSP (26,794 each). The same $230 is lost at lump sums of $5,000 (1.72%) and $20,000 (0.43%).

Scenario B. Ontario, income $50,000 flat, lump $5,000, w = 20%. Tool: all TFSA, 13,397. Alternative: TFSA $3,000 and RRSP $2,000 deducted now, 13,638. Better by 241 (1.80%). The refund on $2,000 is $531 (26.6%); on the first $1,000 it is $190.50 (19.05%).

Scenario C. Ontario, income $32,000 flat, lump $20,000, w = 20%, default room. Tool: all $20,000 to TFSA, 53,588. Alternative: TFSA $7,000 and RRSP $13,000 deducted now, 54,221. Better by 633 (1.18%). The refund on $13,000 is $3,073 (23.6%); on the first $1,000 it is 19.05%.

Scenario D (deduction timing). Ontario, income $32,000, default "modest" curve, lump $5,000.

- w = 20%: tool says all TFSA (13,397). RRSP $5,000 with the whole deduction claimed next year is worth 13,817, better by 420 (3.14%).
- w = 15%: tool says RRSP $5,000 deducted now (13,743). The same contribution claimed at age 36 is worth 14,487, better by 744 (5.41%).
- At $30,000 income the tool does find the claim-next-year plan (14,912), so the answer flips between two nearly identical users.
- Caveat: the timing gains rest on the model's own assumption that the user makes new RRSP contributions of 18% of income next year (see finding 4). Scenarios A to C and E do not depend on that assumption.

Scenario E. BC, income $46,000 flat, lump $20,000, w = 20%. Tool: TFSA $7,595 and RRSP $12,405 (53,953). All $20,000 to RRSP is worth 54,234, better by 280 (0.52%).

Breadth. In a brute-force scan of 1,200 combinations (Ontario and BC, flat income, deduct-now plans only, $1,000 steps) the tool was beaten by more than 0.05% in 43. A second scan of 160 random mixed inputs found 3 misses, all at Ontario income $30,000, the worst 3.7%.

What it should do. Before the local search, evaluate a coarse exhaustive grid over (TFSA amount, RRSP-deduct-now amount), for example 41 by 41 points, and start from the best; or let the exchange step try multiples of the grid unit (2, 3, 5, 10 units and "up to the next bracket or premium edge"). The methodology file already says the search is "not a proof of the global continuous optimum", but the page only says "The optimizer chooses...", and the existing tests compare against exhaustive search only at a $20 lump and at five $1,000 units, never near a premium step.

### 2. The rounded "Do now" list can tell the user to exceed the room they entered, and to claim more deduction than they contribute

- Severity: medium (the engine respects room; only the displayed instruction is wrong, but it is the instruction the user acts on, and TFSA over-contributions are penalised at 1% a month with no buffer).
- Where: `src/components/allocator/AllocationSplit.tsx` lines 50-69 (`roundedRows`) and line 100 (`displayDeductNow`).
- Established: reproduced by rendering the result component.

Scenario. Defaults, but TFSA room $20,050 and RRSP room $29,950. The engine returns TFSA $20,050 and RRSP $29,950. The page shows "Contribute about $20,100 to TFSA" ($50 over the entered room), "Contribute about $29,900 to RRSP", and "On your 2026 tax return, claim about $30,000 of RRSP deductions" ($100 more than the contribution shown, and $50 more than the RRSP room). Second case: lump $27,040, TFSA room $7,000, RRSP room $20,060 shows "Contribute about $20,000 to RRSP" and "claim about $20,100".

Cause. Each account is rounded to the nearest $100, the rounding difference is pushed onto the largest row, and the deduct-now figure is rounded separately from the RRSP row. Nothing caps a row at the entered room.

What it should do. Round registered rows down, never above the entered room, and let non-registered or the largest unconstrained row absorb the difference; derive the deduction figure from the displayed RRSP row (or cap it at that row).

### 3. The refund sentence quotes the refund in retirement-year dollars, contradicting the timeline above it

- Severity: medium (a materially wrong-looking number on the default screen; the split is unaffected).
- Where: `src/utils/allocator/allocate.ts` line 409 (`refundTotalNominal = evaluation.refundTotal * deflator`); shown at `src/components/allocator/AllocationSplit.tsx` lines 284-289.
- Established: reproduced (default inputs).

Scenario. With defaults the single refund is $12,103, arriving in 2027. The timeline row shows "2027 ... $12,100". Two blocks lower the page says "Projected refunds of about $23,000 are additional invested cash, not part of the split above." The $23,000 is the same refund re-expressed in 2056 dollars (12,103 multiplied by thirty years of inflation, 1.021^30 = 1.8654, gives 22,578). No one will receive $23,000 of refunds, and "additional invested cash" reads as a cash amount.

The methodology file's "Display basis" section says total refunds are shown this way, so this is deliberate, but the result contradicts the timeline on the same screen. It should show the sum of the refund cheques as they arrive (here about $12,100), or drop the sentence when the timeline already lists them. Related: when there is no RRSP at all the sentence still renders as "Projected refunds of about $0 are additional invested cash" (reproduced, income $74,000, lump $10,000).

### 4. For low incomes, "claim the deduction in a later year" comes entirely from the assumed 18% future contributions, and the stated reason is wrong

- Severity: low (the assumption is documented in the methodology and disclosed under the tax assumptions; flagged because here it reverses its stated purpose and the explanation on the page is false).
- Where: `src/utils/allocator/allocate.ts` lines 10-15 and 85-117 (fresh-room floor); copy at `src/components/allocator/AllocationSplit.tsx` lines 228-233.
- Established: reproduced (numbers); cause traced.

Scenario. Ontario, income $30,000, lump $5,000, w = 15%. Tool: contribute $5,000 to RRSP and claim it all in 2027; refund $1,503 (30.1%); value 14,912 versus 13,743 if claimed now (refund $952, 19.0%). The 30.1% arises only because the model assumes the user also contributes and deducts a fresh $5,400 (18% of income) in 2027, which pushes the carried claim down into the Ontario tax-reduction zone. A $30,000 earner who does not make that new contribution gets about 19% next year, the same rate as now but a year late, so waiting is strictly worse. The methodology says the floor "prevents the optimizer from ... overstating the benefit of deferring"; for incomes of roughly $26,000 to $37,000 in Ontario it creates the benefit instead. With flat income (Ontario $26,000, lump $10,000, w = 20%) the tool still spreads claims over ages 36 to 41, and the page explains "Some deductions wait because the entered income path produces more valuable future claim years", which cannot be true of a flat path.

What it should do. At minimum reword the reason ("assumes you keep contributing about 18% of income to your RRSP each year"). Better: only let a carried claim earn more than the same claim made now when the gain survives without the fresh-room assumption, or offer a "no future RRSP contributions" switch.

### 5. Saved portfolio presets keep the old return, so returning users see one rate and get another

- Severity: medium for affected users (headline value off by 4.6%), none for new users.
- Where: `src/utils/allocator/storage.ts` lines 15-27 and 47-51 (`migrateInput`); label at `src/components/allocator/InputForm.tsx` lines 235-238.
- Established: reproduced (`migrateInput` and engine); the label is traced from code.

Scenario. The tool shipped on 2026-06-14 with Balanced (60/40) = 5.67%. On 2026-11-15 (#90, then #93) the presets became computed values and Balanced is now 5.51%. Anyone who used the tool in between has `{portfolioPresetId: "balanced", portfolioReturn: 5.67}` saved. On their next visit `migrateInput` keeps 5.67, the dropdown reads "Balanced (60/40) · 5.5%", the return field is hidden because the preset is not "custom", and the engine runs at 5.67%: projected value $254,581 nominal instead of $243,403. The same will happen every time the capital-market assumptions are refreshed. `migrateInput` should reset `portfolioReturn` from the preset table whenever the saved preset is not "custom".

### 6. The "review your inputs" gate disappears after any edit plus a reload, and a field left empty comes back as the default

- Severity: low.
- Where: `src/components/allocator/Main.tsx` line 24 (`hasStarted` starts from `hasSavedInput()`) and line 91 (`saveInput(next)` on every edit); `src/utils/allocator/storage.ts` lines 19-27 and 65-72.
- Established: reproduced in jsdom (mounted `Main`, edited, remounted with a stub worker).

Scenario. A first-time visitor sees the idle state and the "Show split" button. They change one field, or clear the RRSP room field to retype it, and reload without pressing the button. On reload there is no "Show split" button, a calculation starts immediately, and the cleared RRSP room field shows $40,000 (the default) because the empty value was saved as "" and `migrateInput` replaces any non-number with the default. The user gets a split for an RRSP room they never entered, with no review step. Either save only once the user has pressed "Show split" (and on valid edits after that), or store the "started" flag separately from the inputs.

### 7. Extreme but valid inputs run for tens of seconds with only a spinner

- Severity: low.
- Where: `src/utils/allocator/allocate.ts` lines 17-22 and 328-363; `src/workers/allocationWorker.ts` (no progress messages); loading state in `src/components/allocator/Result.tsx`.
- Established: reproduced in Node (not in a browser worker).

Observed: age 18 to 100, lump $3,000,000, RRSP room $3,000,000, TFSA room 0, income $40,000, fast curve, w = 5%: 83 seconds. Age 18 to 100, lump $999,999, income $30,000, custom 4% growth for 82 years: 37 seconds. Age 25 to 65, lump $500,000, RRSP room $500,000, income $60,000, fast, w = 15%: 2.6 seconds. Defaults: 20 to 60 ms. The cost grows with the number of possible claim years times the number of exchange rounds. The page stays usable (work is in a worker and is cancelled on the next edit), but there is no progress, timeout or message. A cap on claim years searched, or a "still working" note after a few seconds, would do.

### 9. Deductions worth nothing are still presented as "claim now" with a refund rationale

- Severity: low (needs a withdrawal rate near 0%).
- Where: `src/utils/allocator/allocate.ts` lines 85-117 and 312-326 (zero-value claims tie and fall to the current year); `src/components/allocator/AllocationSplit.tsx` lines 203-210 and 222-226.
- Established: reproduced.

Scenario. Income $10,000 flat, TFSA room 0, RRSP room $50,000, w = 0%. The page says "Contribute about $50,000 to RRSP. On your 2026 tax return, claim about $50,000 of RRSP deductions", gives the reason "RRSP deductions create modeled tax refunds", and then "Projected refunds of about $0". A $50,000 claim against $10,000 of income below the basic personal amount saves nothing; the honest instruction is to contribute and not claim. Suppress the claim line and the refund reason when the modelled refund for that claim is zero.

### 10. Methodology names two income curves differently from the page

- Severity: low.
- Where: `docs/allocator/methodology.md` line 60 ("Income stays flat", "Slow career growth", "Moderate career growth") versus `src/utils/allocator/presets.ts` lines 17-34 ("Flat", "Modest career growth", "Strong career growth").
- Established: traced. Rates and periods agree (0%, 1%, 2%, 3% for 15 years); only the names differ.

### Notes (documented simplifications, not counted as defects)

- Default result leaves half the TFSA room empty. Defaults give TFSA $10,000 of $20,000 room, RRSP $40,000. The other $10,000 of TFSA room is being held for next year's $12,100 refund, because room is modelled as static (disclosed: "Room is static and does not accrue annually in this version"). Reproduced: with static room the tool's split is worth 130,483 against 126,949 for TFSA $20,000 / RRSP $30,000. If $7,000 of new TFSA room is allowed for 2027, the tool's split still wins at w = 30% (131,750 against 131,167) but loses at w = 35% (126,392 against 127,148) and w = 40% (121,033 against 123,129), where the tool still recommends it. The "Why this split" list never says the unused TFSA room is reserved for the refund, which is the one line that would make the default result make sense to a reader.
- Refund timing. The lump sum gets a full first year of growth and the refund arrives mid-way through the following year, so a refund is worth about 93% of its face value relative to the contribution. A 31.5% refund therefore competes as roughly 29.3% against the withdrawal rate. Documented in the methodology; the page says "arriving the following year" but not that the contribution is treated as made on 1 January. Only knife-edge cases flip.
- `TAX_YEAR = 2026` is hard-coded (`src/utils/allocator/taxConstants.ts`) and drives the copy and the timeline years. Correct today; it needs a manual bump with the 2027 constants.
- Retirement age may be as high as 100 with no RRIF conversion at 71 or minimum withdrawals. Not listed under "Not modeled".

## The lead about `Number()` on every keystroke (Main.tsx line 87)

It does not bite here. Reproduced in jsdom by mounting `Main` and typing: "2.55", "30.05", "0.05", "12.505" and "85000.50" all appear in the field as typed and are saved as 2.55, 30.05, 0.05, 12.505 and 85000.5. A typed minus sign is dropped ("-2" becomes "2"), but that is the field's own `allowNegative={false}`, and every allocator field has a minimum of 0, so nothing legitimate is lost. This was not checked in a real browser. The real consequence of that handler is finding 6 (an emptied field is stored as "").

## Tax constants checked

All in `src/utils/allocator/taxConstants.ts` unless noted. "Verified" means I found the figure in a published source during this review.

| Constant | Value in code | Source value | Status |
| --- | --- | --- | --- |
| Tax year | 2026 | Current year | Correct for today |
| Federal brackets | 58,523 / 117,045 / 181,440 / 258,482 | Same (CRA, BDO Tax Facts 2026, TaxTips) | Verified |
| Federal rates | 14 / 20.5 / 26 / 29 / 33% | Same | Verified |
| Federal basic personal amount | 16,452 max, 14,829 min, phased 181,440 to 258,482, credit at 14% | Same (BDO, CRA) | Verified |
| Ontario brackets | 53,891 / 107,785 / 150,000 / 220,000 | Same (TaxTips, EY, KPMG) | Verified |
| Ontario rates | 5.05 / 9.15 / 11.16 / 12.16 / 13.16% | Same | Verified |
| Ontario basic personal amount | 12,989 | Same | Verified |
| Ontario surtax | 20% over 5,818, plus 36% over 7,446 | Same (TaxTips, KPMG) | Verified |
| Ontario tax reduction | basic amount 300, reduction = 2 x 300 less tax | 300 (TaxTips) | Verified |
| Ontario health premium, 20,000-25,000 and 36,000-38,500 at 6%, top step 200,000-200,600, max 900 | `tax.ts` lines 34-46 | Same (CRA T4032-ON 2026, ontario.ca) | Verified |
| Ontario health premium, 48,000-48,600 and 72,000-72,600 at 25% (600 and 750 levels) | `tax.ts` lines 34-46 | Not shown in the pages I retrieved; matches the statute as I recall it | Unverified |
| New Brunswick brackets | 52,333 / 104,666 / 193,861 | Same (TaxTips, KPMG) | Verified |
| New Brunswick rates | 9.4 / 14 / 16 / 19.5% | Same | Verified |
| New Brunswick basic personal amount | 13,664 | Same | Verified |
| BC brackets | 50,363 / 100,728 / 115,648 / 140,430 / 190,405 / 265,545 | Same (gov.bc.ca) | Verified |
| BC rates | 5.6 / 7.7 / 10.5 / 12.29 / 14.7 / 16.8 / 20.5% | Same; lowest rate raised from 5.06% to 5.60% by Budget 2026 (gov.bc.ca, EY, KPMG) | Verified |
| BC basic personal amount | 13,216 | Same (gov.bc.ca, KPMG) | Verified |
| BC tax reduction | max 690, starts 25,570, phase-out 3.56% | Same in Budget 2026 summaries (EY, PwC, KPMG) | Verified as budget measure; enactment not confirmed |
| RRSP rate and dollar limit | 18%, 33,810 | 33,810 for 2026 (CRA limits table) | Verified |
| New TFSA room for 2026 | not in code (room is user-entered) | 7,000 | Not applicable |

The constants are internally consistent: all are 2026 values, and no 2025 figure was found among them.

## Test gaps

- `src/utils/allocator/allocate.test.ts` compares the optimizer with exhaustive search only at a $20 lump and at five $1,000 units. No test at a realistic lump compares against a coarse exhaustive grid near a health-premium step or reduction zone, which is why finding 1 passes the suite. A test at Ontario $74,000 with a $10,000 lump expecting value of at least 27,024 would fail today.
- `src/components/allocator/Result.test.tsx` asserts headings only. Nothing checks that displayed amounts stay within entered room, that the deduction line does not exceed the RRSP line, or what the refund sentence shows (findings 2, 3, 9).
- There is no test for `Main.tsx`: the idle gate, save-on-edit, reload behaviour, the stale-response guard and the "updating" state are all untested. The e2e test (`e2e/app.spec.ts` lines 25-47) clicks "Show split" and checks two headings; it never reloads and never checks a split amount.
- `src/utils/allocator/storage.test.ts` does not cover a saved preset whose return differs from the current table (finding 5), nor out-of-range or empty saved numbers.
- No test covers run time for a long horizon with a large RRSP amount (finding 7).

## Checked and found correct

- Equal footing of accounts: the RRSP is credited with its refund, the refund is reinvested (TFSA room first, then non-registered), and the RRSP balance takes the flat withdrawal haircut. There is no pre-tax versus after-tax mix-up.
- Tax engine: bracket tax, the income-tested federal basic personal amount, Ontario surtax applied before the tax reduction, the reduction formula, health premium, BC reduction, each component floored at zero. Spot values match hand calculation (Ontario $100,000 marginal rate 31.48%; refunds in finding 1).
- A deduct-now claim is valued as the full tax difference across brackets, not as a point marginal rate.
- Real versus nominal: brackets and income are real, ledgers nominal and deflated once; carried deductions, entered TFSA room and a waiting refund are fixed nominal amounts.
- Non-registered ledger: cost base rises with contributions and reinvested after-tax distributions; terminal tax applies to positive gain only; distribution tax stacks on full salary.
- Room limits are respected by the engine and overflow goes to non-registered; zero room, zero income and tiny lumps return sensible plans (zero income: TFSA $20,000, non-registered $30,000; zero room: all non-registered).
- The final safeguard never returns carried claims worth less than claiming everything now.
- Worker handling: each request terminates the previous worker, a stale `requestId` is ignored, and the split is always rendered with the inputs it was computed from. "Updating" is shown while a newer input is pending.
- Decimal typing in the form (see the `Number()` section).
- Status messages use `aria-live="polite"`; invalid inputs open the section containing the error.

## Not checked

- Nothing was run in a real browser: no dev server, no build, no Playwright. Layout, focus order, screen-reader output and browser-worker timing are unverified. The run times in finding 7 are from Node.
- Whether BC's Budget 2026 tax measures have been enacted (the summaries I read describe them as budget proposals).
- The two middle Ontario health-premium steps were not confirmed against a source in this session.
- The optimizer was compared with brute force over deduct-now plans and single-year deferrals only. Plans that split claims over several years were not searched exhaustively, so finding 1 may understate the gap.
- Whether the flat withdrawal rate, missing OAS/GIS clawback, and other items in the "Not modeled" list are reasonable modelling choices; they are documented and disclosed, so they were not treated as defects.
- The full test suite, lint and type-check were not rerun, as instructed. No repository file other than this report was changed.
