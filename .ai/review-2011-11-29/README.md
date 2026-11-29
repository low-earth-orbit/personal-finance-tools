# Tool review: summary

Reviewed at commit `cabdc23` (branch `fix/rent-vs-buy-preset-refresh`), 2026-11-28/29. Covers every tool except `/rent-vs-buy`. Each tool has its own report in this folder with full scenarios, numbers, test gaps and what was checked.

Updated 2026-11-29: findings fixed by the uncommitted changes in the working tree were removed from every report: whole-year age validation (retirement, allocator, glide-path), glide-path validation of hidden fields, the SWR historical −100% floor and notice, the SWR "fix the highlighted inputs" notice, and the retirement spending floor (the engine now cuts the flexibility % of total spending, as the screen says). Remaining findings keep their original numbers.

| Tool | Report | Verdict | High | Medium | Low |
| --- | --- | --- | --- | --- | --- |
| ACB calculator | [acb.md](acb.md) | Right for one brokerage, CAD, plain buys and sells; confidently wrong outside that, with no warning | 3 (+2 conditional) | 8 | 9 |
| Retirement | [retirement.md](retirement.md) | Engine sound; several places where the screen describes something other than what is simulated | 0 | 4 | 6 |
| Allocator | [allocator.md](allocator.md) | Tax engine and 2026 constants verified; optimizer can stop at a worse split | 1 | 3 | 5 |
| SWR | [swr.md](swr.md) | Default table correct (all 77 cells match brute force); problems at the input edges | 0 | 2 | 4 + minor |
| Glide path | [glide-path.md](glide-path.md) | No maths errors; TypeScript and Python agree on shared draws; edge-case UI defects | 0 | 1 | 5 |
| Expected return | [expected-return.md](expected-return.md) | Engine matches the doc and hand calculations; input typing bug and an undisclosed default | 0 | 2 | 5 |

Counts are each reviewer's own severity calls. Baseline at review time: typecheck, lint, 598 Vitest tests and 75 Python tests all passing.

## How findings were established

- **Reproduced** means the reviewer ran the code (a throwaway Vitest file, since deleted) and saw the result.
- **Traced** means followed by reading only.
- No dev server, browser, build or Playwright was run. UI findings come from reading code and from rendering components in jsdom, which has no layout and no Web Worker.
- The lead session independently re-checked: the allocator one-step optimizer, the ACB transfer-out and currency-total code, and the expected-return and SWR number conversion. Everything else rests on the reviewer's report.

## Fix first

Ranked by how likely a user is to act on a wrong number.

1. **ACB: transfer-out legs remove shares but leave their cost in the pool.** Buy 100 at $10, transfer 40 to a TFSA: the tool shows $16.67/share instead of $10. `src/utils/acb/parser.ts:799-807`. Reproduced. AGENTS.md lists this as a known limitation to surface in UI copy; no copy mentions it. An existing test (`parser.test.ts:956`) pins the current behaviour.
2. **ACB: US-dollar holdings are formatted and totalled as Canadian dollars.** The currency warning only fires when one symbol mixes currencies, so a USD-only holding is summed into "Total cost basis" unflagged. `src/components/acb/Main.tsx:239`, `:390`. Reproduced.
3. **ACB: the same security at two brokerages is not pooled when the tickers differ** (`VEQT.TO` vs `VEQT`), contradicting the "pooled across all brokerages" copy. `parser.ts:325-394`. Reproduced by the reviewer; not re-checked.
4. **Allocator: the optimizer only tries one grid step at a time, so it misses splits whose benefit starts more than a step away.** Ontario, $74,000 income, $10,000 lump: tool says all TFSA; $2,000 to RRSP refunds 37.2% (it crosses the $72,600 health-premium step) and is worth about $230 real more. 43 of 1,200 brute-force cases beaten by more than 0.05%; worst 5.4%. `src/utils/allocator/allocate.ts:328-363`. Reproduced.
5. **ACB, needs a real export to confirm:** a Wealthsimple sale with a negative quantity would add shares (`parser.ts:297-306`; the repo fixture uses positive quantities), and the IBKR parser reads trade columns by position, so a statement without an `Account` column parses into garbage (`parser.ts:434-456`).
6. **Typed minus signs and decimals are lost mid-edit.** The field value is converted to a number on every keystroke, so `-0.5` becomes `0.5` and editing `0.2` can produce `3`, with no error. Expected-return `src/components/expected-return/Main.tsx:30` and SWR `src/components/swr/Main.tsx:91` (a negative stock-bond correlation cannot be typed). Reproduced in jsdom. Allocator and glide-path use the same conversion but are not affected: their fields do not accept negatives, and decimals typed key by key kept their value.
7. **ACB: superficial-loss rule and splits are not mentioned anywhere in the UI,** and rows the parser does not recognise are dropped without a count. `src/components/acb/Main.tsx:284-291`, `parser.ts:212-229`.

## Patterns across tools

- **Saved inputs never migrate when defaults change.** After the 2026-11-15 preset refresh, returning users keep old values without being told: retirement (6.29/5.67 returns shown as "custom"), allocator (Balanced stays at 5.67% while the dropdown says 5.5%; result 4.6% high), expected-return (old defaults under a "Defaults as of Nov 12, 2026" banner). One shared versioned-migration step in storage would cover all three; `src/utils/inputMigration.ts` already exists.
- **Limitations documented in AGENTS.md or methodology docs but not shown to users.** ACB (transfer-outs, superficial loss, splits), retirement (guaranteed income starting while working is saved in full), expected-return (real bond yield default 2.0% presented as the US TIPS yield, which was 2.78-2.86% on the cited dates; worth 0.2-0.3 points on the headline).
- **Ties and noise presented as a recommendation.** SWR highlights the "best" mix by differences smaller than seed noise; glide-path's historical mode shows the midpoint of an exact utility tie as "Model's preferred allocation" for well-funded plans without flagging them over-funded.

## Test gaps worth closing with the fixes

- No test types into a field key by key; every component test sets a full value in one event, which is why item 7 passes the suite.
- No `Main.test.tsx` and no e2e coverage for `/acb`.
- Several retirement Monte Carlo assertions are vacuous or out of range (`src/utils/retirement/monteCarlo.test.ts:128, 160, 194, 204, 249`).

## Not covered

- Real-browser behaviour, Web Worker timing, layout and screen readers.
- Real broker export files for ACB (Wealthsimple, Questrade, IBKR); several ACB findings depend on their exact shape.
- CRA rules for ACB were applied from the reviewer's knowledge, not checked against CRA sources.
- `/rent-vs-buy`, by request.
