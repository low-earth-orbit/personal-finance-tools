#!/usr/bin/env python3
"""
Withdrawal strategies compared: constant dollar vs floor and ceiling vs guardrails.

WHY THIS EXISTS
---------------
The /swr tool and the other SWR scripts only model constant-dollar withdrawals (the Bengen /
Trinity "4% rule"). This script runs the two best-known flexible rules over the same return
paths and reports what flexibility buys (a higher starting rate, fewer failures) and what it
costs (income that moves, deep or long cuts, less or more money left).

STRATEGIES (all amounts in real, inflation-adjusted dollars)
------------------------------------------------------------
Every strategy takes ``rate x starting portfolio`` in year 1. From year 2:

  constant        : the first-year amount again (so it rises with inflation in nominal terms).
                    The reference.
  floor-ceiling   : ``rate x current portfolio``, kept between 15% below and 20% above the
                    first-year amount (Bengen's floor-and-ceiling rule; --floor / --ceiling).
  guardrails      : last year's amount, unless it is now more than a fifth above the starting
                    rate as a share of the current portfolio (cut it 10%) or more than a fifth
                    below (raise it 10%). This is the Guyton-Klinger capital-preservation and
                    prosperity rules on their own (--band / --step).
  guardrails-full : guardrails plus the two other Guyton-Klinger decision rules that are about
                    the amount: skip the inflation raise after a year in which the portfolio
                    lost money in nominal terms and the withdrawal is above the starting rate,
                    and make no cuts in the last 15 years. (The portfolio-management rule, which
                    picks the asset to sell, is not modelled: the mix is rebalanced yearly.)

MODEL
-----
The return model is the repo's best empirical comparator (§G of jst_swr_bootstrap.py and the
"historical sequences" model of /swr): pooled JST country sequences, each asset affine-rescaled
to the forward CMA (stocks 6.4% / 12%, bonds 3.8% / 5.5% nominal geometric, 2.1% inflation),
then a 10-year stationary block bootstrap. ``--model iid`` swaps in independent normal years
with the CMA correlation. All strategies see the same paths (common random numbers).

The balance recursion is the same mid-year one as the SWR engines:
``B' = B(1+r) - W(1 + r/2)``. A path fails when the balance reaches zero; the last, partial
withdrawal is paid and income is zero from then on.

Inflation is a constant (it only matters for the guardrails-full inflation rule; everything else
is in real dollars), fees and taxes are not modelled, and there is no pension income: the
"income" here is the portfolio withdrawal only.

OUTPUT
------
Two tables, metrics down the side and strategies across:

  1. every strategy at the same starting rate (default: the constant-dollar safe rate), and
  2. every strategy at its own safe rate.

The safe rate is the usual one: the highest starting rate at which the portfolio is not emptied
in --success of paths. Read it with the income rows next to it: repeated 10% cuts keep almost
any portfolio alive, so guardrails reaches a high "safe" rate by cutting income, not by being
safe to live on. A second safe rate is printed for that reason. It also counts a path as failed
when income drops more than --max-cut (default 20%) below the first-year amount.

--guardrails-cut-limit adds a guardrails column whose cuts stop at that distance below the
first-year amount (a floor), to separate the effect of the rule from the effect of unlimited cuts.

"Bad path" figures are the 10th percentile across paths (1 path in 10 is worse).

Run:
  python3 -m analysis.retirement.withdrawal_strategies
  python3 -m analysis.retirement.withdrawal_strategies --years 40 --equity 0.8
  python3 -m analysis.retirement.withdrawal_strategies --rate 0.04 --model iid
Requires: pandas, numpy, openpyxl (the iid model needs numpy only)
"""

from __future__ import annotations

import argparse
import os
import sys
from dataclasses import dataclass

import numpy as np

# Allow direct execution outside the package.
if __package__ in (None, ""):
    _root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    sys.path.insert(0, _root)

from analysis.shared.cma import (
    CMA_BOND_RETURN, CMA_BOND_VOL, CMA_CORRELATION, CMA_STOCK_RETURN, CMA_STOCK_VOL,
)
from analysis.shared.returns import geometric_to_arithmetic

