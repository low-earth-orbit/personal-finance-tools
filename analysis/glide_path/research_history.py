#!/usr/bin/env python3
"""Historical-vs-iid glide-path research harness.

Resolves *why* the sequence-preserving block bootstrap pushes the optimal lifetime allocation
toward all-equity while the iid modes do not, by sweeping the marginals x sequencing factorial
and the world-vs-pooled dataset choice. Unlike the web app, this reports the **raw optimized
glide path** (no simplicity bias); the best single constant allocation and the full CE-vs-constant
curve are printed alongside as comparators so you can judge for yourself how peaked each optimum is.

Sections (choose with --sections; default all):
  matrix  : the factorial — iid-mc / historical-iid / historical-block / forward-block, world & pooled
  blocks  : block-length sweep (sequencing strength) on the pooled dataset
  channels: which ingredient flips the answer — corr, marginal shapes, which years were bad
            together, equity-only or bond-only sequencing, vs the full joint sequence structure
  bills-block: a real-bill leg that keeps its own historical persistence
  gamma   : risk-aversion sweep across the key modes
  vr      : variance-ratio diagnostic (mean reversion) for world vs pooled
  bond-decomp: bond VR(10) split into carry, rate-cycle (price) and inflation terms by era
  real-leg: real vs nominal bonds — the simulated real bond's mean x persistence grid, the
            nominal-CMA and VR-matched rows (with and without the historical bond's own yearly
            returns), and a historical real-bond proxy (the JST bond without its inflation term)
  sleeve-blend: fixed nominal/real bond sleeve — CE by real share and equity weight, per regime
  era-seq : 1990-2020 vs full history under block vs iid draws of the same years
  regime-mix: constant-weight regret when the 1990-2020 regime holds with probability p
  episodes: what an all-real sleeve gains with the world wars and the 1970s left out
  cpi-basis: how well US CPI (XSTH's index) tracks Canadian CPI, by era and horizon
  gic-ladder: three-leg sleeve — synthetic short TIPS (XSTH), nominal bonds (ZGB), 5y GIC ladder
  regret  : CE regret of constant weights and the iid recommended glide across historical cuts
  withdrawal: withdrawal-rate, spending-limit and guaranteed-income sweeps under both web modes

  python3 -m analysis.glide_path.research_history --sections matrix vr
  python3 -m analysis.glide_path.research_history --quick          # faster, lower fidelity
"""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor
from dataclasses import replace

import numpy as np

from analysis.shared import jst_history as J

from .markets import CMA_CURVE, build_alloc, forward_anchors
from .recommender import evaluate_path, recommend_glide_path

# Disasters whose inclusion most stresses the equity case under single-country sequencing.
DISASTER_COUNTRIES = ["Germany", "Japan"]
DISASTER_YEARS = ["1914-1923", "1939-1948"]  # WWI + hyperinflation; WWII + aftermath

# Stable six: long, usable series with no hyperinflation, occupation, or market closure.
STABLE_SIX = ["USA", "UK", "Canada", "Australia", "Switzerland", "Sweden"]


# The app's default household: age 25 to 65 saving $10,000 a year from $0, then 30 years retired.
APP_HOUSEHOLD = dict(accum_years=40, retire_years=30, current_savings=0.0,
                     annual_contribution=10_000.0, guaranteed_income=20_000.0)
# Its retirement alone, from about its median balance at 65: the default for the other sections.
# Over a whole life the best constant weight is 90-100% in both of the app's return models, because
# the saving years want stocks whatever the bonds do; the retirement years are where they differ.
RETIREMENT_ONLY = dict(accum_years=0, retire_years=30, current_savings=1_000_000.0,
                       annual_contribution=0.0, guaranteed_income=20_000.0)


def split_sampler(block_asset):
    """Sampler that block-samples one asset's rows and iid-shuffles the other's.

    Removes cross-asset sequencing (and the contemporaneous correlation) while keeping one leg's
    own sequence structure. Pass as ``recommend_glide_path(..., sampler=...)``."""
    def sample(history, n_years, n_paths, *, mode, block_years, seed):
        blk = J.sample_indices(history.observations, n_years, n_paths, mode="historical-block",
                               block_years=block_years, seed=seed, segment_ids=history.segment_ids)
        iid = J.sample_indices(history.observations, n_years, n_paths, mode="historical-iid",
                               block_years=block_years, seed=seed + 1)
        if block_asset == "equity":
            return history.equity[blk], history.fixed_income[iid]
        return history.equity[iid], history.fixed_income[blk]
    return sample


def _parse_windows(tokens):
    windows = []
    for token in tokens:
        if "-" in token[1:]:
            lo, hi = token.split("-", 1)
            windows.append((int(lo), int(hi)))
        else:
            windows.append(int(token))
    return windows


def base_kwargs(args, **overrides):
    """Common recommend_glide_path inputs for the research scenario, plus per-cell overrides."""
    kwargs = dict(
        accum_years=args.accum,
        retire_years=args.retire,
        withdrawal_rate=args.withdrawal_rate,
        floor=args.floor,
        ceiling=args.ceiling,
        guaranteed_income=args.guaranteed_income,
        current_savings=args.savings,
        annual_contribution=args.contrib,
        interval=args.interval,
        gamma=args.gamma,
        n_paths=args.paths,
        passes=args.passes,
    )
    kwargs.update(overrides)
    return kwargs


def glide_string(rec):
    """Per-step equity weights of the RAW optimized glide (the headline recommendation)."""
    return "/".join(f"{entry['equity_pct']:.0f}" for entry in rec["schedule"])


def summary_row(label, rec):
    if "(world)" in label:
        assert rec["params"].get("dataset") == "world", (label, rec["params"].get("dataset"))
    if "(pooled" in label:
        assert rec["params"].get("dataset") == "pooled", (label, rec["params"].get("dataset"))
    edge = rec["ce_income"] - rec["flat_ce_income"]
    return (
        f"  {label:<34} glide[{glide_string(rec):<29}] "
        f"CE ${rec['ce_income']:>7,.0f}  | best-const {rec['flat_equity_pct']:>3.0f}% "
        f"CE ${rec['flat_ce_income']:>7,.0f}  (edge {edge:+,.0f}/yr)  "
        f"shortfall {rec['depletion'] * 100:>4.1f}%"
    )


# Factorial x dataset cells. World cannot exclude countries/years (no per-country structure).
def matrix_cells(args):
    cells = [
        ("iid-mc", dict(return_mode="iid-mc")),
        ("historical-iid (world)", dict(return_mode="historical-iid", dataset="world")),
        ("historical-block (world)", dict(return_mode="historical-block", dataset="world", block_years=args.block_years)),
        ("forward-block (world)", dict(return_mode="forward-block", dataset="world", block_years=args.block_years)),
        ("historical-iid (pooled)", dict(return_mode="historical-iid", dataset="pooled")),
        ("historical-block (pooled)",
         dict(return_mode="historical-block", dataset="pooled", block_years=args.block_years)),
        ("forward-block (pooled)",
         dict(return_mode="forward-block", dataset="pooled", block_years=args.block_years)),
        ("forward-block (pooled, ex-disasters)",
         dict(return_mode="forward-block", dataset="pooled", block_years=args.block_years,
              exclude_countries=DISASTER_COUNTRIES, exclude_years=_parse_windows(DISASTER_YEARS))),
    ]
    return cells


def run_matrix(args):
    print("\n" + "=" * 100)
    print(f"FACTORIAL x DATASET  (raw optimized glide; γ={args.gamma:g}, "
          f"{args.accum}y accum + {args.retire}y retire, ${args.savings:,.0f}, "
          f"withdrawing {args.withdrawal_rate * 100:g}%, guaranteed ${args.guaranteed_income:,.0f})")
    print("=" * 100)
    print("  Rows compare return modes and world/pooled historical datasets under the same household inputs.")
    print("  Interpret the optimized glide, constant-weight comparator, and shortfall columns together.")
    for label, overrides in matrix_cells(args):
        rec = recommend_glide_path(**base_kwargs(args, **overrides))
        print(summary_row(label, rec))


def run_block_sweep(args):
    print("\n" + "=" * 100)
    print("BLOCK-LENGTH SWEEP  (pooled; longer blocks preserve more mean reversion → more equity)")
    print("  block=1 should ~collapse to historical-iid; the response curve measures sequencing's worth.")
    print("=" * 100)
    for mode in ("historical-block", "forward-block"):
        print(f"\n  -- {mode} (pooled) --")
        for block_years in (1, 3, 5, 10, 20, 40):
            rec = recommend_glide_path(
                **base_kwargs(args, return_mode=mode, dataset="pooled", block_years=block_years)
            )
            print(summary_row(f"block={block_years:>2}y", rec))


