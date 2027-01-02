# Glide-Path Tool

MC coordinate ascent → welfare-maximizing equity allocation curve (accumulation + decumulation). Spending is a withdrawal rate on the balance at retirement, then the withdrawal-strategies tool's floor-and-ceiling rule (`floorCeilingWithdrawal`; 0/0 = constant real dollars). Compares the optimized glide, the best two-number allocation (one weight while working, one in retirement) and the best constant allocation. Methodology: `docs/glide-path/methodology.md`.

## Files

- `Main.tsx` — state container, persists via `src/utils/glide-path/storage.ts`
- `GlidePathApp.tsx` — `"use client"` wrapper, lazy-loads Main (`ssr:false`)
- `InputForm.tsx` — user inputs (age, savings, withdrawal rate, guaranteed income, maximum cut and raise, risk aversion, glide step of 1–5 years); return-model switch, with the SWR tool's stock and bond VR(10) inputs in simulated mode and history's figures in historical mode
- `Result.tsx` — renders the three allocations (decision logic lives in `src/utils/glide-path/recommendation.ts`); allocations that end on the same schedule share one card under the simplest name, and a result whose inputs have changed is dimmed
- `GlidePathChart.tsx` — equity by age for the three allocations (Recharts)
- `Methodology.tsx` — static explainer (how it works, reading the result, findings); keep its numbers in line with `docs/glide-path/methodology.md`

## Engine (`src/utils/glide-path/`)

- `engine.ts` — coordinate ascent optimizer, CRRA utility; both return models are sampled as stock and bond paths: `simulated` (default) from the SWR engine's `generateAssetPaths` (AR(1) from VR(10); 1 and 1 = independent years, Python's `iid-mc`), `forward-block` from the block bootstrap
- `src/utils/jst/` (shared with the SWR tool): `blockBootstrap.ts` — stationary block bootstrap over JST history; `jstData.ts` — **generated bundle** (JST pooled history; do not edit manually — regenerate via `python3 -m analysis.glide_path.generate_bundle`)
- `recommendation.ts` — which of the three to recommend (simplicity bias, degenerate-CE guard)
- `presets.ts`, `validation.ts`, `storage.ts`, `types.ts`; the seeded RNG is the shared `src/utils/rng.ts`

## Simplicity bias

`src/utils/glide-path/recommendation.ts` `SIMPLICITY_*` constants: from constant to two-number to glide, the simplest allocation is recommended that no more detailed one beats by more than 1% on CE income (spending CE even with a bequest weight; welfare CE is unstable for rich plans) or by more than 2 points on shortfall (calibration in the source).