# ───────────────────────── DEFAULTS ─────────────────────────
EQUITY_WEIGHT = 0.60      # 60/40, rebalanced yearly
YEARS         = 30        # e.g. age 65 to 95
SUCCESS       = 0.90      # share of paths in which the money must last
NUM_PATHS     = 20_000
BLOCK_YEARS   = 10        # mean block length of the stationary bootstrap
SEED          = 12345
INFLATION     = 0.021
PORTFOLIO     = 1_000_000  # starting portfolio for the dollar figures
BAD_PATH_PCT  = 10         # "bad path" percentile
MAX_CUT       = 0.20       # deepest cut from the first-year income that still counts as safe
TOLERANCE     = 1e-9
# ────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class Strategy:
    """A withdrawal rule. ``kind`` is ``constant``, ``floor-ceiling`` or ``guardrails``."""

    key: str
    label: str
    kind: str
    floor: float = 0.15            # floor-ceiling: lowest income, as a cut from the first year
    ceiling: float = 0.20          # floor-ceiling: highest income, as a raise on the first year
    band: float = 0.20             # guardrails: how far the share may drift from the start rate
    step: float = 0.10             # guardrails: size of each cut or raise
    skip_inflation: bool = False   # guardrails: Guyton-Klinger inflation rule
    no_cut_last_years: int = 0     # guardrails: no cuts this close to the end of the horizon
    cut_limit: float | None = None  # guardrails: income never falls further below the first year


def default_strategies(
    *, floor: float = 0.15, ceiling: float = 0.20, band: float = 0.20, step: float = 0.10,
    guardrails_cut_limit: float | None = None,
) -> list[Strategy]:
    strategies = [
        Strategy("constant", "Constant dollar", "constant"),
        Strategy("floor-ceiling", "Floor and ceiling", "floor-ceiling",
                 floor=floor, ceiling=ceiling),
        Strategy("guardrails", "Guardrails", "guardrails", band=band, step=step),
        Strategy("guardrails-full", "Guardrails, full rule", "guardrails", band=band, step=step,
                 skip_inflation=True, no_cut_last_years=15),
    ]
    if guardrails_cut_limit is not None:
        strategies.append(Strategy(
            "guardrails-limited", f"Guardrails, cuts stop at {guardrails_cut_limit:.0%}",
            "guardrails", band=band, step=step, cut_limit=guardrails_cut_limit))
    return strategies


# ── withdrawal rules (real dollars; arrays are one value per path) ─────────────

def floor_ceiling_withdrawal(balance, first, rate: float, floor: float, ceiling: float):
    """``rate x balance``, kept within ``[-floor, +ceiling]`` of the first-year amount."""
    return np.clip(rate * np.asarray(balance, dtype=float),
                   (1.0 - floor) * first, (1.0 + ceiling) * first)


def guardrails_withdrawal(previous, balance, rate: float, band: float, step: float,
                          allow_cut: bool = True):
    """Last year's amount, cut or raised by ``step`` when its share of the balance has drifted
    more than ``band`` (as a fraction of ``rate``) above or below the starting rate."""
    previous = np.asarray(previous, dtype=float)
    balance = np.asarray(balance, dtype=float)
    # Compare amounts, not shares, so an empty portfolio needs no division.
    cut = (previous > (1.0 + band) * rate * balance) & allow_cut
    lift = previous < (1.0 - band) * rate * balance
    return np.where(cut, previous * (1.0 - step), np.where(lift, previous * (1.0 + step), previous))


# ── simulation ────────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class SimResult:
    rate: float
    spending: np.ndarray   # (years, paths) real withdrawal paid, per $1 of starting portfolio
    funded: np.ndarray     # (years, paths) True while the planned withdrawal was paid in full
    balance: np.ndarray    # (paths,) real ending balance per $1 of starting portfolio

    @property
    def success(self) -> float:
        return float(self.funded[-1].mean())

    def lowest_income(self) -> np.ndarray:
        """Per path, the lowest withdrawal among the years paid in full (0 if none was)."""
        lowest = np.where(self.funded, self.spending, np.inf).min(axis=0)
        return np.where(np.isfinite(lowest), lowest, 0.0)

    def success_within(self, max_cut: float | None) -> float:
        """Share of paths where the money lasts and, if ``max_cut`` is set, income never falls
        more than that fraction below the first-year amount."""
        ok = self.funded[-1]
        if max_cut is not None:
            ok = ok & (self.lowest_income() >= (1.0 - max_cut) * self.rate * (1 - TOLERANCE))
        return float(ok.mean())