def run_channels(args):
    """Factorial ladder isolating which ingredient of forward-block flips the optimum.

    a) iid-mc                : normal draws, curve-interpolated intermediate vols (baseline)
    b1) synth-iid (curve corr): iid bivariate NORMAL at the forward arithmetic anchors with the
                                correlation implied by the curve's 60/40 volatility
    b2) synth-iid (hist corr) : same synthetic marginals with historical pooled correlation
    c) rescaled-hist iid     : forward-rescaled real history sampled iid — correlation +
                               non-normal marginal shapes + which years were bad together
                               (history's pairing of stock and bond years), still no sequencing
    c1) tails, normal timing : b2's draws refilled rank for rank with history's values — c's
                               marginal shapes with b2's (Gaussian) pairing of the two assets
    c2) timing, normal tails : history refilled rank for rank with normal values — c's pairing
                               of stock and bond years with normal marginals
    d) equity-block/bond-iid : block-sample equity only, iid-shuffle bonds — equity sequencing
                               (decade reversion AND short-run momentum) without bond persistence
    e) equity-iid/bond-block : the reverse — bond persistence without equity sequencing
    f) forward-block         : the full joint sequence structure (the scenario mode)

    The one-asset cells (d, e) necessarily drop the cross-correlation. b1/b2 isolate only the
    correlation choice; c adds historical marginal shapes and pairing; c1 and c2 split those two.
    """
    eq_m, eq_v, bd_m, bd_v = forward_anchors(CMA_CURVE, 2.1, True)
    raw = J.load_pooled_country_returns()
    historical_corr = float(np.corrcoef(raw.equity, raw.fixed_income)[0, 1])
    w6040 = 0.60
    _, curve_6040_vol = build_alloc(CMA_CURVE, 2.1, True)(np.array(w6040))
    curve_corr = float(
        (curve_6040_vol**2 - w6040**2 * eq_v**2 - (1 - w6040)**2 * bd_v**2)
        / (2 * w6040 * (1 - w6040) * eq_v * bd_v)
    )
    curve_corr = float(np.clip(curve_corr, -1.0, 1.0))
    rescaled = J.rescale_to_targets(
        raw, equity_mean=eq_m, equity_vol=eq_v,
        fixed_income_mean=bd_m, fixed_income_vol=bd_v,
        label_suffix="forward-CMA rescaled",
    )

    def synthetic_corr(corr, label, seed=7):
        rng = np.random.default_rng(seed)
        n_obs = raw.observations
        z = rng.standard_normal((n_obs, 2))
        z[:, 1] = corr * z[:, 0] + np.sqrt(1.0 - corr**2) * z[:, 1]
        return J.ReturnHistory(
            years=np.arange(n_obs),
            equity=J._affine_to_target(eq_m + eq_v * z[:, 0], eq_m, eq_v),
            fixed_income=J._affine_to_target(bd_m + bd_v * z[:, 1], bd_m, bd_v),
            label=label, country_count=0,
        )

    synth_curve = synthetic_corr(curve_corr, f"synthetic normal (curve corr {curve_corr:.2f})")
    synth_history = synthetic_corr(historical_corr, f"synthetic normal (historical corr {historical_corr:.2f})")
    # c1/c2 swap one half of cell c for b2's: values (tails) or pairing (which years were bad
    # together), each a rank-for-rank permutation (_shape_mapped).
    tails_only = J.ReturnHistory(
        years=synth_history.years,
        equity=_shape_mapped(synth_history.equity, rescaled.equity),
        fixed_income=_shape_mapped(synth_history.fixed_income, rescaled.fixed_income),
        label="history's values, normal pairing", country_count=0,
    )
    normal = synthetic_corr(0.0, "normal values", seed=11)
    timing_only = J.ReturnHistory(
        years=synth_history.years,
        equity=_shape_mapped(rescaled.equity, normal.equity),
        fixed_income=_shape_mapped(rescaled.fixed_income, normal.fixed_income),
        label="history's pairing, normal values", country_count=0,
    )

    print("\n" + "=" * 100)
    print(f"CHANNEL FACTORIAL  (curve-implied corr={curve_corr:.3f}; historical pooled corr={historical_corr:.3f})")
    print("  b1/b2 change only correlation at forward arithmetic anchors; c adds marginal shapes and")
    print("  history's pairing of stock and bond years; c1 keeps only the shapes, c2 only the pairing;")
    print("  (d, e) sequence one asset only, which also removes their correlation; f sequences both jointly.")
    print("=" * 100)

    print(summary_row("a) iid-mc",
                      recommend_glide_path(**base_kwargs(args, return_mode="iid-mc"))))
    for label, history in (("b1) synth-iid (curve corr)", synth_curve),
                           ("b2) synth-iid (historical corr)", synth_history),
                           ("c) rescaled-hist iid", rescaled),
                           ("c1) tails, normal timing", tails_only),
                           ("c2) timing, normal tails", timing_only)):
        print(summary_row(label, recommend_glide_path(
            **base_kwargs(args, return_mode="historical-iid", history=history))))
    fwd = base_kwargs(args, return_mode="forward-block", dataset="pooled",
                      block_years=args.block_years)
    print(summary_row("d) equity-block/bond-iid",
                      recommend_glide_path(**fwd, sampler=split_sampler("equity"))))
    print(summary_row("e) equity-iid/bond-block",
                      recommend_glide_path(**fwd, sampler=split_sampler("fixed_income"))))
    print(summary_row("f) forward-block (joint)", recommend_glide_path(**fwd)))


def run_gamma_sweep(args):
    print("\n" + "=" * 100)
    print("RISK-AVERSION SWEEP  (does the mode ranking hold across γ?)")
    print("=" * 100)
    modes = [
        ("iid-mc", dict(return_mode="iid-mc")),
        ("historical-block (world)", dict(return_mode="historical-block", dataset="world", block_years=args.block_years)),
        ("historical-block (pooled)",
         dict(return_mode="historical-block", dataset="pooled", block_years=args.block_years)),
        ("forward-block (pooled)",
         dict(return_mode="forward-block", dataset="pooled", block_years=args.block_years)),
    ]
    gammas = (1.0, 2.0, 4.0, 8.0)
    iid_glides = {}
    for gamma in gammas:
        print(f"\n  -- γ = {gamma:g} --")
        for label, overrides in modes:
            rec = recommend_glide_path(**base_kwargs(args, gamma=gamma, **overrides))
            print(summary_row(label, rec))
            if label == "iid-mc":
                iid_glides[gamma] = np.asarray(rec["equity_by_year"], dtype=float)

    # Cross-scoring: if γ only rescales CE (constant-dollar spending), a glide optimized for one
    # γ scores about the same as any other γ's glide under every γ.
    print("\n  iid-mc glides cross-scored (CE $/yr; rows = γ used to score, columns = γ optimized for)")
    print(f"  {'score γ':>8} " + " ".join(f"{'opt γ=' + format(g, 'g'):>10}" for g in gammas)
          + f" {'spread':>8}")
    for score_gamma in gammas:
        kwargs = base_kwargs(args, gamma=score_gamma, return_mode="iid-mc")
        ces = [evaluate_path(iid_glides[g], **kwargs)["ce_income"] for g in gammas]
        print(f"  {score_gamma:>8g} " + " ".join(f"{ce:>10,.0f}" for ce in ces)
              + f" {max(ces) - min(ces):>8,.0f}")


def _history_cuts():
    """Era / country cuts shared by the ``vr`` and ``bond-decomp`` sections (pooled kwargs)."""
    all_countries = [c for c in J.load_jst_frame()["country"].dropna().unique()]
    not_stable = [c for c in all_countries if c not in STABLE_SIX]
    return [
        ("full 1871-2020", {}),
        ("post-1950", {"exclude_years": [(1871, 1949)]}),
        ("ex Germany+Japan", {"exclude_countries": DISASTER_COUNTRIES}),
        ("stable six", {"exclude_countries": not_stable}),
        ("1990-2020 infl-target", {"exclude_years": [(1871, 1989)]}),
    ]


