"""Lifecycle simulator: accumulation → retirement cash flows, CRRA utility, outcome statistics.

Conventions (shared with the web engine, src/utils/glide-path/engine.ts):
  * real (today's) dollars; mid-year contributions/withdrawals earn half a year's return;
  * a balance that would go negative is floored at 0 (absorbing; a leveraged wipeout is ruin);
  * the first retirement year plans to withdraw ``withdrawal_rate`` × the balance at retirement;
    later years plan ``withdrawal_rate`` × the start-of-year balance, kept within
    [−floor, +ceiling] of the first year's amount (the floor-and-ceiling rule of
    analysis/retirement/withdrawal_strategies.py). floor = ceiling = 0 repeats the first year's
    real amount: the "4% rule". Every withdrawal is capped at what the portfolio can afford;
  * consumption = guaranteed income + withdrawal. Guaranteed income starts ``guaranteed_delay``
    years into retirement (0 = at retirement); before then (a bridge) income is the withdrawal;
  * welfare = expected Σ βᵗ·u(consumptionₜ) over retirement years (CRRA u), plus an optional
    bequest term θ·u(final balance + k) with the same γ (θ = 0 by default);
  * during a bridge, consumption inside u(c) counts for at least MIN_GUARANTEED_INCOME (or the
    guaranteed income, if lower), so running out then has a finite cost; shortfall still counts;
  * "depletion" = income shortfall: at least one year the portfolio could not pay the planned
    withdrawal. It does not depend on the amount saved, which scales balance and withdrawal alike.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from analysis.retirement.withdrawal_strategies import floor_ceiling_withdrawal

# Numerical floor on consumption inside u(c): prevents log(0)/division blow-ups. Not a modelled
# spending floor — guaranteed income keeps consumption well above it.
CONSUMPTION_FLOOR = 1.0
# Lowest guaranteed income that gives a stable result (real $/yr; the web app's minimum), and the
# least a bridge year counts for in u(c). Near $0 a few paths that run out decide the score.
MIN_GUARANTEED_INCOME = 10_000.0
# k in the bequest term u(final balance + k), real $: keeps the utility of leaving nothing finite.
BEQUEST_OFFSET = 60_000.0


@dataclass(frozen=True)
class Lifecycle:
    """Household + preference inputs that stay fixed while allocations vary."""

    accum_years: int
    retire_years: int
    start_savings: float
    contribution: float
    guaranteed: np.ndarray       # guaranteed income per retirement year (0 before it starts)
    withdrawal_rate: float       # first-year withdrawal ÷ balance at retirement
    floor: float                 # largest fall below the first-year withdrawal (fraction)
    ceiling: float               # largest rise above it (fraction)
    gamma: float                 # CRRA risk aversion on retirement consumption
    beta: float                  # annual discount factor within retirement
    consumption_floor: np.ndarray | None = None  # least each year counts for in u(c) (bridge years)
    bequest_weight: float = 0.0  # θ on u(final balance + bequest_offset); 0 = no bequest motive
    bequest_offset: float = 1.0  # k > 0: keeps u finite when nothing is left

    @classmethod
    def build(cls, *, accum_years, retire_years, current_savings, annual_contribution,
              guaranteed_income, withdrawal_rate, gamma, beta, floor=0.0, ceiling=0.0,
              guaranteed_delay=0, bequest_weight=0.0, bequest_offset=BEQUEST_OFFSET):
        years = np.arange(retire_years)
        started = years >= guaranteed_delay
        guaranteed = np.where(started, float(guaranteed_income), 0.0)
        bridge_floor = np.where(started, 0.0, min(float(guaranteed_income), MIN_GUARANTEED_INCOME))
        # float(): an integer balance with no working years would make the utility arrays integer.
        return cls(accum_years, retire_years, float(current_savings), annual_contribution, guaranteed,
                   withdrawal_rate, floor, ceiling, gamma, beta, bridge_floor,
                   float(bequest_weight), float(bequest_offset))

    @property
    def n_years(self):
        return self.accum_years + self.retire_years

    @property
    def discount(self):
        return self.beta ** np.arange(self.retire_years)


def crra(c, gamma):
    c = np.maximum(c, CONSUMPTION_FLOOR)
    if abs(gamma - 1.0) < 1e-9:
        return np.log(c)
    return c ** (1.0 - gamma) / (1.0 - gamma)


def ce_from_util(util_per_period, gamma):
    """Certainty-equivalent consumption for a per-period average utility."""
    if abs(gamma - 1.0) < 1e-9:
        return float(np.exp(util_per_period))
    x = (1.0 - gamma) * util_per_period
    if x <= 0.0:  # only reachable when a bequest gain pushes utility past the CRRA bound
        return math.inf
    return float(x ** (1.0 / (1.0 - gamma)))


def _consumption(life, t, withdrawal):
    c = life.guaranteed[t] + withdrawal
    if life.consumption_floor is not None and life.consumption_floor[t] > 0:
        c = np.maximum(c, life.consumption_floor[t])
    return c


def _bequest_utility(final_balance, life):
    """θ·u(W_T + k) per path (zeros when there is no bequest motive)."""
    if life.bequest_weight == 0.0:
        return np.zeros_like(final_balance)
    return life.bequest_weight * crra(final_balance + life.bequest_offset, life.gamma)


def tie_middle_argmax(values, rtol=1e-12):
    """Index of the maximum; among (near-)exact ties, the middle one.

    When the allocation cannot matter every weight scores identically; ``np.argmax`` would then
    return the first (0% equity) candidate, a corner the objective did not choose."""
    values = np.asarray(values, dtype=float)
    best = float(values.max())
    tied = np.flatnonzero(values >= best - rtol * abs(best))
    return int(tied[len(tied) // 2])


def _accumulate(bal, weights_by_year, sample, market, life):
    """Grow balances through the working years (weights_by_year[i] may be scalar or (G,))."""
    for i in range(life.accum_years):
        r = market.annual_returns(weights_by_year[i], sample, i)
        bal = np.maximum(bal * (1 + r), 0.0) + life.contribution * (1 + r / 2)
    return bal


def _retirement_year(bal, first, r, life):
    """One retirement year → (new balance, withdrawal, planned withdrawal).

    ``first`` is the first year's planned withdrawal, ``withdrawal_rate`` × balance at retirement."""
    grown = np.maximum(bal * (1 + r), 0.0)
    planned = first if life.floor == 0.0 and life.ceiling == 0.0 else floor_ceiling_withdrawal(
        bal, first, life.withdrawal_rate, life.floor, life.ceiling)
    withdrawal = np.minimum(planned, grown / (1 + r / 2))
    return grown - withdrawal * (1 + r / 2), withdrawal, planned


