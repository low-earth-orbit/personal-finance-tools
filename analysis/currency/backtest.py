#!/usr/bin/env python3
"""Does GDP per capita help predict currencies? A pseudo-out-of-sample backtest.

Usage:
    python3 -m analysis.currency.backtest
    python3 -m analysis.currency.backtest --horizons 5 --draws 500

At each origin year T every model forecasts the change in the log dollar value of a currency from
T to T+h. Coefficients use only observations dated T or earlier. See ``data.py`` for notation.

Models (``dp`` is the expected inflation gap, ``dy`` the expected growth gap):

- ``no_change``:  0
- ``inflation``:  -dp
- ``own_mean``:   -dp + k (country's own past mean q - q)
- ``penn``:       -dp + b dy + k (a + b y - q), the proposed tool
- ``penn_static``: ``penn`` without the growth term b dy, to isolate what growth adds
- ``penn_offset``: as ``penn``, with the baseline shifted by the country's own past mean residual

``a`` and ``b`` come from a pooled cross-section over the ten years to T. Each ``k`` is a no-constant
regression of past h-year changes on past gaps, using only changes completed by T.

Expectations for dp and dy come from one of three sources:

- ``trend``:   last 3 years' inflation gap; half of the last 5 years' growth gap
- ``weo``:     the October WEO edition of year T (up to 5 years ahead)
- ``perfect``: what actually happened. Not a forecast: it shows the ceiling for better projections

Data are today's revised figures, not the figures published at T (only ``weo`` projections are
archived ones).
"""

from __future__ import annotations

import argparse

import numpy as np
import pandas as pd

from analysis.currency.data import END_YEAR, START_YEAR, load_panel, load_weo

MODELS = ("no_change", "inflation", "own_mean", "penn_static", "penn", "penn_offset")
REVERTING = ("own_mean", "penn", "penn_offset")
# Widely traded currencies, for --majors.
MAJORS = (
    "EMU", "JPN", "GBR", "CHE", "CAN", "AUS", "NZL", "SWE", "NOR", "DNK", "KOR", "SGP", "ISR",
    "CHN", "IND", "BRA", "MEX", "ZAF", "TUR", "POL", "CZE", "HUN", "THA", "IDN", "MYS", "PHL",
    "CHL", "COL",
)
BASELINE_WINDOW = 10
MIN_FIT_YEARS = 5
MIN_HISTORY = 8
PEG_VOLATILITY = 0.01
MAX_INFLATION_GAP = 0.25
GROWTH_PERSISTENCE = 0.5


def fit_baseline(q: pd.DataFrame, y: pd.DataFrame, origin: int) -> tuple[float, float]:
    """Pooled OLS of q on y over the ten years to ``origin``."""
    years = [c for c in q.columns if origin - BASELINE_WINDOW < c <= origin]
    x, z = y[years].to_numpy().ravel(), q[years].to_numpy().ravel()
    ok = np.isfinite(x) & np.isfinite(z)
    slope, intercept = np.polyfit(x[ok], z[ok], 1)
    return float(intercept), float(slope)


def _past_mean(table: pd.DataFrame, year: int) -> pd.Series:
    past = table.loc[:, :year]
    return past.mean(axis=1).where(past.notna().sum(axis=1) >= MIN_HISTORY)


def gaps(q: pd.DataFrame, y: pd.DataFrame, year: int, a: float, b: float,
         min_history: bool = True) -> dict[str, pd.Series]:
    """Fair value minus actual price level at ``year`` under each definition of fair value."""
    past_q, past_y = q.loc[:, :year], y.loc[:, :year]
    residual = past_q - (a + b * past_y)
    if min_history:
        mean_q, mean_residual = _past_mean(q, year), _past_mean(residual, year)
    else:
        mean_q, mean_residual = past_q.mean(axis=1), residual.mean(axis=1)
    return {
        "own_mean": mean_q - q[year],
        "penn": -residual[year],
        "penn_offset": mean_residual - residual[year],
    }