def run_variance_ratios(args):
    from analysis.shared.jst_history import (
        load_pooled_bills,
        load_pooled_country_returns,
        load_world_bills,
        load_world_returns,
        variance_ratio,
    )

    print("\n" + "=" * 100)
    print("VARIANCE RATIO  (arithmetic-return basis; VR<1 = mean reversion)")
    print("  bills = empirical short asset: real return on rolling gov bills (nominal,")
    print("          bill_rate deflated by CPI)")
    print("=" * 100)
    horizons = [1, 2, 5, 10, 15]
    disaster_windows = _parse_windows(DISASTER_YEARS)
    datasets = [
        ("world", load_world_returns(), load_world_bills()),
        ("pooled", load_pooled_country_returns(), load_pooled_bills()),
        ("pooled ex-disasters",
         load_pooled_country_returns(
             exclude_countries=DISASTER_COUNTRIES, exclude_years=disaster_windows),
         load_pooled_bills(
             exclude_countries=DISASTER_COUNTRIES, exclude_years=disaster_windows)),
    ]
    head = "  ".join(f"q={q:>2}" for q in horizons)
    print(f"\n  {'dataset':<22} {'asset':<7} eq.vol  {head}")
    for name, history, bills in datasets:
        bill_series, bill_segments = bills
        rows = (
            ("equity", history.equity, history.segment_ids),
            ("bonds", history.fixed_income, history.segment_ids),
            ("bills", bill_series, bill_segments),
        )
        for asset, series, segments in rows:
            vols = "  ".join(
                f"{variance_ratio(series, q, segments, basis='arithmetic'):>4.2f}" for q in horizons
            )
            vol = f"{series.std() * 100:>5.1f}%"
            print(f"  {name:<22} {asset:<7} {vol}  {vols}")

    # Era / country cuts (pooled basis): does bond mean reversion in any era carry over
    # to the empirical short asset? The 1990–2020 inflation-targeting cut is the test —
    # bonds flip to VR<1 there (the secular rate decline), bills do not.
    cuts = _history_cuts()
    def iid_null(series, segments, reps=300, seed=20260604):
        """Mean and 5th-95th percentile under within-segment permutation."""
        series = np.asarray(series, dtype=float)
        rng = np.random.default_rng(seed)
        values = []
        if segments is None:
            groups = [np.arange(len(series))]
        else:
            segments = np.asarray(segments)
            changes = np.flatnonzero(np.diff(segments) != 0) + 1
            groups = np.split(np.arange(len(series)), changes)
        for _ in range(reps):
            shuffled = series.copy()
            for indices in groups:
                shuffled[indices] = rng.permutation(shuffled[indices])
            values.append(variance_ratio(shuffled, 10, segments, basis="arithmetic"))
        return float(np.mean(values)), tuple(float(x) for x in np.percentile(values, [5, 95]))

    def joint_null(series, years, segments, reps=1000, seed=20260606):
        """Same calendar-year permutation applied to every country, which keeps cross-country
        co-movement (the within-segment null treats 16 correlated countries as independent).
        Needs a balanced panel (every segment covers the same years); else None."""
        series, years = np.asarray(series, dtype=float), np.asarray(years)
        segments = np.asarray(segments)
        changes = np.flatnonzero(np.diff(segments) != 0) + 1
        groups = np.split(np.arange(len(series)), changes)
        span = years[groups[0]]
        if any(not np.array_equal(years[g], span) for g in groups):
            return None
        rng = np.random.default_rng(seed)
        values = []
        for _ in range(reps):
            order = rng.permutation(len(span))
            shuffled = series.copy()
            for indices in groups:
                shuffled[indices] = series[indices][order]
            values.append(variance_ratio(shuffled, 10, segments, basis="arithmetic"))
        values = np.asarray(values)
        return float(values.mean()), tuple(float(x) for x in np.percentile(values, [5, 95]))

    print("\n  Era / country cuts — arithmetic VR(10), plus within-segment iid null (300 permutations)")
    print("  timing: corr = stock/bond correlation; both10 = share of the bond's worst-decile years that")
    print("  are also equity's worst decile (0.10 if unrelated, ~0.21 for a normal pair at corr 0.29)")
    print(f"  {'cut':<24} {'eqVR':>5} {'bondVR':>6} {'billVR':>6} {'eq null':>17} {'bond null':>19} {'billVol':>7} {'n':>5}"
          f" {'corr':>5} {'both10':>6}")
    for cut_i, (cut_name, kw) in enumerate(cuts):
        history = load_pooled_country_returns(**kw)
        bill_series, bill_segments = load_pooled_bills(**kw)
        eq_vr = variance_ratio(history.equity, 10, history.segment_ids, basis="arithmetic")
        bond_vr = variance_ratio(history.fixed_income, 10, history.segment_ids, basis="arithmetic")
        bill_vr = variance_ratio(bill_series, 10, bill_segments, basis="arithmetic")
        eq_null = iid_null(history.equity, history.segment_ids, seed=20260604 + cut_i * 2)
        bond_null = iid_null(history.fixed_income, history.segment_ids, seed=20260605 + cut_i * 2)
        bill_vol = bill_series.std() * 100
        corr = float(np.corrcoef(history.equity, history.fixed_income)[0, 1])
        _, both10, _ = _timing_stats(history.equity, history.fixed_income, history.segment_ids)
        print(f"  {cut_name:<24} {eq_vr:>5.2f} {bond_vr:>6.2f} {bill_vr:>6.2f} "
              f"{eq_null[0]:>5.2f}[{eq_null[1][0]:.2f},{eq_null[1][1]:.2f}] "
              f"{bond_null[0]:>5.2f}[{bond_null[1][0]:.2f},{bond_null[1][1]:.2f}] "
              f"{bill_vol:>6.1f}% {history.observations:>5} {corr:>5.2f} {both10:>6.2f}")
        joint = joint_null(history.fixed_income, history.years, history.segment_ids)
        if joint is not None:
            observed = bond_vr
            print(f"  {'':<24} bond joint-year null (balanced panel, 1000 permutations): "
                  f"{joint[0]:.2f} [{joint[1][0]:.2f}, {joint[1][1]:.2f}] vs observed {observed:.2f}")


def _rolling_sums(values, segments, years=10):
    """Overlapping ``years``-year sums of ``values``, never spanning a segment boundary."""
    runs = [r for r in J._split_segments(values, segments) if len(r) >= years]
    return np.concatenate([np.convolve(r, np.ones(years), "valid") for r in runs])


def run_bond_decomposition(args):
    """Split pooled real-bond (and bill) persistence into rate and inflation terms.

    real = (carry + price - inflation) / (1 + inflation) exactly, so each term's covariance
    with the 10-year real sum adds up to the bond VR(10) reported by ``vr``.
    """
    print("\n" + "=" * 100)
    print("BOND PERSISTENCE DECOMPOSITION  (arithmetic basis; contributions sum to bond VR)")
    print("  carry     = prior-year long yield            (income)")
    print("  price     = nominal return minus carry       (yield changes: the rate cycle)")
    print("  inflation = -CPI change                      (erosion of the nominal claim)")
    print("  each term deflated by (1 + CPI); attribution by Cov(10y real sum, 10y term sum)")
    print("=" * 100)
    names = J.BOND_COMPONENTS
    head = "  ".join(f"{n:>9}" for n in names)
    print(f"\n  {'cut':<24} {'n':>5} {'bondVR10':>8}  {head}   corr10(price,infl)  infl-only VR10")
    for cut_name, kw in _history_cuts():
        panel, segments = J.load_pooled_bond_components(**kw)
        history = J.load_pooled_country_returns(**kw)
        if not np.allclose(panel["fixed_income"].to_numpy(), history.fixed_income):
            raise AssertionError(f"{cut_name}: component rows diverge from the pooled history")
        total = panel["fixed_income"].to_numpy()
        parts = {n: panel[n].to_numpy() for n in names}
        contrib = J.variance_decomposition(total, parts, 10, segments)
        vr = J.variance_ratio(total, 10, segments)
        cells = "  ".join(f"{contrib[n]:>4.2f} {contrib[n] / vr:>4.0%}" for n in names)
        corr = np.corrcoef(_rolling_sums(parts["price"], segments),
                           _rolling_sums(parts["inflation"], segments))[0, 1]
        infl_vr = J.variance_ratio(parts["inflation"], 10, segments)
        print(f"  {cut_name:<24} {len(total):>5} {vr:>8.2f}  {cells}   {corr:>17.2f}  {infl_vr:>14.2f}")

    print("\n  Bills: real = (bill rate - CPI) / (1 + CPI); rate-only VR10 is the deflated bill rate alone")
    print(f"  {'cut':<24} {'n':>5} {'billVR10':>8}  {'rate':>9}  {'inflation':>9}   rate-only VR10")
    for cut_name, kw in _history_cuts():
        panel, segments = J.load_pooled_bill_components(**kw)
        total = panel["bills"].to_numpy()
        parts = {n: panel[n].to_numpy() for n in ("rate", "inflation")}
        contrib = J.variance_decomposition(total, parts, 10, segments)
        vr = J.variance_ratio(total, 10, segments)
        cells = "  ".join(f"{contrib[n]:>4.2f} {contrib[n] / vr:>4.0%}" for n in parts)
        rate_vr = J.variance_ratio(parts["rate"], 10, segments)
        print(f"  {cut_name:<24} {len(total):>5} {vr:>8.2f}  {cells}   {rate_vr:>14.2f}")


