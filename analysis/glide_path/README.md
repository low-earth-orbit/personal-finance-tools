# analysis/glide_path

Python engine and research scripts for Lifecycle Allocation (`/glide-path`). Method and results: [`docs/glide-path/methodology.md`](../../docs/glide-path/methodology.md). The web app's TypeScript engine (`src/utils/glide-path/engine.ts`) implements the same model; its simulated returns add a VR(10) input per asset, and at 1 and 1 they match `iid-mc` here.

## Modules

| Module | Role |
| --- | --- |
| `markets.py` | Capital-market curve (the shared stock/bond CMA in `analysis/shared/cma.py`; nominal geometric → real arithmetic), `IidMarket`, `HistoricalMarket`, `build_market` |
| `simulate.py` | `Lifecycle` inputs (incl. guaranteed-income delay and bequest weight), the floor-and-ceiling withdrawal rule (shared with `analysis/retirement/withdrawal_strategies.py`), CRRA utility, `expected_utility`, `path_outcomes`, `tie_middle_argmax` |
| `recommender.py` | Public API: `recommend_glide_path`, `evaluate_path`; `optimize_blocks` (coordinate ascent) |
| `report.py` | `format_summary`, `plot_glide_path`, `run_demo` |
| `interactive.py` | Prompt flow (`-i`): builds a CLI argument list, runs it, prints the reproduction command |
| `cli.py` | Flag CLI behind `analysis/recommend_glide.py`, incl. `--compare-modes` |
| `research.py` | iid research sweep (methodology §2) |
| `research_history.py` | History, bond-persistence decomposition, real-versus-nominal bond legs with a historical real-bond proxy (`real-leg`), sleeve-blend, regime-mixture, episodes, CPI-basis, regret and withdrawal-rate sections (methodology §2f, §3–§4), plus the GIC-ladder section, which is code only and not reported in the note |
| `doc_figures.py` | Methodology Figures 1–2 as light/dark SVGs in `docs/glide-path/img/` (needs matplotlib). It also writes the bond-persistence decomposition figure, which the note no longer embeds |
| `generate_bundle.py` | Writes `src/utils/jst/jstData.ts` (forward-rescaled JST history, shared by the glide-path and SWR tools) |

Shared helpers live in `analysis/shared/` (`jst_history.py` for JST loading, rescaling, block sampling and variance ratios; `returns.py` for geometric ↔ arithmetic conversion).

Dependency direction: `markets` / `simulate` → `recommender` → `report` / `interactive` / `cli` / `research*`.

## Run

```bash
python3 analysis/recommend_glide.py --help               # one recommendation from flags
python3 analysis/recommend_glide.py -i                   # interactive prompts, then the equivalent command
python3 analysis/recommend_glide.py --compare-modes      # iid-mc, forward-block, historical-block (full + 1990-2020) side by side
python3 analysis/recommend_glide.py --start-age 25 --accum 35 --retire 35 \
    --guaranteed-start-age 65 --bequest-weight 0.25      # CPP/OAS bridge from 60 to 65, some bequest
python3 -m analysis.glide_path.interactive --demo        # lever sweep (writes figures)
python3 -m analysis.glide_path.research                  # §2 sweep (~5 min)
python3 -m analysis.glide_path.research_history --quick  # all history sections, low fidelity
python3 -m analysis.glide_path.research_history --sections real-leg  # one section
python3 -m analysis.glide_path.doc_figures                # regenerate methodology SVGs
python3 -m unittest discover -s analysis -p 'test_*.py'
```

Research experiments that need a custom return series or sampler pass `history=` / `sampler=` to `recommend_glide_path` (see `research_history.split_sampler`) rather than patching internals.