def expected_utility(W, sample, market, life):
    """Mean discounted retirement utility for each of G candidate paths.

    W is (n_years, G): one column per candidate allocation path, all evaluated on the same
    ``sample`` (common random numbers). Includes the bequest term. Returns a (G,) array."""
    n = market.path_count(sample)
    bal = _accumulate(np.full((W.shape[1], n), life.start_savings), W, sample, market, life)
    first = life.withdrawal_rate * bal
    disc = life.discount
    eu = np.zeros_like(bal)
    for t in range(life.retire_years):
        r = market.annual_returns(W[life.accum_years + t], sample, life.accum_years + t)
        bal, withdrawal, _ = _retirement_year(bal, first, r, life)
        eu += disc[t] * crra(_consumption(life, t, withdrawal), life.gamma)
    return (eu + _bequest_utility(bal, life)).mean(axis=1)


def path_outcomes(weights, sample, market, life):
    """CE income, average income, shortfall rate, income CV for one per-year path, from today."""
    n = market.path_count(sample)
    bal = _accumulate(np.full(n, life.start_savings), weights, sample, market, life)
    retirement_balance = bal
    first = life.withdrawal_rate * bal
    disc = life.discount
    income = np.zeros(n)
    consumption = np.empty((life.retire_years, bal.shape[0]))
    util = np.zeros(bal.shape[0])
    # A portfolio wiped out before retirement plans to withdraw nothing: a shortfall from year one.
    shortfall = first <= 0.0
    for t in range(life.retire_years):
        i = life.accum_years + t
        r = market.annual_returns(weights[i], sample, i)
        bal, withdrawal, planned = _retirement_year(bal, first, r, life)
        consumption[t] = _consumption(life, t, withdrawal)
        util += disc[t] * crra(consumption[t], life.gamma)
        income += life.guaranteed[t] + withdrawal
        # With a deep floor the planned withdrawal follows the balance and is almost always
        # affordable, so shortfall is ~0; read CE / income CV for tail risk there.
        shortfall |= withdrawal < planned
    bequest_u = _bequest_utility(bal, life)
    # Welfare CE folds the bequest gain over leaving nothing into consumption units; it equals
    # ce_income when θ = 0.
    bequest_gain = float(bequest_u.mean()) - (
        life.bequest_weight * float(crra(life.bequest_offset, life.gamma))
        if life.bequest_weight else 0.0)
    median_income, bad_case_income = np.quantile(income / life.retire_years, (0.5, 0.05))
    return {
        "ce_income": ce_from_util(util.mean() / disc.sum(), life.gamma),
        "welfare_ce": ce_from_util((util.mean() + bequest_gain) / disc.sum(), life.gamma),
        "total_utility": float(util.mean() + bequest_u.mean()),
        # Across paths: median and 5th percentile of each path's average yearly income.
        "median_income": float(median_income),
        "bad_case_income": float(bad_case_income),
        "median_retirement_balance": float(np.median(retirement_balance)),
        "median_bequest": float(np.median(bal)),
        "depletion": float(shortfall.mean()),
        # Mean over paths of each path's coefficient of variation of spending over time.
        "income_cv": float(np.mean(consumption.std(axis=0) / consumption.mean(axis=0))),
    }