def run_bills_block(args):
    """Block bootstrap with a real **bills** leg carrying its OWN historical persistence.

    This replaces the long-bond leg with JST's empirical real short-bill series — rescaled to the given bills marginals (default
    0.75% real / 2% vol) — and block-bootstraps it jointly with equity. So the bills leg keeps its
    real-world inflation persistence (arithmetic VR(10y) printed below): the honest
    "real-world GIC/bill ladder" answer.
    """
    eq_m, eq_v, _, _ = forward_anchors(CMA_CURVE, 2.1, True)
    bill_m, bill_v = args.bills_mean / 100.0, args.bills_vol / 100.0

    # Joint per-country equity+bills panel: inner-join on year so both legs are present and paired,
    # with shared per-country segment ids (no block bridges countries/gaps).
    frame = J.load_jst_frame()
    eq_parts, bill_parts, seg_country, seg_years = [], [], [], []
    for country in frame["country"].dropna().unique():
        sub = frame[frame["country"] == country]
        eq = J.real_stock_fixed_income_returns(sub)[["year", "equity"]]
        bl = J.real_bill_returns(sub)  # ["year", "bills"]
        merged = eq.merge(bl, on="year", how="inner").sort_values("year")
        if merged.empty:
            continue
        eq_parts.append(merged["equity"].to_numpy(dtype=float))
        bill_parts.append(merged["bills"].to_numpy(dtype=float))
        seg_country.append(np.full(len(merged), country))
        seg_years.append(merged["year"].to_numpy(dtype=int))
    equity = np.concatenate(eq_parts)
    bills = np.concatenate(bill_parts)
    years = np.concatenate(seg_years)
    segment_ids = J._assign_segments(np.concatenate(seg_country), years)

    joint = J.rescale_to_targets(
        J.ReturnHistory(years=years, equity=equity, fixed_income=bills,
                        label="equity+bills joint", country_count=len(eq_parts),
                        segment_ids=segment_ids),
        equity_mean=eq_m, equity_vol=eq_v, fixed_income_mean=bill_m, fixed_income_vol=bill_v,
        label_suffix="forward-CMA rescaled (bills)")

    print("\n" + "=" * 100)
    print("BLOCK BOOTSTRAP with a REAL BILLS leg (bills keep their own historical persistence)")
    print(f"  bills marginals: {args.bills_mean:.2f}% real / {args.bills_vol:.2f}% vol; "
          f"equity keeps full forward-block sequencing. Compare to the nominal-bond forward-block run.")
    print(f"  bills VR(10y) = {J.variance_ratio(joint.fixed_income, 10, joint.segment_ids):.2f} "
          f"(iid null = 1.0; >1 = persistent inflation bleed)")
    print("=" * 100)
    # `joint` is already rescaled (equity to the forward anchors, bills to the bills marginals),
    # so block-sample it as-is. (Running it as forward-block would rescale the bills leg again,
    # to the BOND anchors — an earlier version of this section did exactly that.)
    rec = recommend_glide_path(**base_kwargs(
        args, return_mode="historical-block", dataset="pooled", block_years=args.block_years,
        history=joint))
    print(summary_row("bills (block, own persistence)", rec))

    rng = np.random.default_rng(11)
    iid_bills = bill_m + bill_v * rng.standard_normal(joint.observations)
    iid_hist = J.ReturnHistory(years=joint.years, equity=joint.equity, fixed_income=iid_bills,
                               label="bills-iid", country_count=joint.country_count,
                               segment_ids=joint.segment_ids)

    rec_iid = recommend_glide_path(**base_kwargs(
        args, return_mode="historical-block", dataset="pooled", block_years=args.block_years,
        history=iid_hist, sampler=split_sampler("equity")))
    print(summary_row("bills (iid, VR=1 — for contrast)", rec_iid))


def real_leg(hist, mean, vol, phi, corr, seed=7, *, link=0.0, nominal=None):
    """Synthetic real-asset return series aligned row-for-row with ``hist``.

    A standardized AR(1) (restarted at each country segment) is mixed with the standardized
    equity series to hit the target equity correlation, then affine-mapped to the exact target
    mean/vol. Block-sampling it jointly with equity keeps both the correlation and persistence.

    ``nominal`` (row-aligned nominal bond returns before inflation, from ``real_bond_proxy``)
    adds a second target: a correlation of ``link`` with that series. Real and nominal bonds
    share moves in real yields, not the nominal bond's inflation losses, so the link is to the
    return without them. ``phi`` then sets the persistence of the unshared part only."""
    n = hist.observations
    seg = hist.segment_ids if hist.segment_ids is not None else np.zeros(n, dtype=int)
    z_eq = (hist.equity - hist.equity.mean()) / hist.equity.std()
    rng = np.random.default_rng(seed)
    ar = np.empty(n)
    prev, x = None, 0.0
    for i in range(n):
        if seg[i] != prev:
            x, prev = rng.standard_normal(), seg[i]
        else:
            x = phi * x + rng.standard_normal() * np.sqrt(1 - phi * phi)
        ar[i] = x
    if nominal is None:
        mixed = corr * z_eq + np.sqrt(1 - corr * corr) * ar
    else:
        z_nom = (nominal - nominal.mean()) / nominal.std()
        shared = float(np.mean(z_eq * z_nom))
        targets = np.array([corr, link])
        loads = np.linalg.solve([[1.0, shared], [shared, 1.0]], targets)
        mixed = loads[0] * z_eq + loads[1] * z_nom + np.sqrt(1 - loads @ targets) * ar
    return J._affine_to_target(mixed, mean, vol)


def _regret_regimes(args):
    return [
        ("full 1871-2020", dict(return_mode="forward-block", dataset="pooled")),
        ("post-1950", dict(return_mode="forward-block", dataset="pooled",
                            exclude_years=[(1871, 1949)])),
        ("ex Germany+Japan", dict(return_mode="forward-block", dataset="pooled",
                                   exclude_countries=DISASTER_COUNTRIES)),
        ("stable six", dict(return_mode="forward-block", dataset="pooled",
                            exclude_countries=None)),
        ("1990-2020", dict(return_mode="forward-block", dataset="pooled",
                            exclude_years=[(1871, 1989)])),
        ("iid-mc", dict(return_mode="iid-mc", dataset="pooled")),
    ]


def run_regret(args):
    """Compare constant-weight CE regret across historical cuts and the iid regime."""
    from analysis.shared.jst_history import load_jst_frame

    all_countries = [c for c in load_jst_frame()["country"].dropna().unique()]
    not_stable = [c for c in all_countries if c not in STABLE_SIX]
    regimes = _regret_regimes(args)
    regimes[3] = ("stable six", dict(return_mode="forward-block", dataset="pooled",
                                      exclude_countries=not_stable))
    weights = [40, 50, 60, 70, 80, 90, 100]
    recs = {}
    for label, overrides in regimes:
        recs[label] = recommend_glide_path(
            **base_kwargs(args, floor=0.0, ceiling=0.0, return_flat_curve=True, **overrides)
        )

    print("\n" + "=" * 100)
    print("CE REGRET — constant-$ lifecycle, forward-block pooled cuts + iid-mc")
    print("  regret = regime best constant CE minus CE at the listed constant weight; lower is better")
    print("=" * 100)
    print(f"  {'regime':<22} " + " ".join(f"{w:>7}%" for w in weights) + "   best")
    regrets = {}
    for label, _ in regimes:
        by_weight = {round(p["equity_pct"]): p["ce_income"] for p in recs[label]["flat_curve"]}
        best_weight, best_ce = max(by_weight.items(), key=lambda item: item[1])
        regrets[label] = {w: best_ce - by_weight[w] for w in weights}
        cells = " ".join(f"{regrets[label][w]:>6.0f}" for w in weights)
        print(f"  {label:<22} {cells}   {best_weight:>3.0f}% (${best_ce:,.0f})")

    forward_labels = [label for label, overrides in regimes if overrides["return_mode"] == "forward-block"]
    for title, labels in (("max forward-block cut", forward_labels), ("max all six regimes", list(recs))):
        maxima = {w: max(regrets[label][w] for label in labels) for w in weights}
        minimax = min(maxima, key=maxima.get)
        print(f"\n  {title}: " + " ".join(
            f"{w:>3}%{('*' if w == minimax else '')} {maxima[w]:>5.0f}" for w in weights
        ) + f"  (* minimax={minimax}%)")

    iid_path = np.asarray(recs["iid-mc"]["equity_by_year"], dtype=float)
    print("\n  iid-mc recommended glide scored in each regime (regime best constant CE - path CE)")
    print(f"  {'regime':<22} {'path CE':>10} {'regret':>10}")
    for label, overrides in regimes:
        eval_kwargs = base_kwargs(
            args,
            floor=0.0,
            ceiling=0.0,
            n_paths=max(args.paths, 40_000),
            **overrides,
        )
        score = evaluate_path(iid_path, **eval_kwargs)
        best_ce = max(p["ce_income"] for p in recs[label]["flat_curve"])
        print(f"  {label:<22} ${score['ce_income']:>9,.0f} ${best_ce - score['ce_income']:>9,.0f}")


