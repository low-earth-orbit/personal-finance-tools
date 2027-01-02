# AGENTS.md

## Quick Start

```bash
npm run dev          # dev server http://localhost:3000
npm run build        # static export → ./out
npm run lint         # ESLint flat config
npm run typecheck    # tsc --noEmit
npm run format       # Prettier (format:check to verify)
npm test             # Vitest + RTL
npm run test:e2e     # Playwright (auto-starts dev server)
python3 -m unittest discover -s analysis -p 'test_*.py' -v
```

`dev`/`build` set `NODE_OPTIONS=--max-old-space-size=8192`. Turbopack dev server grows over session — restart on OOM. Always use `npm run …`.

The Turbopack on-disk dev cache is disabled in `next.config.ts` (`turbopackFileSystemCacheForDev: false`): a corrupt cache twice made `next dev` unusable (runaway worker processes; `Can't resolve '@vercel/turbopack-next/internal/font/google/font'`). If dev ever misbehaves, stop it and `rm -rf .next`. Don't run `npm run build` against a `.next` that a dev server is using; build in a copy if you need both.

Types: **TypeScript** `.ts`/`.tsx`. Shared domain types: `src/types.ts`.

## Agent Workflow

**Claude plans, executes, and verifies.** One writer at a time.

**Scope discipline:** Match the user's requested surface. For narrow copy/UI/mechanical tasks, do not refactor adjacent code, update unrelated docs, or "fix" nearby stale tests unless needed to complete the request. Report unrelated failures separately.

**Worktree safety:** Start with `git status --short` before edits. Never revert or overwrite unrelated user changes. If touched files already contain user edits, work with them and keep the patch minimal.

### Task tiers

| Tier         | Examples                               | Planning                         |
| ------------ | -------------------------------------- | -------------------------------- |
| **trivial**  | lint fix, rename, label change         | none                             |
| **standard** | new feature, multi-file, test coverage | short plan (1 turn)              |
| **complex**  | finance engine, new tool, architecture | full plan + risks before editing |

No peer-review step: do not spawn reviewer/verifier subagents or second-opinion passes (token cost). Claude checks its own diff once and relies on the Definition of Done checks below; the user reviews the final diff.

## Definition of Done

- Run the narrowest relevant verification first: `npm run lint`, `npm run typecheck`, `npm test`, Python unittest, or targeted suites.
- Run `npm run format:check` before pushing or handing off a branch.
- For visible UI or interaction changes, run the dev server and verify in browser when feasible. If browser verification is blocked, say so explicitly.
- For build/export behavior, run `npm run build`.
- For e2e-sensitive flows, run `npm run test:e2e` or the relevant Playwright spec.
- Summarize changed files, verification run, and any known unrelated failures.

## CI/CD

- `ci.yml`: lint + typecheck + format + tests + build + Playwright on every PR and `main` push
- `deploy.yml`: same gates → build → publish `./out` to GitHub Pages

## Tools

| Route | Tool | Description |
| --- | --- | --- |
| `/rent-vs-buy` | Rent vs Buy | Year-by-year net worth comparison, MC bands, win probability |
| `/retirement` | When can I retire? | Portfolio projection in real $; grows to retirement, draws to target income |
| `/glide-path` | Lifecycle Allocation | MC coordinate ascent, CRRA utility; optimized glide path vs two-number (working / retirement) vs constant allocation |
| `/acb` | ACB Calculator | Computes adjusted cost basis from Wealthsimple activity CSV export |
| `/allocator` | Where to invest: TFSA, RRSP or Non-Reg? | Invests one lump sum now across TFSA, RRSP, and non-registered accounts |
| `/swr` | Safe withdrawal rates | SWR table by stock/bond mix × horizon from user CMAs; simulated (VR(10) dynamics) or historical sequences (JST block bootstrap) |
| `/withdrawal-strategies` | Withdrawal strategies | Constant dollar vs floor and ceiling vs dynamic spending (Vanguard) vs guardrails (Guyton-Klinger) vs variable percentage over the same markets, from the `/swr` return models (simulated VR(10) dynamics or historical sequences); user-set mix, horizon and rule parameters; safe rate, cut-limited safe rate, income cuts, money left |
| `/expected-return` | Expected stock returns | Real compound equity return per region from user inputs: yield + growth, CAPE reversion, earnings yield, real bond yield + ERP, history; blended; headline nominal and before costs, with the after-costs figure beside it |

**New tool pattern:** `src/app/<tool>/` + `src/components/<tool>/`. Reuse `src/components/shared/` and `src/utils/`. Import alias: `@/` → `./src/`.

**Glide-path detail:** Spending = withdrawal rate (default 4%, web minimum 3%) × the balance at retirement, then floor and ceiling limits (default 0/0 = constant real dollars), so no plan is over- or under-funded. Web defaults to `simulated` (forward-CMA AR(1) paths from the SWR engine, user-set VR(10), 0.9 stocks / 1.5 bonds); Python defaults to `iid-mc` (independent years — the no-recovery baseline, same as VR(10) 1 / 1; Python has no VR input); `forward-block` (JST pooled → forward-CMA rescaled → block bootstrap; bundle at `src/utils/jst/jstData.ts`, shared with `/swr`) is the historical-sequencing scenario toggle. Python: `analysis/recommend_glide.py` also supports `historical-iid`/`historical-block`; `--dataset pooled|world`; `--exclude-countries/years`. Regenerate bundle: `python3 -m analysis.glide_path.generate_bundle`. Web offers 1–5yr glide steps (default 5) and fixes no bequest weight, one equity ceiling for all years, 2.1% inflation (`withFixedSettings`), browser caps, ≥$10k guaranteed income. Python keeps research controls.