def fit_reversion(q, y, origin: int, h: int, a: float, b: float) -> dict[str, float] | None:
    """Share of each gap closed in h years, from changes completed by ``origin``."""
    starts = [t for t in q.columns if t + h <= origin]
    if len(starts) < MIN_FIT_YEARS:
        return None
    num, den = dict.fromkeys(REVERTING, 0.0), dict.fromkeys(REVERTING, 0.0)
    for t in starts:
        change = q[t + h] - q[t]
        growth = b * (y[t + h] - y[t])
        for name, gap in gaps(q, y, t, a, b, min_history=False).items():
            if name != "penn" and t - q.columns[0] < 2:
                continue  # a one- or two-year mean is not a fair value
            moved = change if name == "own_mean" else change - growth
            ok = gap.notna() & moved.notna()
            num[name] += float((gap[ok] * moved[ok]).sum())
            den[name] += float((gap[ok] ** 2).sum())
    return {m: float(np.clip(num[m] / den[m], 0, 1)) if den[m] else 0.0 for m in num}


def expectations(panel, weo, origin: int, h: int, source: str):
    """Expected changes (dp, dy) over h years. None when the source does not cover them."""
    p, y = panel["p"], panel["y"]
    if source == "perfect":
        return p[origin + h] - p[origin], y[origin + h] - y[origin]
    if source == "trend":
        return (
            (p[origin] - p[origin - 3]) / 3 * h,
            (y[origin] - y[origin - 5]) / 5 * h * GROWTH_PERSISTENCE,
        )
    edition = weo.get(origin)
    if edition is None or any(origin + h not in t.columns for t in edition.values()):
        return None
    ppp, real = edition["PPPEX"], edition["NGDPRPC"]
    dy = real[origin + h] - real[origin]
    return (ppp[origin + h] - ppp[origin]).reindex(p.index), (dy - dy["USA"]).reindex(p.index)


def eligible(panel, origin: int) -> pd.Series:
    """Floating, non-crisis currencies, judged only on data up to ``origin``."""
    v, p = panel["v"], panel["p"]
    recent = v.loc[:, origin - 3:origin].diff(axis=1).iloc[:, 1:]
    floats = recent.std(axis=1) > PEG_VOLATILITY
    calm = ((p[origin] - p[origin - 3]) / 3).abs() < MAX_INFLATION_GAP
    return floats & calm & (v.index != "USA")


def run(panel, weo, h: int, source: str, first_origin: int = START_YEAR,
        countries: tuple[str, ...] | None = None) -> pd.DataFrame:
    """One row per currency and origin: actual change, forecasts and the real-rate parts.

    ``countries`` limits which currencies are scored. Coefficients always use every country.
    """
    q, y, v = panel["q"], panel["y"], panel["v"]
    frames = []
    for origin in range(max(first_origin, START_YEAR + 5), END_YEAR - h + 1):
        a, b = fit_baseline(q, y, origin)
        k = fit_reversion(q, y, origin, h, a, b)
        expected = expectations(panel, weo, origin, h, source)
        if k is None or expected is None:
            continue
        dp, dy = expected
        gap = gaps(q, y, origin, a, b)
        real = {
            "own_mean": k["own_mean"] * gap["own_mean"],
            "penn_static": k["penn"] * gap["penn"],
            "penn": b * dy + k["penn"] * gap["penn"],
            "penn_offset": b * dy + k["penn_offset"] * gap["penn_offset"],
        }
        frame = pd.DataFrame({
            "origin": origin,
            "actual": v[origin + h] - v[origin],
            "actual_real": q[origin + h] - q[origin],
            "no_change": 0.0,
            "inflation": -dp,
            **{m: r - dp for m, r in real.items()},
            **{f"{m}_real": r for m, r in real.items()},
            "b": b,
            **{f"k_{m}": k[m] for m in REVERTING},
        })
        frame["no_change_real"] = frame["inflation_real"] = 0.0
        frame = frame[eligible(panel, origin)].dropna()
        frames.append(frame if countries is None else frame[frame.index.isin(countries)])
    if not frames:
        return pd.DataFrame()
    return pd.concat(frames).rename_axis("country").reset_index()


def _bootstrap_weights(n_countries, years, h, draws, rng):
    """Country weights and year weights: countries resampled, origin years in blocks of h."""
    w_c = rng.multinomial(n_countries, np.full(n_countries, 1 / n_countries), size=draws)
    n = len(years)
    block = min(h, n)
    starts = rng.integers(0, n, size=(draws, int(np.ceil(n / block))))
    index = ((starts[:, :, None] + np.arange(block)) % n).reshape(draws, -1)[:, :n]
    w_y = np.stack([np.bincount(row, minlength=n) for row in index])
    return w_c, w_y