def run_withdrawal(args):
    """Withdrawal rate, spending limits and guaranteed income for the app's default household."""
    print("\n" + "=" * 100)
    print("WITHDRAWAL RATE, SPENDING LIMITS, GUARANTEED INCOME  (app default household, 40y + 30y)")
    print("=" * 100)
    sweeps = [
        ("withdrawal rate (constant dollars)",
         [(f"{wr:g}%", dict(withdrawal_rate=wr / 100)) for wr in (2, 2.5, 3, 3.5, 4, 4.5, 5, 6)]),
        ("maximum cut / maximum raise at 4%",
         [(f"-{cut:.0%} / +{up:.0%}", dict(withdrawal_rate=0.04, floor=cut, ceiling=up))
          for cut, up in ((0, 0), (0.15, 0), (0.15, 0.20), (0.30, 0.20), (0.90, 2.0))]),
        ("guaranteed income at 4% (constant dollars)",
         [(f"${g:,.0f}", dict(withdrawal_rate=0.04, guaranteed_income=g))
          for g in (10_000.0, 20_000.0, 40_000.0)]),
    ]
    for mode in ("iid-mc", "forward-block"):
        for title, cells in sweeps:
            print(f"\n  -- {title}, {mode} --")
            for label, overrides in cells:
                kwargs = base_kwargs(args, **{**APP_HOUSEHOLD, "floor": 0.0, "ceiling": 0.0,
                                              "return_mode": mode, "dataset": "pooled",
                                              "block_years": args.block_years, **overrides})
                rec = recommend_glide_path(**kwargs)
                print(summary_row(label, rec), flush=True)


# Sleeve-blend / regime-mixture inputs: the 1990-2020 cut, the base simulated real bond
# (arithmetic real mean, vol, phi, equity corr; methodology note §4c-§4d) and the path seeds that
# every real-leg result is averaged over. The base mean, 1.50%, sits 0.3pp below the nominal
# bond CMA's 1.81% real: a small inflation risk premium and a Canadian investor's costs.
POST_1990 = [(1871, 1989)]
REAL_VOL, REAL_CORR = 0.055, 0.30  # the nominal CMA's volatility and equity correlation
# Correlation of a real bond's real return with a nominal bond's return before inflation. From
# constant-maturity 5- and 10-year TIPS and Treasuries (FRED), calendar years 2004-2025: 0.64-0.65.
REAL_NOMINAL_LINK = 0.65
SHORT_TIPS_LINK = 0.53  # 5-year TIPS against the 10-year Treasury on the same data: 0.52-0.55
REAL_LEG_PARAMS = {"base 1.50%": (0.015, REAL_VOL, 0.30, REAL_CORR)}
LEG_SEEDS = tuple(range(1, 11))
SLEEVE_SHARES = (0.0, 0.25, 0.5, 0.75, 1.0)
CONSTANT_WEIGHTS = (30, 40, 50, 60, 70, 80, 90, 100)


def _forward_rescaled(**load_kwargs):
    eq_m, eq_v, bd_m, bd_v = forward_anchors(CMA_CURVE, 2.1, True)
    return J.rescale_to_targets(
        J.load_pooled_country_returns(**load_kwargs),
        equity_mean=eq_m, equity_vol=eq_v, fixed_income_mean=bd_m, fixed_income_vol=bd_v,
        label_suffix="forward-CMA rescaled",
    )


def _regime(**load_kwargs):
    """A forward-rescaled history and its row-aligned nominal bond returns before inflation."""
    return _forward_rescaled(**load_kwargs), real_bond_proxy(**load_kwargs)


def _blended(regime, share, variant, seed=7):
    """History whose non-equity leg is (1 - share) nominal bonds + share synthetic real asset."""
    hist, nominal = regime
    real = real_leg(hist, *REAL_LEG_PARAMS[variant], seed=seed, link=REAL_NOMINAL_LINK,
                    nominal=nominal)
    return J.ReturnHistory(years=hist.years, equity=hist.equity,
                           fixed_income=(1 - share) * hist.fixed_income + share * real,
                           label=f"{variant} s={share:g}", country_count=hist.country_count,
                           segment_ids=hist.segment_ids)


def _constant_ce(args, history, sampler=None, mode="historical-block"):
    """CE income of each constant equity weight on one fixed sample (common random numbers)."""
    kwargs = base_kwargs(args, floor=0.0, ceiling=0.0, n_paths=max(args.paths, 8_000),
                         return_mode=mode, dataset="pooled",
                         block_years=args.block_years, history=history, sampler=sampler)
    years = args.accum + args.retire
    return {w: evaluate_path(np.full(years, w / 100), **kwargs)["ce_income"] for w in CONSTANT_WEIGHTS}


def run_era_sequencing(args):
    """Does the 1990-2020 interior optimum need that era's sequencing (bond mean reversion)?

    Same forward-rescaled history, sampled in 10-year blocks or as independent years. If the
    best constant weight is the same under both, the era's correlation and marginals drive it,
    not its variance ratios."""
    print("\n" + "=" * 100)
    print("ERA SEQUENCING  (constant-weight CE, $000/yr; block vs iid draws of the same years)")
    print("=" * 100)
    for label, kw in (("full 1871-2020", {}), ("1990-2020", {"exclude_years": POST_1990})):
        hist = _forward_rescaled(**kw)
        corr = np.corrcoef(hist.equity, hist.fixed_income)[0, 1]
        for mode in ("historical-block", "historical-iid"):
            ce = _constant_ce(args, hist, mode=mode)
            best = max(ce, key=ce.get)
            cells = " ".join(f"{w}:{ce[w] / 1000:.1f}" for w in CONSTANT_WEIGHTS)
            print(f"  {label:<15} corr {corr:+.2f} {mode:<17} best {best:>3}%  {cells}")


def _mean_ce(args, regime, share, variant):
    """Constant-weight CE averaged over the real leg's path seeds (a nominal-only row needs one)."""
    seeds = LEG_SEEDS if share > 0 else LEG_SEEDS[:1]
    ces = [_constant_ce(args, _blended(regime, share, variant, seed=s)) for s in seeds]
    return {w: float(np.mean([c[w] for c in ces])) for w in CONSTANT_WEIGHTS}


def run_sleeve_blend(args):
    """Fixed nominal/real bond sleeve: CE by real share s and constant equity weight, per regime.

    Both histories are rescaled to the same forward anchors, so the regimes differ only in
    volatility, correlation and sequencing. The real leg is generated per history."""
    regimes = {"full 1871-2020": _regime(), "1990-2020": _regime(exclude_years=POST_1990)}
    print("\n" + "=" * 100)
    print("SLEEVE BLEND  (non-equity leg = (1-s) nominal bonds + s synthetic real asset; constant-$)")
    print("  cells: CE income $k per constant equity weight; best = best weight on that row")
    print("=" * 100)
    for variant in REAL_LEG_PARAMS:
        for label, regime in regimes.items():
            print(f"\n  {variant} real leg, {label}")
            print(f"  {'s':>5} " + " ".join(f"{w:>6}%" for w in CONSTANT_WEIGHTS) + "    best")
            for share in SLEEVE_SHARES:
                ce = _mean_ce(args, regime, share, variant)
                best = max(ce, key=ce.get)
                print(f"  {share:>5.2f} " + " ".join(f"{ce[w] / 1e3:>7.1f}" for w in CONSTANT_WEIGHTS)
                      + f"    {best}% (${ce[best]:,.0f})")