## Architecture

**App entry (`src/app/`):** `layout.tsx` (root HTML, Mantine, Source Sans 3) → `providers.tsx` (MantineProvider, Ledger theme from `theme.ts`, localStorage color scheme) → `page.tsx` (hub SimpleGrid). Tools use `next/dynamic({ ssr: false })` inside `"use client"` wrappers to avoid hydration mismatches with localStorage state.

**CSS:** Tailwind v4 + Mantine via `@layer(tailwind-base, mantine, tailwind-utilities)` — Tailwind preflight never overrides Mantine.

**Design system ("Ledger"):** ink on paper, rules instead of boxes — and few of them: inputs sit in a shaded panel (`layout.inputs`), one 1px ink rule opens the result column, later sections get a hairline or just whitespace, form rows are unruled, and alerts/`Notice` use a short side bar. Don't add full-width rules to separate things a heading already separates. `src/app/theme.ts` defines `ledger` (green accent), `rust` (warnings) and `ink` (virtual light/dark) palettes, primary color `ink`; `theme.module.css` restyles Card/Accordion/Alert/Table/NumberInput globally. Shared tokens (`--pf-ink`, `--pf-accent`, `--pf-warn`, `--pf-hairline`, …) live in `globals.css` with dark overrides — use them for chart strokes and inline styles, not Mantine `teal`/`indigo`. Figures, eyebrows and table cells use `--pf-font-figures` (the text face with tabular numerals) — set it with `ff="var(--pf-font-figures)"` or in CSS, and don't use `ff="monospace"`. Labels are plain sentence case: no small capitals, letter-spaced eyebrows, section numbers or outlined status chips (`StatusBadge` is a coloured word). Number inputs have no stepper buttons. Form fields render as label-left rows (`UserInputFormItem`, `fieldRowClassNames`); pass `layout="stacked"` inside popovers. Ink-coloured variants get scheme-aware text from `variantColorResolver` (`--pf-on-ink` on filled, `--pf-ink` on subtle/outline) — don't patch dark mode per component. Result building blocks live in `shared/Figures.tsx` (`Eyebrow`, `FigureStrip`/`Figure`, `Notice`), with `SectionSummary` for collapsed accordion recaps, `FieldHeader` + `fieldRowClasses.block` for full-width controls, and `ToolNotes` for the prose section under a tool.

**UI (`src/components/`):**

- `shared/`: `Header`, `Footer`, `DisclaimerModal`, `FieldLabel`, `UserInputFormItem` (Mantine NumberInput + optional `$`/`%` toggle), `UserInputRangeItem` (base + ±2σ expand)
- `rent-vs-buy/Main.tsx`: state container; persists all state to localStorage via `storage.ts`
- `Result.tsx` → `NetWorthChart.tsx`: dispatches MC to Web Worker, renders chart + Summary Alert + CSV

**Calc (`src/utils/`):** `math.ts`, `monteCarlo.ts` (`runMonteCarlo()` → P25/median/P75 + `medianGap` + `renterWinPct`), `presets.ts`, `validation.ts`, `format.ts`, `storage.ts`.

**Web Worker:** `src/workers/monteCarloWorker.ts`. `NetWorthChart` debounces 300ms, tracks `requestId` to drop stale responses. Retirement uses the same pattern (`src/workers/retirementWorker.ts`, 150ms debounce). All MC engines draw from the seeded `src/utils/rng.ts`.

**React Compiler on.** No `useMemo`/`useCallback`/`React.memo` — compiler handles memoization.

**Testing:** Vitest + RTL (unit `*.test.ts`, component `*.test.tsx`, render via `src/test-utils.tsx`). Playwright e2e in `e2e/`. Both mock `matchMedia`/`ResizeObserver`.

## Tool-Specific Methodology

Two versions, for two readers:

- **Public pages** (`/methodology`, `/methodology/<tool>`; `src/components/methodology/content/`): for site visitors and AI assistants. Every tool but `/acb` has one, linked from the tool itself and not from the footer or home page. Each must be enough to reproduce the tool without the code: inputs, formulas, constants, seeds, draw order and reference results. Defaults, limits and reference results are computed from the engines at build time; the prose and formulas are not. Never link the repo or mention its files there or anywhere else in the UI: the repo is private.
- **Developer notes** (`docs/`): design decisions, code pointers, research.

**When an engine, default or assumption changes, update both.** Developer notes per tool:

- [docs/rent-vs-buy/methodology.md](docs/rent-vs-buy/methodology.md) — MC architecture, modeling assumptions, summary tier logic
- [docs/retirement/swr-methodology.md](docs/retirement/swr-methodology.md) — SWR engine, safe withdrawal assumptions
- [docs/swr/methodology.md](docs/swr/methodology.md) — SWR table engine, VR→AR(1), exact quantile shortcut, historical sequences
- [docs/glide-path/methodology.md](docs/glide-path/methodology.md) — CRRA utility, coordinate ascent, forward-block bootstrap
- [docs/expected-return/methodology.md](docs/expected-return/methodology.md) — five-view expected equity return, CAPE half-life, view weights, defaults and sources
- [docs/withdrawal-strategies/methodology.md](docs/withdrawal-strategies/methodology.md) — the five withdrawal rules, safe rate and cut-limited safe rate by bisection, income and cut measures, results at the defaults