def simulate(strategy: Strategy, rate: float, returns: np.ndarray,
             inflation: float = INFLATION) -> SimResult:
    """Run one strategy over real portfolio return paths of shape ``(years, paths)``."""
    years, n = returns.shape
    balance = np.ones(n)
    first = rate                      # first-year withdrawal per $1 of starting portfolio
    planned = np.full(n, first)
    spending = np.zeros((years, n))
    funded = np.zeros((years, n), dtype=bool)

    for t in range(years):
        r = returns[t]
        if t > 0:
            if strategy.kind == "floor-ceiling":
                planned = floor_ceiling_withdrawal(
                    balance, first, rate, strategy.floor, strategy.ceiling)
            elif strategy.kind == "guardrails":
                if strategy.skip_inflation:
                    lost_money = (1.0 + returns[t - 1]) * (1.0 + inflation) < 1.0
                    above_start = planned > rate * balance
                    planned = np.where(lost_money & above_start,
                                       planned / (1.0 + inflation), planned)
                allow_cut = t < years - strategy.no_cut_last_years
                planned = guardrails_withdrawal(
                    planned, balance, rate, strategy.band, strategy.step, allow_cut)
                if strategy.cut_limit is not None:
                    planned = np.maximum(planned, (1.0 - strategy.cut_limit) * first)
            elif strategy.kind != "constant":
                raise ValueError(f"unknown strategy kind: {strategy.kind}")
        # Mid-year withdrawal, as in the SWR engines: B' = B(1+r) - W(1 + r/2).
        affordable = balance * (1.0 + r) / (1.0 + r / 2.0)
        # Paid in full only if something is left afterwards; otherwise the path fails here
        # (decided on the amounts, so rounding cannot leave a failed path a sliver of money).
        full = planned < affordable
        spending[t] = np.where(full, planned, affordable)
        balance = np.where(full, balance * (1.0 + r) - planned * (1.0 + r / 2.0), 0.0)
        funded[t] = full

    return SimResult(rate=rate, spending=spending, funded=funded, balance=balance)


def safe_rate(strategy: Strategy, returns: np.ndarray, success: float = SUCCESS,
              inflation: float = INFLATION, max_cut: float | None = None,
              lo: float = 0.001, hi: float = 0.25, iterations: int = 24) -> float:
    """Highest first-year rate at which the money lasts in ``success`` of the paths.

    With ``max_cut``, a path also fails when income falls more than that fraction below the
    first-year amount."""
    for _ in range(iterations):
        mid = (lo + hi) / 2.0
        if simulate(strategy, mid, returns, inflation).success_within(max_cut) >= success:
            lo = mid
        else:
            hi = mid
    return lo


# ── return paths ──────────────────────────────────────────────────────────────

def real_arithmetic(geo_pct: float, vol_pct: float, inflation: float) -> tuple[float, float]:
    """Real arithmetic mean and vol (decimal) from a nominal geometric return and vol (%)."""
    nominal_arith = float(geometric_to_arithmetic(geo_pct / 100, vol_pct / 100))
    return (1 + nominal_arith) / (1 + inflation) - 1, vol_pct / 100 / (1 + inflation)


def portfolio_paths(model: str, equity_weight: float, years: int, n_paths: int, *,
                    inflation: float = INFLATION, block_years: int = BLOCK_YEARS,
                    seed: int = SEED) -> np.ndarray:
    """Real returns of a yearly rebalanced stock/bond mix, shape ``(years, paths)``."""
    eq_mean, eq_vol = real_arithmetic(CMA_STOCK_RETURN, CMA_STOCK_VOL, inflation)
    bd_mean, bd_vol = real_arithmetic(CMA_BOND_RETURN, CMA_BOND_VOL, inflation)

    if model == "iid":
        rng = np.random.default_rng(seed)
        z_eq = rng.standard_normal((years, n_paths))
        z_other = rng.standard_normal((years, n_paths))
        z_bd = CMA_CORRELATION * z_eq + np.sqrt(1 - CMA_CORRELATION ** 2) * z_other
        equity, bonds = eq_mean + eq_vol * z_eq, bd_mean + bd_vol * z_bd
    elif model == "block":
        # Imported here so the iid model and the tests need neither pandas nor the JST file.
        from analysis.shared.jst_history import (
            load_pooled_country_returns, rescale_to_targets, sample_return_paths,
        )
        history = rescale_to_targets(
            load_pooled_country_returns(),
            equity_mean=eq_mean, equity_vol=eq_vol,
            fixed_income_mean=bd_mean, fixed_income_vol=bd_vol,
            label_suffix="fwd-rescaled",
        )
        equity, bonds = sample_return_paths(
            history, years, n_paths, mode="historical-block", block_years=block_years, seed=seed)
    else:
        raise ValueError(f"unknown return model: {model}")

    return equity_weight * equity + (1.0 - equity_weight) * bonds