def mixture_sampler(n_first, p_second, switch_years=None):
    """Sampler over a history made of two stacked regimes (rows [:n_first] and [n_first:]).

    Each path lives in the second regime with probability ``p_second``, else the first; each
    regime is block-sampled within its own rows. With ``switch_years`` the regime is redrawn each
    year with probability 1/switch_years (mean regime length; stationary share stays p_second)."""
    def sample(history, n_years, n_paths, *, mode, block_years, seed):
        seg = history.segment_ids
        idx_a = J.sample_indices(n_first, n_years, n_paths, mode="historical-block",
                                 block_years=block_years, seed=seed, segment_ids=seg[:n_first])
        seg_b = seg[n_first:] - seg[n_first:].min()
        idx_b = n_first + J.sample_indices(history.observations - n_first, n_years, n_paths,
                                           mode="historical-block", block_years=block_years,
                                           seed=seed + 1, segment_ids=seg_b)
        rng = np.random.default_rng(seed + 2)
        state = rng.random(n_paths) < p_second
        if switch_years is None:
            in_b = np.broadcast_to(state, (n_years, n_paths))
        else:
            in_b = np.empty((n_years, n_paths), dtype=bool)
            for t in range(n_years):
                redraw = rng.random(n_paths) < 1 / switch_years
                state = np.where(redraw, rng.random(n_paths) < p_second, state)
                in_b[t] = state
        idx = np.where(in_b, idx_b, idx_a)
        return history.equity[idx], history.fixed_income[idx]
    return sample


def _stacked_regimes(full, recent, share, variant, seed):
    """The full-history and 1990-2020 cuts, each with its own real leg, stacked into one history."""
    a = _blended(full, share, variant, seed=seed)
    b = _blended(recent, share, variant, seed=seed)
    return J.ReturnHistory(
        years=np.concatenate([a.years, b.years]),
        equity=np.concatenate([a.equity, b.equity]),
        fixed_income=np.concatenate([a.fixed_income, b.fixed_income]),
        label="regime mixture", country_count=a.country_count,
        segment_ids=np.concatenate([a.segment_ids, b.segment_ids + a.segment_ids.max() + 1]),
    )


def run_regime_mix(args):
    """Regret of constant weights when the 1990-2020 regime holds with probability p.

    The history stacks the full sample and the 1990-2020 cut (both forward-rescaled); each path
    draws its regime once (or switches with a 30-year mean regime length). Regret is the best
    constant CE at that p minus the weight's CE, in % of the best."""
    full, recent = _regime(), _regime(exclude_years=POST_1990)
    n_full = full[0].observations
    probs = (0.0, 0.2, 0.4, 0.6, 0.8, 1.0)
    print("\n" + "=" * 100)
    print("REGIME MIXTURE  (p = probability the 1990-2020 regime holds; regret % of that p's best CE)")
    print("=" * 100)
    for variant in REAL_LEG_PARAMS:
        for share in (0.0, 0.5, 1.0):
            seeds = LEG_SEEDS if share > 0 else LEG_SEEDS[:1]
            stacks = [_stacked_regimes(full, recent, share, variant, s) for s in seeds]
            for switch in (None, 30):
                curves = {p: {w: 0.0 for w in CONSTANT_WEIGHTS} for p in probs}
                for stacked in stacks:
                    for p in probs:
                        ce = _constant_ce(args, stacked, mixture_sampler(n_full, p, switch))
                        for w in CONSTANT_WEIGHTS:
                            curves[p][w] += ce[w] / len(stacks)
                tag = "fixed per path" if switch is None else f"switch ~{switch}y"
                print(f"\n  {'nominal only' if share == 0 else variant + ' real leg'}, s={share:g}, {tag}")
                print(f"  {'weight':>6} " + " ".join(f"p={p:<4g}" for p in probs) + "   max")
                for w in CONSTANT_WEIGHTS:
                    reg = [100 * (1 - curves[p][w] / max(curves[p].values())) for p in probs]
                    print(f"  {w:>5}% " + " ".join(f"{r:>6.2f}" for r in reg) + f"  {max(reg):>5.2f}")


# World wars with their aftermath, and the 1970s inflation: the years most of §4's case rests on.
WAR_YEARS = _parse_windows(DISASTER_YEARS)
INFLATION_YEARS = [(1970, 1982)]
EPISODE_CUTS = {
    "full 1871-2020": [],
    "without the wars": WAR_YEARS,
    "without 1970-1982": INFLATION_YEARS,
    "without either": WAR_YEARS + INFLATION_YEARS,
    "without either, pre-1990": WAR_YEARS + INFLATION_YEARS + [(1990, 2020)],
    "1990-2020": POST_1990,
}


def _episode_task(task):
    """Constant-weight CE per bond leg on one history cut. Seed None: the nominal bond and the
    real-bond proxy; otherwise the simulated real bond at two stock correlations."""
    args, cut, seed = task
    hist, nominal = _regime(exclude_years=EPISODE_CUTS[cut] or None)
    mean, vol, phi, corr = REAL_LEG_PARAMS["base 1.50%"]
    if seed is None:
        legs = {"nominal": hist.fixed_income, "proxy": J._affine_to_target(nominal, mean, vol)}
    else:
        nominal_corr = float(np.corrcoef(hist.equity, hist.fixed_income)[0, 1])
        legs = {name: real_leg(hist, mean, vol, phi, c, seed=seed, link=REAL_NOMINAL_LINK,
                               nominal=nominal)
                for name, c in (("simulated", corr), ("simulated, nominal corr", nominal_corr))}
    return {name: _constant_ce(args, replace(hist, fixed_income=leg)) for name, leg in legs.items()}


def run_episodes(args):
    """Gain of an all-real over an all-nominal bond sleeve, each at its best constant weight, with
    the wars and the 1970s left out. Every cut is rescaled to the same forward anchors, so cuts
    differ in pattern, not in average return. Removing years also cuts long bad runs short."""
    print("\n" + "=" * 100)
    print("EPISODES  (CE gain of an all-real 1.50% sleeve over all-nominal; best constant weights)")
    print("=" * 100)
    print(f"  {'history':<26}{'VR10':>6}{'corr':>6}{'nominal CE':>18}"
          f"{'simulated':>16}{'at nominal corr':>18}{'proxy':>16}")
    tasks = [(args, cut, seed) for cut in EPISODE_CUTS for seed in (None, *LEG_SEEDS)]
    with ProcessPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(_episode_task, tasks))
    for cut, years in EPISODE_CUTS.items():
        hist = _forward_rescaled(exclude_years=years or None)
        fixed, *seeded = [r for t, r in zip(tasks, results) if t[1] == cut]
        ces = dict(fixed)
        for name in seeded[0]:
            ces[name] = {w: float(np.mean([r[name][w] for r in seeded])) for w in CONSTANT_WEIGHTS}
        best = {name: max(ce, key=ce.get) for name, ce in ces.items()}
        base = ces["nominal"][best["nominal"]]
        cells = "".join(f"{f'{100 * (ces[n][best[n]] / base - 1):+.1f}% ({best[n]}%)':>{width}}"
                        for n, width in (("simulated", 16), ("simulated, nominal corr", 18), ("proxy", 16)))
        nominal_cell = f"${base:,.0f} ({best['nominal']}%)"
        print(f"  {cut:<26}{J.variance_ratio(hist.fixed_income, 10, hist.segment_ids):>6.2f}"
              f"{np.corrcoef(hist.equity, hist.fixed_income)[0, 1]:>6.2f}{nominal_cell:>18}{cells}")


def run_cpi_basis(args):
    """How well US CPI (XSTH's index) tracks Canadian CPI, by era and horizon.

    hedged share = 1 - Var(US - CA k-year cumulative log inflation) / Var(CA): the share of a
    Canadian spender's k-year inflation variance a 1:1 US-CPI claim removes. The CAD-hedged
    basis adds the hedge carry (Canadian minus US short rate), which offsets expected
    inflation gaps and leaves mostly the gap in inflation surprises."""
    import pandas as pd

    frame = J.load_jst_frame()

    def country(iso):
        rows = frame[frame.iso == iso].set_index("year").sort_index()
        return pd.DataFrame({"pi": rows.cpi.pct_change(fill_method=None), "i": rows.stir / 100})

    us, ca = country("USA"), country("CAN")
    data = pd.DataFrame({"pi_us": us.pi, "pi_ca": ca.pi, "i_us": us.i, "i_ca": ca.i}).dropna(
        subset=["pi_us", "pi_ca"])

    def cumulative(x, k):
        return np.log1p(x).rolling(k).sum().dropna()

    print("\n" + "=" * 100)
    print("US vs CANADIAN CPI  (overlapping k-year cumulative log inflation)")
    print("=" * 100)
    print(f"  {'era':<16} {'k':>3} {'corr':>6} {'sd CA':>7} {'sd gap':>7} {'hedged':>7}"
          f" {'hedged-basis sd':>16}")
    for label, lo, hi in (("full 1871-2020", 1871, 2020), ("post-1950", 1950, 2020),
                          ("1965-1985", 1965, 1985), ("1990-2020", 1990, 2020)):
        era = data.loc[lo:hi]
        carry = era.dropna(subset=["i_us", "i_ca"])
        hedged_basis = (carry.pi_us - carry.pi_ca) + (carry.i_ca - carry.i_us)
        for k in (1, 5, 10):
            ca_k, us_k = cumulative(era.pi_ca, k).align(cumulative(era.pi_us, k), join="inner")
            gap = us_k - ca_k
            basis_sd = hedged_basis.rolling(k).sum().dropna().std()
            print(f"  {label:<16} {k:>2}y {np.corrcoef(ca_k, us_k)[0, 1]:>6.2f} {ca_k.std() * 100:>6.1f}%"
                  f" {gap.std() * 100:>6.1f}% {1 - gap.var() / ca_k.var():>6.0%} {basis_sd * 100:>15.1f}%")
        print(f"  {'':<16} mean CAD-hedged basis {hedged_basis.mean() * 100:+.2f}%/yr")


