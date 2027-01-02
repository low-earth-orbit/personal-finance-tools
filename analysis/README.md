# Analysis tools

Python research and validation code is grouped by calculator domain:

| Folder | Purpose |
| --- | --- |
| [`currency/`](./currency/) | Backtest of exchange rate forecasts from inflation, price levels and GDP per capita |
| [`glide_path/`](./glide_path/) | Glide-path engine (markets, simulator, recommender), CLI, and research sweeps |
| [`retirement/`](./retirement/) | Retirement-model validation, JST safe-withdrawal-rate analysis and the withdrawal-strategy comparison |
| [`shared/`](./shared/) | Shared JST loading, CPI deflation, bootstrap utilities, and geometric↔arithmetic return conversion |
| [`tests/`](./tests/) | Network-free unit tests for the Python analysis tools |

Downloaded JST data is cached in gitignored `analysis/.data/`. Generated figures are written to gitignored `analysis/artifacts/`.

## Ownership

- `glide_path/` — see its [README](./glide_path/README.md): `markets.py` (return models), `simulate.py` (lifecycle + utility), `recommender.py` (public API + optimizer), `report.py` / `interactive.py`.
- `glide_path/cli.py` owns flag parsing and terminal output; `recommend_glide.py` is only a stable launcher.
- `glide_path/research.py` is the larger iid-only research sweep used by the methodology note.
- `glide_path/research_history.py` is the historical-vs-iid sweep (factorial × world/pooled dataset, block-length and γ sweeps, variance-ratio diagnostic, bond-persistence decomposition `bond-decomp`, real-versus-nominal bond legs and historical real-bond proxy `real-leg`, nominal/real sleeve blend `sleeve-blend`, regime-mixture regret `regime-mix`, real-bond gain without the wars and the 1970s `episodes`, US-vs-Canadian CPI basis `cpi-basis`, XSTH/ZGB/GIC-ladder sleeve `gic-ladder`, which is code only and not reported in the note; regret and `withdrawal`, the withdrawal-rate, spending-limit and guaranteed-income sweeps); it reports the raw optimized glide (no simplicity bias).
- `glide_path/doc_figures.py` draws the methodology figures as light/dark SVGs (variance ratio and block bootstrap are embedded in the note; the bond-persistence decomposition is generated but not embedded) into `docs/glide-path/img/` (needs matplotlib).
- `shared/jst_history.py` is the only place that should load, deflate, aggregate, or bootstrap JST return history.
- `retirement/jst_swr_bootstrap.py` validates retirement SWR behavior against JST history.
- `retirement/withdrawal_strategies.py` compares constant-dollar, floor-and-ceiling and guardrails (Guyton-Klinger) withdrawals over the same paths: safe starting rate, income variation and cuts, lifetime spending and money left. Its defaults are the pooled forward-block model, 60/40 and 30 years; `--help` lists the options.

## Commands

```bash
# Stable glide-path CLI
python3 analysis/recommend_glide.py --help

# Interactive glide-path recommender (prompts, runs, prints the equivalent command)
python3 analysis/recommend_glide.py -i

# Glide-path research sweep (iid-only)
python3 -m analysis.glide_path.research

# Historical-vs-iid glide-path sweep (add --quick for a fast look)
python3 -m analysis.glide_path.research_history

# Methodology figures (docs/glide-path/img/*.svg)
python3 -m analysis.glide_path.doc_figures

# Retirement JST/SWR validation
python3 -m analysis.retirement.jst_swr_bootstrap

# Withdrawal strategies: constant dollar vs floor and ceiling vs guardrails
python3 -m analysis.retirement.withdrawal_strategies

# Currency forecast backtest
python3 -m analysis.currency.backtest

# Python analysis tests
python3 -m unittest discover -s analysis/tests -p 'test*.py'
```