# ── metrics ───────────────────────────────────────────────────────────────────

def _money(value: float) -> str:
    return f"${value:,.0f}"


def _pct(value: float, digits: int = 0, signed: bool = False) -> str:
    return f"{value * 100:{'+' if signed else ''}.{digits}f}%"


def _longest_run(flags: np.ndarray) -> np.ndarray:
    """Per path, the longest run of consecutive True years in a ``(years, paths)`` array."""
    run = np.zeros(flags.shape[1], dtype=int)
    longest = np.zeros(flags.shape[1], dtype=int)
    for row in flags:
        run = np.where(row, run + 1, 0)
        longest = np.maximum(longest, run)
    return longest


def metrics(result: SimResult, portfolio: float = PORTFOLIO) -> dict[str, float]:
    """Summary numbers for one run. Dollar figures are for a ``portfolio`` starting balance."""
    spending, funded = result.spending, result.funded
    years = spending.shape[0]
    first = result.rate
    bad, good = BAD_PATH_PCT, 100 - BAD_PATH_PCT

    average = spending.mean(axis=0)                           # per path, zeros after it runs out
    lowest = result.lowest_income()                           # lowest fully paid year

    # Year-over-year changes, counted only between two fully paid years.
    both = funded[1:] & funded[:-1]
    change = np.divide(spending[1:], spending[:-1],
                       out=np.ones_like(spending[1:]), where=spending[:-1] > 0) - 1.0
    change = np.where(both, change, 0.0)
    n_changes = max(int(both.sum()), 1)
    tol = TOLERANCE
    biggest_drop = change.min(axis=0)                        # per path, <= 0

    below = (spending < first * (1 - tol)) & funded
    below_first = below.sum() / max(int(funded.sum()), 1)
    longest_below = _longest_run(below)
    lowest_vs_first = lowest / first - 1.0

    with np.errstate(invalid="ignore", divide="ignore"):
        mean_funded = np.where(funded, spending, 0.0).sum(axis=0) / np.maximum(funded.sum(axis=0), 1)
        var_funded = (np.where(funded, (spending - mean_funded) ** 2, 0.0).sum(axis=0)
                      / np.maximum(funded.sum(axis=0), 1))
        cv = np.sqrt(var_funded) / np.where(mean_funded > 0, mean_funded, 1.0)

    return {
        "rate": first,
        "first_income": first * portfolio,
        "success": result.success,
        "avg_income_median": float(np.median(average)) * portfolio,
        "avg_income_bad": float(np.percentile(average, bad)) * portfolio,
        "avg_income_good": float(np.percentile(average, good)) * portfolio,
        "lifetime_median": float(np.median(average)) * years * portfolio,
        "lowest_median": float(np.median(lowest)) * portfolio,
        "lowest_bad": float(np.percentile(lowest, bad)) * portfolio,
        "lowest_median_vs_first": float(np.median(lowest)) / first - 1.0,
        "lowest_bad_vs_first": float(np.percentile(lowest, bad)) / first - 1.0,
        "final_income_median": float(np.median(spending[-1])) * portfolio,
        "final_income_bad": float(np.percentile(spending[-1], bad)) * portfolio,
        "cut_years": float(((change < -tol) & both).sum() / n_changes),
        "raise_years": float(((change > tol) & both).sum() / n_changes),
        "below_first_years": float(below_first),
        "longest_below_median": float(np.median(longest_below)),
        "longest_below_bad": float(np.percentile(longest_below, good)),
        "ever_down_10": float((lowest_vs_first <= -0.10 + tol).mean()),
        "ever_down_20": float((lowest_vs_first <= -0.20 + tol).mean()),
        "ever_down_30": float((lowest_vs_first <= -0.30 + tol).mean()),
        "mean_abs_change": float(np.abs(change).sum() / n_changes),
        "biggest_drop_bad": float(np.percentile(biggest_drop, bad)),
        "cv_median": float(np.median(cv)),
        "left_median": float(np.median(result.balance)) * portfolio,
        "left_bad": float(np.percentile(result.balance, bad)) * portfolio,
        "left_good": float(np.percentile(result.balance, good)) * portfolio,
    }