def _ladder_panel():
    """Per-country rows with real equity, real long-bond and real 5-year ladder returns.

    The 5-year rung rate is approximated as the midpoint of JST's short and long rates; the
    ladder holds five rungs bought over the prior five years to maturity, so its nominal return
    is their average yield (no price risk) and its real return carries the inflation surprise."""
    import pandas as pd

    frame = J.load_jst_frame()
    parts = []
    for country in frame["country"].dropna().unique():
        sub = frame[frame["country"] == country].sort_values("year").copy()
        legs = J.real_stock_fixed_income_returns(sub)
        inflation = sub["cpi"].pct_change(fill_method=None)
        rung = (sub["stir"] + sub["ltrate"]) / 200.0
        sub["ladder"] = (1 + rung.shift(1).rolling(5).mean()) / (1 + inflation) - 1
        sub["before_inflation"] = sub["bond_tr"] / (1 + inflation)
        merged = legs.merge(sub[["year", "ladder", "before_inflation"]], on="year").dropna()
        merged["country"] = country
        parts.append(merged)
    return pd.concat(parts, ignore_index=True)


def run_gic_ladder(args):
    """Three-leg sleeve: synthetic short TIPS (XSTH), nominal bonds (ZGB), 5-year GIC ladder.

    Equity and bonds are rescaled to the forward anchors; the ladder keeps its own history,
    shifted to the given real mean with its volatility scaled by the same factor as bonds'.
    The XSTH leg is a short-TIPS leg (1.00% real, 3.0% vol, phi 0.30, equity corr 0.29, linked to
    the nominal bond's return before inflation). Mixes step by 25%; constant equity weights."""
    eq_m, eq_v, bd_m, bd_v = forward_anchors(CMA_CURVE, 2.1, True)
    panel = _ladder_panel()
    print("\n" + "=" * 100)
    print("XSTH / ZGB / 5y GIC LADDER  (sleeve mixes in 25% steps; CE at the best constant weight)")
    print("=" * 100)
    for regime, first_year in (("full 1871-2020", 0), ("1990-2020", 1990)):
        rows = panel[panel["year"] >= first_year].reset_index(drop=True)
        hist = J.rescale_to_targets(
            J.ReturnHistory(years=rows["year"].to_numpy(), equity=rows["equity"].to_numpy(float),
                            fixed_income=rows["fixed_income"].to_numpy(float), label=regime,
                            country_count=rows["country"].nunique(),
                            segment_ids=J._assign_segments(rows["country"].to_numpy(),
                                                           rows["year"].to_numpy())),
            equity_mean=eq_m, equity_vol=eq_v, fixed_income_mean=bd_m, fixed_income_vol=bd_v,
            label_suffix="forward-CMA rescaled")
        ladder_raw = rows["ladder"].to_numpy(float)
        ladder_vol = bd_v * ladder_raw.std() / rows["fixed_income"].to_numpy(float).std()
        # short-TIPS ETF: 3% vol, nominal-like equity corr
        tips = real_leg(hist, 0.010, 0.030, 0.30, 0.29, link=SHORT_TIPS_LINK,
                        nominal=rows["before_inflation"].to_numpy(float))
        for gic_mean in (0.0125, 0.02):
            gic = J._affine_to_target(ladder_raw, gic_mean, ladder_vol)
            print(f"\n  {regime}, GIC {gic_mean * 100:.2f}% real / {ladder_vol * 100:.2f}% vol, "
                  f"ladder VR(10y) {J.variance_ratio(gic, 10, hist.segment_ids):.2f} vs bonds "
                  f"{J.variance_ratio(hist.fixed_income, 10, hist.segment_ids):.2f}")
            print(f"  {'XSTH':>5} {'ZGB':>5} {'GIC':>5}   best        CE")
            results = []
            for xsth in (0.0, 0.25, 0.5, 0.75, 1.0):
                for zgb in np.arange(0.0, 1.0 - xsth + 1e-9, 0.25):
                    gic_share = 1.0 - xsth - zgb
                    mix = J.ReturnHistory(years=hist.years, equity=hist.equity,
                                          fixed_income=xsth * tips + zgb * hist.fixed_income
                                          + gic_share * gic, label="sleeve",
                                          country_count=hist.country_count,
                                          segment_ids=hist.segment_ids)
                    ce = _constant_ce(args, mix)
                    best = max(ce, key=ce.get)
                    results.append((ce[best], xsth, zgb, gic_share, best))
            for ce_best, xsth, zgb, gic_share, best in sorted(results, reverse=True):
                print(f"  {xsth:>5.2f} {zgb:>5.2f} {gic_share:>5.2f}   {best:>3}%  ${ce_best:,.0f}")


# Real-leg grid (methodology note §4c): arithmetic real means, net of costs (1.50% is the base),
# at the nominal CMA's volatility and equity correlation, each at two persistence levels.
REAL_GRID_MEANS = (0.010, 0.015, 0.020)
REAL_GRID_PHIS = (0.0, 0.30)
VR_MATCHED_PHI = 0.54  # realized leg VR(10) ~2.7, against the nominal historical bond's 2.66
REAL_RATES = (0.04, 0.03)  # the app's default withdrawal rate and its lowest


def _real_leg_args(args, rate):
    """Methodology-note setup: the retirement-only plan, constant dollars, 5-year steps."""
    return argparse.Namespace(
        accum=RETIREMENT_ONLY["accum_years"], retire=RETIREMENT_ONLY["retire_years"],
        withdrawal_rate=rate, floor=0.0, ceiling=0.0, savings=RETIREMENT_ONLY["current_savings"],
        contrib=RETIREMENT_ONLY["annual_contribution"],
        guaranteed_income=RETIREMENT_ONLY["guaranteed_income"], gamma=args.gamma, interval=5,
        block_years=args.block_years, paths=args.paths, passes=args.passes,
    )


def _solve_with_bond(args, hist, fixed_income):
    """Glide-path recommendation with ``fixed_income`` as the non-equity leg (historical-block)."""
    history = J.ReturnHistory(years=hist.years, equity=hist.equity, fixed_income=fixed_income,
                              label="real-leg", country_count=hist.country_count,
                              segment_ids=hist.segment_ids)
    return recommend_glide_path(**base_kwargs(
        args, return_mode="historical-block", dataset="pooled", block_years=args.block_years,
        history=history))


def _shape_mapped(series, target):
    """``series``'s ordering filled with ``target``'s values (same length), rank for rank.

    The result is a permutation of ``target``: the same mean, volatility, skew and tails, with
    the persistence and rank correlation of ``series``."""
    return np.sort(target)[np.argsort(np.argsort(series))]


def _timing_stats(equity, bond, segments):
    """How a bond's returns line up with equity's, in crises and over decades.

    Returns equity's mean z-score in the bond's worst 2% of years; the share of the bond's
    worst-decile years that are also equity's worst decile (0.10 if the two were independent);
    and the correlation of the two assets' overlapping 10-year sums."""
    ze = (equity - equity.mean()) / equity.std()
    zb = (bond - bond.mean()) / bond.std()
    worst2 = zb <= np.quantile(zb, 0.02)
    both = (zb <= np.quantile(zb, 0.10)) & (ze <= np.quantile(ze, 0.10))
    corr10 = np.corrcoef(_rolling_sums(equity, segments), _rolling_sums(bond, segments))[0, 1]
    return float(ze[worst2].mean()), float(both.mean() / 0.10), float(corr10)


def real_bond_proxy(**load_kwargs):
    """Historical real-bond proxy, row-aligned with the pooled history of the same cut.

    The JST nominal bond's real return without its inflation term: (carry + price) / (1 + CPI).
    It keeps the rate cycle, rate-driven rallies and sovereign-stress years, and drops the
    erosion of the nominal claim. It is an approximation: carry still includes expected
    inflation and price still reacts to changes in it, and deflation no longer helps it."""
    panel, _ = J.load_pooled_bond_components(**load_kwargs)
    if not np.allclose(panel["fixed_income"].to_numpy(),
                       J.load_pooled_country_returns(**load_kwargs).fixed_income):
        raise AssertionError("bond components diverge from the pooled history")
    return (panel["carry"] + panel["price"]).to_numpy()