def score(result: pd.DataFrame, h: int, real: bool = False, draws: int = 2000,
          seed: int = 1) -> pd.DataFrame:
    """Errors relative to no change. Below 1 beats it. The interval is a 90% block bootstrap."""
    suffix = "_real" if real else ""
    actual = result[f"actual{suffix}"]
    years = sorted(result["origin"].unique())
    squared, rows = {}, {}
    for model in MODELS:
        forecast = result[f"{model}{suffix}"]
        error = actual - forecast
        squared[model] = (
            result.assign(e=error**2).pivot(index="country", columns="origin", values="e")
            .reindex(columns=years).fillna(0).to_numpy()
        )
        ranks = [
            g[f"{model}{suffix}"].corr(g[f"actual{suffix}"], method="spearman")
            for _, g in result.groupby("origin") if g[f"{model}{suffix}"].nunique() > 1
        ]
        rows[model] = {
            "rmse": float(np.sqrt((error**2).mean())),
            "mae": float(error.abs().mean()),
            "rank_corr": float(np.mean(ranks)) if ranks else np.nan,
        }
    w_c, w_y = _bootstrap_weights(
        squared["no_change"].shape[0], years, h, draws, np.random.default_rng(seed)
    )
    total = {m: np.einsum("dc,cy,dy->d", w_c, e, w_y, optimize=True) for m, e in squared.items()}
    table = pd.DataFrame(rows).T
    table["rmse_ratio"] = table["rmse"] / table.loc["no_change", "rmse"]
    table["mae_ratio"] = table["mae"] / table.loc["no_change", "mae"]
    for model in MODELS:
        ratio = np.sqrt(total[model] / total["no_change"])
        table.loc[model, ["low", "high"]] = np.quantile(ratio, [0.05, 0.95])
    for rival in ("inflation", "own_mean", "penn_static"):
        # How often the proposed model has the smaller error when the sample is redrawn.
        table.loc["penn", f"beats_{rival}"] = float((total["penn"] < total[rival]).mean())
    return table


def growth_link(panel, h: int = 10, end: int = END_YEAR) -> dict[str, float]:
    """Cross-country slope of q on y, and the slope of h-year changes in q on changes in y."""
    q, y = panel["q"].drop(index="USA"), panel["y"].drop(index="USA")
    _, level = fit_baseline(q, y, end)
    dq, dy = [], []
    countries = []
    for start in range(end - h, START_YEAR - 1, -h):
        x, z = y[start + h] - y[start], q[start + h] - q[start]
        ok = x.notna() & z.notna()
        dy.append((x - x[ok].mean())[ok])  # remove the dollar cycle common to all currencies
        dq.append((z - z[ok].mean())[ok])
        countries += list(x[ok].index)
    x, z = np.concatenate(dy), np.concatenate(dq)
    slope = float((x * z).sum() / (x**2).sum())
    score_sum = pd.Series(x * (z - slope * x)).groupby(countries).sum()
    return {
        "level_slope": level,
        "change_slope": slope,
        "change_se": float(np.sqrt((score_sum**2).sum()) / (x**2).sum()),
        "r2": float(1 - ((z - slope * x) ** 2).sum() / (z**2).sum()),
        "n": len(x),
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--horizons", type=int, nargs="+", default=[1, 3, 5, 10])
    parser.add_argument("--sources", nargs="+", default=["trend", "weo", "perfect"])
    parser.add_argument("--first-origin", type=int, default=START_YEAR)
    parser.add_argument("--majors", action="store_true", help="score widely traded currencies only")
    parser.add_argument("--draws", type=int, default=2000)
    args = parser.parse_args(argv)

    panel = load_panel()
    weo = load_weo() if "weo" in args.sources else {}
    print(f"{len(panel['q'])} currencies; WEO editions: {sorted(weo)}")
    print("\nGrowth link:", {k: round(v, 3) for k, v in growth_link(panel).items()})
    for source in args.sources:
        for h in args.horizons:
            result = run(panel, weo, h, source, args.first_origin,
                         MAJORS if args.majors else None)
            if result.empty:
                continue
            print(
                f"\n=== {source}, {h} years: {len(result)} forecasts, "
                f"{result['country'].nunique()} currencies, origins "
                f"{result['origin'].min()}-{result['origin'].max()}, b={result['b'].mean():.2f}, "
                + ", ".join(f"k_{m}={result[f'k_{m}'].mean():.2f}" for m in REVERTING)
            )
            for real in (False, True):
                print("Real rate" if real else "Nominal rate")
                print(score(result, h, real, args.draws).round(3).to_string(na_rep=""))


if __name__ == "__main__":
    main()