def metric_rows(m: dict[str, float], years: int) -> list[tuple[str, str]]:
    """(label, formatted value) pairs, in display order."""
    return [
        ("First-year withdrawal rate", _pct(m["rate"], 2)),
        ("First-year income", _money(m["first_income"])),
        (f"Money lasts {years} years (share of paths)", _pct(m["success"], 1)),
        ("Average yearly income: median path", _money(m["avg_income_median"])),
        ("Average yearly income: bad path", _money(m["avg_income_bad"])),
        ("Average yearly income: good path", _money(m["avg_income_good"])),
        (f"Total spent over {years} years: median path", _money(m["lifetime_median"])),
        ("Lowest yearly income: median path",
         f"{_money(m['lowest_median'])} ({_pct(m['lowest_median_vs_first'], 0, True)})"),
        ("Lowest yearly income: bad path",
         f"{_money(m['lowest_bad'])} ({_pct(m['lowest_bad_vs_first'], 0, True)})"),
        ("Final-year income: median path", _money(m["final_income_median"])),
        ("Final-year income: bad path", _money(m["final_income_bad"])),
        ("Years with a cut", _pct(m["cut_years"])),
        ("Years with a raise", _pct(m["raise_years"])),
        ("Years below first-year income", _pct(m["below_first_years"])),
        ("Longest run of years below first-year income: median path",
         f"{m['longest_below_median']:.0f}"),
        ("Longest run of years below first-year income: bad path",
         f"{m['longest_below_bad']:.0f}"),
        ("Paths where income is ever 10% or more below the first year", _pct(m["ever_down_10"])),
        ("Paths where income is ever 20% or more below the first year", _pct(m["ever_down_20"])),
        ("Paths where income is ever 30% or more below the first year", _pct(m["ever_down_30"])),
        ("Average year-to-year change (up or down)", _pct(m["mean_abs_change"], 1)),
        ("Biggest one-year cut: bad path", _pct(m["biggest_drop_bad"], 0)),
        ("Income variation within a path (std / mean, median)", _pct(m["cv_median"], 1)),
        ("Money left: median path", _money(m["left_median"])),
        ("Money left: bad path", _money(m["left_bad"])),
        ("Money left: good path", _money(m["left_good"])),
    ]


def render_table(strategies: list[Strategy], results: list[SimResult], years: int,
                 portfolio: float) -> str:
    """Markdown table: one row per metric, one column per strategy."""
    columns = [metric_rows(metrics(result, portfolio), years) for result in results]
    lines = ["| Metric | " + " | ".join(s.label for s in strategies) + " |",
             "| --- | " + " | ".join("---:" for _ in strategies) + " |"]
    for row in range(len(columns[0])):
        cells = " | ".join(column[row][1] for column in columns)
        lines.append(f"| {columns[0][row][0]} | {cells} |")
    return "\n".join(lines)


# ── main ──────────────────────────────────────────────────────────────────────