def _leg_row(args, hist, series):
    """Best constant, glide and realized statistics for one non-equity leg."""
    rec = _solve_with_bond(args, hist, series)
    eq_tail, both10, corr10 = _timing_stats(hist.equity, series, hist.segment_ids)
    return {
        "best": rec["flat_equity_pct"], "flat_ce": rec["flat_ce_income"], "glide_ce": rec["ce_income"],
        "vr10": J.variance_ratio(series, 10, hist.segment_ids, basis="arithmetic"),
        "corr": float(np.corrcoef(hist.equity, series)[0, 1]), "corr10": corr10,
        "eq_tail": eq_tail, "both10": both10,
    }


HISTORICAL_BOND = "historical nominal bond (step 4)"
LABEL_WIDTH = 44


def _real_leg_task(task):
    """One job at one withdrawal rate: every synthetic leg on one path seed, or (seed None) the
    deterministic historical rows: the nominal bond and the real-bond proxy."""
    seed, args = task
    hist = _forward_rescaled()
    _, _, bd_m, bd_v = forward_anchors(CMA_CURVE, 2.1, True)
    proxy = real_bond_proxy()
    if seed is None:
        legs = {HISTORICAL_BOND: hist.fixed_income,
                "real-bond proxy, nominal mean": J._affine_to_target(proxy, bd_m, bd_v)}
        legs.update({f"real-bond proxy {m * 100:.2f}%": J._affine_to_target(proxy, m, REAL_VOL)
                     for m in REAL_GRID_MEANS})
    else:
        legs = {}
        # Labels follow the §4a steps; the phi 0 hist.-returns row is printed but not in the note.
        for phi, label, mapped in ((0.0, "simulated, phi 0 (step 1)", "simulated, phi 0, hist. returns"),
                                   (VR_MATCHED_PHI, "simulated, phi 0.54 (step 2)",
                                    "simulated, phi 0.54, hist. returns (step 3)")):
            normal = real_leg(hist, bd_m, bd_v, phi, REAL_CORR, seed=seed)
            legs[label] = normal
            legs[mapped] = _shape_mapped(normal, hist.fixed_income)
        legs.update({f"simulated real {m * 100:.2f}%, phi {phi:.2f}":
                     real_leg(hist, m, REAL_VOL, phi, REAL_CORR, seed=seed,
                              link=REAL_NOMINAL_LINK, nominal=proxy)
                     for m in REAL_GRID_MEANS for phi in REAL_GRID_PHIS})
    return {label: _leg_row(args, hist, series) for label, series in legs.items()}


def _print_leg(label, rows, base_ce):
    """Best constant (mean and range over rows), CE gain over the nominal historical bond's best
    constant, the glide's edge over its own best constant, then realized leg statistics."""
    best = [r["best"] for r in rows]

    def avg(key):
        return float(np.mean([r[key] for r in rows]))

    print(f"  {label:<{LABEL_WIDTH}} {np.mean(best):>6.1f}% ({min(best):.0f}-{max(best):.0f})"
          f" {avg('flat_ce') - base_ce:>+9,.0f} {avg('glide_ce') - avg('flat_ce'):>+7,.0f}"
          f" {avg('vr10'):>6.2f} {avg('corr'):>6.2f} {avg('corr10'):>6.2f} {avg('eq_tail'):>7.2f}"
          f" {avg('both10'):>7.2f}", flush=True)


def run_real_leg(args):
    """Real versus nominal bonds (methodology note §4a, §4c), at both withdrawal rates.

    Synthetic legs are an AR(1) at the given persistence, mixed with the rescaled equity to hit
    the target correlation and affine-mapped to the target arithmetic mean and volatility. The
    simulated real bonds are also linked to the nominal bond's return before inflation. The
    "hist. returns" variants refill them, rank for rank, with the historical bond's own yearly
    returns. They are averaged over LEG_SEEDS path seeds. The historical rows (nominal bond and
    real-bond proxy) need no seed. All legs are block-sampled jointly with equity."""
    print("\n" + "=" * 100)
    print("REAL VS NOMINAL BONDS  (equity keeps historical sequencing; constant dollar, 30y retirement, 5y steps)")
    print(f"  synthetic legs: equity corr {REAL_CORR:.2f}, averaged over {len(LEG_SEEDS)} path seeds; "
          f"real legs also {REAL_NOMINAL_LINK:.2f} with nominal bonds before inflation; "
          f"grid and proxy legs at {REAL_VOL * 100:.1f}% vol; means arithmetic, net of fees")
    print("  CE gain: best constant's CE minus the nominal historical bond's; glide: optimized glide's")
    print("  edge over its own best constant; corr10: correlation of 10-year sums with equity; eq|tail:")
    print("  equity's mean z in the leg's worst 2% of years; both10: share of the leg's worst-decile")
    print("  years that are also equity's worst decile (0.10 = independent)")
    print("=" * 100)
    for rate in REAL_RATES:
        rate_args = _real_leg_args(args, rate)
        tasks = [(None, rate_args)] + [(seed, rate_args) for seed in LEG_SEEDS]
        with ProcessPoolExecutor(max_workers=min(len(tasks), 10)) as pool:
            historical, *per_seed = pool.map(_real_leg_task, tasks)
        base_ce = historical[HISTORICAL_BOND]["flat_ce"]
        print(f"\n  {rate * 100:g}% withdrawal: historical nominal bond CE ${base_ce:,.0f}")
        print(f"  {'leg':<{LABEL_WIDTH}} {'best const (range)':>18} {'CE gain':>9} {'glide':>7} {'VR10':>6} "
              f"{'corr':>6} {'corr10':>6} {'eq|tail':>7} {'both10':>7}")
        for label, row in historical.items():
            _print_leg(label, [row], base_ce)
        for label in per_seed[0]:
            _print_leg(label, [rows[label] for rows in per_seed], base_ce)


SECTIONS = {
    "matrix": run_matrix,
    "blocks": run_block_sweep,
    "channels": run_channels,
    "bills-block": run_bills_block,
    "gamma": run_gamma_sweep,
    "vr": run_variance_ratios,
    "bond-decomp": run_bond_decomposition,
    "regret": run_regret,
    "withdrawal": run_withdrawal,
    "real-leg": run_real_leg,
    "sleeve-blend": run_sleeve_blend,
    "era-seq": run_era_sequencing,
    "regime-mix": run_regime_mix,
    "episodes": run_episodes,
    "cpi-basis": run_cpi_basis,
    "gic-ladder": run_gic_ladder,
}


def main(argv=None):
    ap = argparse.ArgumentParser(
        description="Historical-vs-iid glide-path research sweeps (reports the raw optimized glide).",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    ap.add_argument("--sections", nargs="*", choices=list(SECTIONS), default=list(SECTIONS),
                    help="which sections to run")
    ap.add_argument("--accum", type=int, default=RETIREMENT_ONLY["accum_years"])
    ap.add_argument("--retire", type=int, default=RETIREMENT_ONLY["retire_years"])
    ap.add_argument("--withdrawal-rate", type=float, default=0.04)
    ap.add_argument("--floor", type=float, default=0.0)
    ap.add_argument("--ceiling", type=float, default=0.0)
    ap.add_argument("--savings", type=float, default=RETIREMENT_ONLY["current_savings"])
    ap.add_argument("--contrib", type=float, default=RETIREMENT_ONLY["annual_contribution"])
    ap.add_argument("--guaranteed-income", type=float,
                    default=RETIREMENT_ONLY["guaranteed_income"])
    ap.add_argument("--gamma", type=float, default=4.0)
    ap.add_argument("--interval", type=int, default=5)
    ap.add_argument("--block-years", type=int, default=10)
    ap.add_argument("--bills-mean", type=float, default=0.75,
                    help="bills-block: real bill mean return %% (default 0.75)")
    ap.add_argument("--bills-vol", type=float, default=2.0,
                    help="bills-block: real bill vol %% (default 2.0)")
    ap.add_argument("--paths", type=int, default=20_000)
    ap.add_argument("--passes", type=int, default=10)
    ap.add_argument("--quick", action="store_true",
                    help="lower fidelity (fewer paths/passes, 10y steps) for a fast look")
    args = ap.parse_args(argv)

    if args.quick:
        args.paths = min(args.paths, 1_500)
        args.passes = min(args.passes, 4)
        args.interval = max(args.interval, 10)

    for name in args.sections:
        SECTIONS[name](args)
    print()


if __name__ == "__main__":
    main()
