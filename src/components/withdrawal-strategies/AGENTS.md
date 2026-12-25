# Withdrawal Strategies Tool

Compares three retirement withdrawal methods over the same simulated markets: constant dollar (the reference), floor and ceiling, and guardrails (Guyton-Klinger). The user sets the stock/bond mix, retirement length, success rate, the floor and ceiling, and the guardrails parameters. Methodology: `docs/withdrawal-strategies/methodology.md`. The Python original, with more options, is `analysis/retirement/withdrawal_strategies.py`.

## Files

- `Main.tsx` — state container, persists via `src/utils/withdrawal-strategies/storage.ts` (`withdrawal_input`, `withdrawal_options`); runs `computeWithdrawalComparison` in `src/workers/withdrawalWorker.ts` (150ms debounce, `requestId`, main-thread fallback when `Worker` is missing, e.g. jsdom)
- `WithdrawalStrategiesApp.tsx` — `"use client"` wrapper, lazy-loads Main (`ssr:false`)
- `InputForm.tsx` — portfolio and plan, starting rate (each method's safe rate, or the same rate for all), floor and ceiling, guardrails (width, step, inflation-rule switch, no-cut years, largest total cut), capital market assumptions (collapsed)
- `Result.tsx` — safe rates (`FigureStrip`), deep-cut notice for guardrails, the measure-by-method table, `IncomeChart`, `JumpToResult`
- `IncomeChart.tsx` — one panel per method on a shared income axis: median line, 10–90% band, first-year income as a dashed line
- `Notes.tsx` — the three rules, the Guyton-Klinger defaults, the return model, limits

## Engine (`src/utils/withdrawal-strategies/`)

- `engine.ts` — `floorCeilingWithdrawal`, `guardrailsWithdrawal`, `simulate` (real dollars, mid-year recursion of the SWR engines), `successShare` + `safeRate` (bisection), `summarize` (income, cuts, money left), `incomeBands`, `generatePortfolioPaths` (the SWR tool's `generateHistoricalPaths`, mixed at the stock share), `computeWithdrawalComparison`
- `presets.ts` (defaults, `STRATEGY_LABELS`), `validation.ts` (skips the starting rate unless every method starts at the same rate; whole years), `storage.ts`, `types.ts`
- Markets are the historical-sequences model only. Constant dollar therefore matches the `/swr` table in historical mode (a test checks this), not its default simulated mode.