def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Compare constant-dollar, floor-and-ceiling and guardrails withdrawals.")
    p.add_argument("--equity", type=float, default=EQUITY_WEIGHT, help="stock share, 0-1")
    p.add_argument("--years", type=int, default=YEARS, help="retirement length")
    p.add_argument("--success", type=float, default=SUCCESS,
                   help="share of paths in which the money must last, 0-1")
    p.add_argument("--rate", type=float, default=None,
                   help="starting rate for the same-rate table, e.g. 0.04 "
                        "(default: the constant-dollar safe rate)")
    p.add_argument("--model", choices=["block", "iid"], default="block",
                   help="block: JST pooled block bootstrap rescaled to the CMA; "
                        "iid: independent normal years")
    p.add_argument("--paths", type=int, default=NUM_PATHS)
    p.add_argument("--block-years", type=int, default=BLOCK_YEARS)
    p.add_argument("--inflation", type=float, default=INFLATION)
    p.add_argument("--portfolio", type=float, default=PORTFOLIO,
                   help="starting portfolio for the dollar figures")
    p.add_argument("--floor", type=float, default=0.15,
                   help="floor and ceiling: largest cut from the first-year amount")
    p.add_argument("--ceiling", type=float, default=0.20,
                   help="floor and ceiling: largest raise on the first-year amount")
    p.add_argument("--band", type=float, default=0.20,
                   help="guardrails: drift from the starting rate that triggers a change")
    p.add_argument("--step", type=float, default=0.10, help="guardrails: size of a cut or raise")
    p.add_argument("--guardrails-cut-limit", type=float, default=None, metavar="FRACTION",
                   help="add a guardrails column whose cuts stop this far below the "
                        "first-year amount, e.g. 0.2")
    p.add_argument("--max-cut", type=float, default=MAX_CUT,
                   help="deepest cut from the first-year income allowed by the second safe rate")
    p.add_argument("--only", nargs="+", metavar="KEY",
                   help="strategies to show: constant floor-ceiling guardrails guardrails-full "
                        "guardrails-limited")
    p.add_argument("--seed", type=int, default=SEED)
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)
    strategies = default_strategies(
        floor=args.floor, ceiling=args.ceiling, band=args.band, step=args.step,
        guardrails_cut_limit=args.guardrails_cut_limit)
    if args.only:
        known = {s.key: s for s in strategies}
        unknown = [key for key in args.only if key not in known]
        if unknown:
            raise SystemExit(f"unknown strategy: {', '.join(unknown)} (choose from {', '.join(known)})")
        strategies = [known[key] for key in args.only]

    returns = portfolio_paths(
        args.model, args.equity, args.years, args.paths,
        inflation=args.inflation, block_years=args.block_years, seed=args.seed)

    stock = round(args.equity * 100)
    model = (f"JST pooled block bootstrap ({args.block_years}-year blocks), rescaled to the CMA"
             if args.model == "block" else "independent normal years at the CMA")
    geo = np.expm1(np.log1p(returns).mean())
    print(f"{stock}/{100 - stock} portfolio, {args.years} years, {args.paths:,} paths, "
          f"{_pct(args.success)} success target")
    print(f"Returns: {model}")
    print(f"  real portfolio return: mean {_pct(returns.mean(), 2)}, "
          f"vol {_pct(returns.std(), 2)}, compound {_pct(geo, 2)}")
    print(f"Dollar figures: real (today's) dollars for a {_money(args.portfolio)} starting "
          f"portfolio. Bad / good path: {BAD_PATH_PCT}th / {100 - BAD_PATH_PCT}th percentile.\n")

    constant = Strategy("constant", "Constant dollar", "constant")
    common = args.rate if args.rate is not None else safe_rate(
        constant, returns, args.success, args.inflation)

    print(f"1. Same starting rate ({_pct(common, 2)})\n")
    same = [simulate(s, common, returns, args.inflation) for s in strategies]
    print(render_table(strategies, same, args.years, args.portfolio))

    plain = [safe_rate(s, returns, args.success, args.inflation) for s in strategies]
    limited = [safe_rate(s, returns, args.success, args.inflation, args.max_cut)
               for s in strategies]

    print(f"\nSafe first-year rates (in {_pct(args.success)} of paths)\n")
    print("| Safe rate | " + " | ".join(s.label for s in strategies) + " |")
    print("| --- | " + " | ".join("---:" for _ in strategies) + " |")
    print("| Money lasts | " + " | ".join(_pct(r, 2) for r in plain) + " |")
    print(f"| Money lasts, and income is never more than {_pct(args.max_cut)} below the first year | "
          + " | ".join(_pct(r, 2) for r in limited) + " |")

    print(f"\n2. Each at its own safe rate (money lasts in {_pct(args.success)} of paths)\n")
    own = [simulate(s, rate, returns, args.inflation) for s, rate in zip(strategies, plain)]
    print(render_table(strategies, own, args.years, args.portfolio))

if __name__ == "__main__":
    main()
