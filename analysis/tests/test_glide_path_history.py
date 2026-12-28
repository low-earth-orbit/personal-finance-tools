from __future__ import annotations

from contextlib import redirect_stderr, redirect_stdout
import io
import os
import runpy
import shlex
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd

from analysis.glide_path.research_history import real_leg
from analysis.glide_path.interactive import _ask, _ask_choice, collect_argv, format_reproduction_command
from analysis.glide_path.markets import (
    CMA_CURVE,
    HistoricalMarket,
    IidMarket,
    build_alloc,
    build_market,
    forward_anchors,
)
from analysis.glide_path.recommender import (
    BlockLayout,
    describe_shape,
    evaluate_path,
    recommend_glide_path,
)
from analysis.glide_path.simulate import Lifecycle, crra, expected_utility, path_outcomes, tie_middle_argmax
from analysis.retirement.withdrawal_strategies import floor_ceiling_withdrawal
from analysis.shared.returns import arithmetic_to_geometric, geometric_to_arithmetic
from analysis.shared.jst_history import (
    ReturnHistory,
    load_world_returns,
    real_stock_fixed_income_returns,
    sample_indices,
    sample_return_paths,
)
from analysis.glide_path.cli import build_parser, main as cli_main, parse_year_windows


def synthetic_history() -> ReturnHistory:
    return ReturnHistory(
        years=np.arange(2000, 2005),
        equity=np.array([0.10, -0.20, 0.30, -0.40, 0.50]),
        fixed_income=np.array([0.01, 0.02, 0.03, 0.04, 0.05]),
        label="synthetic world",
        country_count=2,
    )


class JstHistoryTests(unittest.TestCase):
    def test_real_returns_and_world_aggregation(self):
        frame = pd.DataFrame(
            [
                ("A", 2000, None, None, 100.0),
                ("A", 2001, 0.20, 0.10, 110.0),
                ("B", 2000, None, None, 100.0),
                ("B", 2001, 0.10, 0.00, 100.0),
            ],
            columns=["country", "year", "eq_tr", "bond_tr", "cpi"],
        )
        country = real_stock_fixed_income_returns(frame[frame["country"] == "A"])
        self.assertAlmostEqual(country.iloc[0]["equity"], 1.2 / 1.1 - 1)
        self.assertAlmostEqual(country.iloc[0]["fixed_income"], 0.0)

        with patch("analysis.shared.jst_history.load_jst_frame", return_value=frame):
            world = load_world_returns()
        self.assertEqual(world.country_count, 2)
        self.assertEqual(world.observations, 1)
        self.assertAlmostEqual(world.equity[0], ((1.2 / 1.1 - 1) + 0.10) / 2)
        self.assertAlmostEqual(world.fixed_income[0], 0.0)

    def test_historical_iid_preserves_pairs(self):
        history = synthetic_history()
        seed = 42
        expected = np.random.default_rng(seed).integers(
            0, history.observations, size=(6, 4)
        )
        indices = sample_indices(
            history.observations,
            6,
            4,
            mode="historical-iid",
            block_years=8,
            seed=seed,
        )
        np.testing.assert_array_equal(indices, expected)

        equity, bonds = sample_return_paths(
            history, 6, 4, mode="historical-iid", block_years=8, seed=seed
        )
        np.testing.assert_array_equal(equity, history.equity[expected])
        np.testing.assert_array_equal(bonds, history.fixed_income[expected])

    def test_historical_block_is_stationary_preserves_pairs_and_wrap(self):
        history = synthetic_history()
        seed = 7
        block_years = 3
        indices = sample_indices(
            history.observations,
            8,
            5,
            mode="historical-block",
            block_years=block_years,
            seed=seed,
        )

        rng = np.random.default_rng(seed)
        expected = np.empty_like(indices)
        expected[0] = rng.integers(0, history.observations, size=indices.shape[1])
        restarts_by_year = []
        for year in range(1, len(expected)):
            starts = rng.integers(0, history.observations, size=indices.shape[1])
            restarts = rng.random(indices.shape[1]) < 1 / block_years
            restarts_by_year.append(restarts)
            expected[year] = np.where(
                restarts,
                starts,
                (expected[year - 1] + 1) % history.observations,
            )
        np.testing.assert_array_equal(indices, expected)

        restarts = np.stack(restarts_by_year)
        continuations = ~restarts
        diffs = np.diff(indices, axis=0) % history.observations
        np.testing.assert_array_equal(
            diffs[continuations], np.ones(continuations.sum(), dtype=int)
        )

        equity, bonds = sample_return_paths(
            history, 8, 5, mode="historical-block", block_years=block_years, seed=seed
        )
        np.testing.assert_array_equal(equity, history.equity[indices])
        np.testing.assert_array_equal(bonds, history.fixed_income[indices])
        self.assertTrue(np.any((indices[:-1] == history.observations - 1) & (indices[1:] == 0)))

    def test_historical_block_uses_configured_average_length(self):
        indices = sample_indices(
            10_000,
            500,
            1_000,
            mode="historical-block",
            block_years=10,
            seed=19,
        )
        restart_rate = np.mean(indices[1:] != (indices[:-1] + 1) % 10_000)
        self.assertAlmostEqual(restart_rate, 0.1, delta=0.002)

    def test_invalid_historical_sampling_inputs(self):
        with self.assertRaisesRegex(ValueError, "block_years"):
            sample_indices(5, 4, 2, mode="historical-block", block_years=0, seed=1)
        with self.assertRaisesRegex(ValueError, "unsupported historical mode"):
            sample_indices(5, 4, 2, mode="other", block_years=2, seed=1)


class SimulatedRealBondTests(unittest.TestCase):
    def setUp(self):
        rng = np.random.default_rng(0)
        n = 40_000
        equity = 0.05 + 0.12 * rng.standard_normal(n)
        self.before_inflation = 0.04 + 0.05 * rng.standard_normal(n) + 0.1 * equity
        self.inflation_loss = 0.05 * rng.standard_normal(n)
        self.history = ReturnHistory(
            years=np.arange(n), equity=equity,
            fixed_income=self.before_inflation - self.inflation_loss, label="toy", country_count=1,
        )

    def test_real_leg_hits_stock_and_nominal_bond_correlations(self):
        leg = real_leg(self.history, 0.015, 0.055, 0.30, 0.30, seed=1, link=0.65,
                       nominal=self.before_inflation)
        self.assertAlmostEqual(leg.mean(), 0.015)
        self.assertAlmostEqual(leg.std(), 0.055)
        self.assertAlmostEqual(np.corrcoef(leg, self.history.equity)[0, 1], 0.30, delta=0.02)
        self.assertAlmostEqual(np.corrcoef(leg, self.before_inflation)[0, 1], 0.65, delta=0.02)
        # The nominal bond's inflation losses are not shared.
        self.assertAlmostEqual(np.corrcoef(leg, self.inflation_loss)[0, 1], 0.0, delta=0.02)

    def test_real_leg_without_a_nominal_bond_is_linked_to_stocks_only(self):
        leg = real_leg(self.history, 0.015, 0.055, 0.30, 0.30, seed=1)
        self.assertAlmostEqual(np.corrcoef(leg, self.history.equity)[0, 1], 0.30, delta=0.02)
        self.assertLess(abs(np.corrcoef(leg, self.before_inflation)[0, 1]), 0.10)


class GlidePathMarketTests(unittest.TestCase):
    def test_geometric_arithmetic_curve_conversion_round_trips(self):
        geometric = np.array([0.0142, 0.0467, 0.0687])
        volatility = np.array([0.0538, 0.1231, 0.1257])
        arithmetic = geometric_to_arithmetic(geometric, volatility)
        np.testing.assert_allclose(
            arithmetic_to_geometric(arithmetic, volatility), geometric, rtol=0, atol=1e-14
        )

    def test_iid_compound_growth_matches_geometric_curve_means(self):
        market = IidMarket(build_alloc(CMA_CURVE, 2.1, True))
        sample = market.sample(500, 5_000, seed=17)
        for weight, expected in ((1.0, 1.064 / 1.021 - 1), (0.0, 1.038 / 1.021 - 1)):
            growth = np.expm1(
                np.mean(
                    np.log1p(
                        np.clip(
                            market.annual_returns(weight, sample, np.arange(500)),
                            -0.999999,
                            np.inf,
                        )
                    ),
                    axis=0,
                )
            )
            self.assertAlmostEqual(float(np.mean(growth)), expected, delta=0.0005)

    def test_arithmetic_curve_basis_preserves_old_deflation(self):
        curve = [(1.0, 8.0, 12.0), (0.0, 3.0, 5.0)]
        alloc = build_alloc(curve, 2.0, True, curve_mean_basis="arithmetic")
        means, vols = alloc(np.array([0.0, 1.0]))
        np.testing.assert_allclose(means, [(1.03 / 1.02) - 1, (1.08 / 1.02) - 1])
        np.testing.assert_allclose(vols, [0.05 / 1.02, 0.12 / 1.02])

    def test_interactive_prompts_build_cli_argv(self):
        answers = [
            "40", "60", "95", "500000", "30000",      # about you
            "0.035", "30000", "65",                     # withdrawal rate, guaranteed, start age
            "0.15", "0.2",                              # maximum cut, maximum raise
            "6", "0.97", "b",                           # gamma, beta, bequest "some"
            "150", "100", "1.5",                        # max equity, retirement max, borrow
            "c", "",                                    # historical-block, pooled
            "8", "5", "30000", "out",                   # block years, interval, paths, plot
        ]
        with patch("builtins.input", side_effect=answers), redirect_stdout(io.StringIO()):
            argv = collect_argv()
        self.assertEqual(argv, [
            "--start-age", "40", "--accum", "20", "--retire", "35", "--savings", "500000",
            "--contrib", "30000", "--withdrawal-rate", "0.035", "--guaranteed-income", "30000",
            "--floor", "0.15", "--ceiling", "0.2", "--gamma", "6", "--beta", "0.97", "--max-leverage", "1.5",
            "--interval", "5", "--paths", "30000", "--guaranteed-start-age", "65",
            "--bequest-weight", "0.25",
            "--retirement-max-equity", "1", "--borrow-cost", "1.5",
            "--mode", "historical-block", "--block-years", "8", "--plot", "out.png",
        ])
        self.assertEqual(
            shlex.split(format_reproduction_command(argv)),
            ["python3", "analysis/recommend_glide.py", *argv],
        )
        # Every emitted flag parses in the CLI.
        args = build_parser().parse_args(argv)
        self.assertEqual(args.guaranteed_start_age, 65)
        self.assertEqual(args.bequest_weight, 0.25)

    def test_interactive_defaults_emit_compare_and_skip_optional_flags(self):
        answers = [""] * 10 + ["", "", ""] + ["", "", "e", "", "", "", ""]
        # defaults: no borrow prompt; "e" picks compare (block years asked)
        with patch("builtins.input", side_effect=answers), redirect_stdout(io.StringIO()):
            argv = collect_argv()
        self.assertIn("--compare-modes", argv)
        for flag in ("--mode", "--guaranteed-start-age", "--bequest-weight",
                     "--retirement-max-equity", "--borrow-cost", "--dataset", "--plot"):
            self.assertNotIn(flag, argv)
        # Pressing Enter throughout gives the flag CLI's own defaults.
        args, defaults = build_parser().parse_args(argv), build_parser().parse_args([])
        for name in ("accum", "retire", "savings", "contrib", "withdrawal_rate", "floor",
                     "ceiling", "guaranteed_income", "gamma", "beta", "interval", "n_paths"):
            self.assertEqual(getattr(args, name), getattr(defaults, name), name)

    def test_cli_interactive_flag_runs_prompt_flow(self):
        with patch("analysis.glide_path.interactive.run_interactive") as run:
            cli_main(["-i"])
        run.assert_called_once_with()

    def test_cli_guaranteed_start_age_becomes_delay(self):
        with patch(
            "analysis.glide_path.cli.recommend_glide_path", return_value={}
        ) as recommend, patch("analysis.glide_path.cli.print_rec"):
            cli_main(["--start-age", "40", "--accum", "20", "--guaranteed-start-age", "65",
                      "--bequest-weight", "0.5"])
        kwargs = recommend.call_args.kwargs
        self.assertEqual(kwargs["guaranteed_delay"], 5)
        self.assertEqual(kwargs["bequest_weight"], 0.5)
        stderr = io.StringIO()
        with redirect_stderr(stderr), self.assertRaises(SystemExit):
            cli_main(["--guaranteed-start-age", "65"])
        self.assertIn("requires --start-age", stderr.getvalue())

    def test_cli_compare_modes_runs_four_models(self):
        rec = {"schedule": [{"year_start": 0, "phase": "accum", "equity_pct": 50.0}],
               "ce_income": 1.0, "depletion": 0.0, "flat_equity_pct": 50.0,
               "flat_ce_income": 1.0, "median_income": 1.0, "bad_case_income": 1.0,
               "params": {"guaranteed_income": 5_000.0}}
        with patch(
            "analysis.glide_path.cli.recommend_glide_path", return_value=rec
        ) as recommend, redirect_stdout(io.StringIO()) as out:
            cli_main(["--compare-modes"])
        modes = [c.kwargs["return_mode"] for c in recommend.call_args_list]
        self.assertEqual(modes, ["iid-mc", "forward-block", "historical-block", "historical-block"])
        self.assertEqual(recommend.call_args_list[-1].kwargs["exclude_years"], [(1871, 1989)])
        self.assertIn("hist-block 1990-2020", out.getvalue())
        self.assertIn("WARNING: guaranteed income is below $10,000", out.getvalue())
        stderr = io.StringIO()
        with redirect_stderr(stderr), self.assertRaises(SystemExit):
            cli_main(["--compare-modes", "--mode", "iid-mc"])

    def test_cli_forwards_beta_and_path_count(self):
        with patch(
            "analysis.glide_path.cli.recommend_glide_path", return_value={}
        ) as recommend, patch("analysis.glide_path.cli.print_rec"):
            cli_main(["--beta", "0.97", "--paths", "1234"])

        self.assertEqual(recommend.call_args.kwargs["beta"], 0.97)
        self.assertEqual(recommend.call_args.kwargs["n_paths"], 1234)

    def test_cli_forwards_retirement_equity_ceiling(self):
        with patch(
            "analysis.glide_path.cli.recommend_glide_path", return_value={}
        ) as recommend, patch("analysis.glide_path.cli.print_rec"):
            cli_main(["--max-leverage", "1.5", "--retirement-max-equity", "0.6"])

        self.assertEqual(recommend.call_args.kwargs["retirement_max_equity"], 0.6)

    def test_cli_uses_shared_baseline_model_defaults(self):
        with patch(
            "analysis.glide_path.cli.recommend_glide_path", return_value={}
        ) as recommend, patch("analysis.glide_path.cli.print_rec"):
            cli_main([])

        defaults = recommend.call_args.kwargs
        self.assertEqual(defaults["withdrawal_rate"], 0.04)
        self.assertEqual((defaults["floor"], defaults["ceiling"]), (0.0, 0.0))
        self.assertEqual((defaults["current_savings"], defaults["annual_contribution"]),
                         (0.0, 10_000.0))
        self.assertEqual(defaults["interval"], 5)
        self.assertEqual(defaults["gamma"], 4.0)
        self.assertEqual(defaults["beta"], 0.98)
        self.assertEqual(defaults["borrow_cost"], 2.0)

    def test_direct_script_historical_imports_resolve(self):
        script = os.path.join(
            os.path.dirname(os.path.dirname(__file__)),
            "glide_path",
            "recommender.py",
        )
        original_path = sys.path.copy()
        try:
            namespace = runpy.run_path(script)
            history = synthetic_history()
            with patch(
                "analysis.shared.jst_history.load_world_returns", return_value=history
            ) as loader:
                market = namespace["build_market"]("historical-iid", dataset="world")
            loader.assert_called_once_with()
            self.assertIs(market.history, history)

            sample = market.sample(2, 3, seed=7)
            self.assertEqual(sample[0].shape, (2, 3))
            self.assertEqual(sample[1].shape, (2, 3))
        finally:
            sys.path[:] = original_path

    def test_historical_mix_and_leverage(self):
        history = synthetic_history()
        market = HistoricalMarket(
            history, mode="historical-iid", block_years=8, borrow_real=0.02
        )
        sample = (
            np.array([[0.10, -0.20]]),
            np.array([[0.04, 0.06]]),
        )
        weights = np.array([0.0, 0.5, 1.0, 1.5])
        actual = market.annual_returns(weights, sample, 0)
        expected = np.array(
            [
                [0.04, 0.06],
                [0.07, -0.07],
                [0.10, -0.20],
                [0.14, -0.31],
            ]
        )
        np.testing.assert_allclose(actual, expected)

        mean = market.mean_returns(weights)
        eq_mean = history.equity.mean()
        bond_mean = history.fixed_income.mean()
        np.testing.assert_allclose(
            mean,
            [
                bond_mean,
                0.5 * eq_mean + 0.5 * bond_mean,
                eq_mean,
                1.5 * eq_mean - 0.5 * 0.02,
            ],
        )

    def test_market_validation_and_metadata(self):
        history = synthetic_history()
        with self.assertRaisesRegex(ValueError, "return_mode"):
            build_market("other", CMA_CURVE, 2.1, True, 2.0, 8, history)
        with self.assertRaisesRegex(ValueError, "block_years"):
            build_market("historical-block", CMA_CURVE, 2.1, True, 2.0, 0, history)

        market = build_market(
            "historical-block", CMA_CURVE, 2.1, True, 2.0, 3, history
        )
        self.assertEqual(market.metadata["return_mode"], "historical-block")
        self.assertEqual(market.metadata["history_start_year"], 2000)
        self.assertEqual(market.metadata["history_end_year"], 2004)
        self.assertEqual(market.metadata["history_observations"], 5)
        self.assertEqual(market.metadata["block_method"], "stationary-circular")
        self.assertEqual(market.metadata["block_years"], 3)

    def test_forward_block_rescales_marginals_and_samples_as_block(self):
        history = synthetic_history()
        market = build_market("forward-block", CMA_CURVE, 2.1, True, 2.0, 5, history)
        # Reports forward-block but samples with stationary-circular blocks.
        self.assertEqual(market.mode, "historical-block")
        self.assertEqual(market.metadata["return_mode"], "forward-block")
        self.assertEqual(market.metadata["block_method"], "stationary-circular")
        self.assertEqual(market.metadata["block_years"], 5)
        # Marginals are rescaled to exactly the iid-mc curve anchors.
        eq_mean, eq_vol, bond_mean, bond_vol = forward_anchors(CMA_CURVE, 2.1, True)
        self.assertAlmostEqual(market.history.equity.mean(), eq_mean)
        self.assertAlmostEqual(market.history.equity.std(), eq_vol)
        self.assertAlmostEqual(market.history.fixed_income.mean(), bond_mean)
        self.assertAlmostEqual(market.history.fixed_income.std(), bond_vol)

    def test_pooled_dataset_routes_to_pooled_loader(self):
        history = synthetic_history()
        with patch(
            "analysis.shared.jst_history.load_pooled_country_returns",
            return_value=history,
        ) as loader:
            market = build_market(
                "historical-block", CMA_CURVE, 2.1, True, 2.0, 5,
                dataset="pooled",
                exclude_countries=["Germany"],
                exclude_years=[(1914, 1923)],
            )
        loader.assert_called_once_with(
            exclude_countries=["Germany"],
            exclude_years=[(1914, 1923)],
        )
        self.assertEqual(market.metadata["dataset"], "pooled")

    def test_iid_rejects_exclusions(self):
        with self.assertRaisesRegex(ValueError, "dataset/exclusions apply only"):
            build_market("iid-mc", CMA_CURVE, 2.1, True, 2.0, 5,
                          exclude_countries=["Germany"])

    def test_world_dataset_rejects_exclusions(self):
        with self.assertRaisesRegex(ValueError, "exclusions require dataset='pooled'"):
            build_market(
                "historical-block", CMA_CURVE, 2.1, True, 2.0, 5,
                dataset="world", exclude_countries=["Germany"],
            )

    def test_ask_choice_accepts_letter_name_and_default(self):
        choices = ["iid-mc", "historical-iid", "historical-block"]
        with patch("builtins.input", return_value="c"):
            self.assertEqual(_ask_choice("Mode", "iid-mc", choices), "historical-block")
        with patch("builtins.input", return_value=""):
            self.assertEqual(_ask_choice("Mode", "iid-mc", choices), "iid-mc")
        with patch("builtins.input", return_value="historical-iid"):
            self.assertEqual(_ask_choice("Mode", "iid-mc", choices), "historical-iid")
        # An invalid token re-prompts, then a valid letter resolves.
        with patch("builtins.input", side_effect=["z", "b"]):
            self.assertEqual(_ask_choice("Mode", "iid-mc", choices), "historical-iid")

    def test_cli_rejects_exclusions_with_world_dataset(self):
        stderr = io.StringIO()
        with redirect_stderr(stderr), self.assertRaises(SystemExit):
            cli_main(["--mode", "historical-block", "--dataset", "world",
                      "--exclude-countries", "Germany"])
        self.assertIn("require --dataset pooled", stderr.getvalue())

    def test_cli_forwards_dataset_and_exclusions(self):
        with patch(
            "analysis.glide_path.cli.recommend_glide_path", return_value={}
        ) as recommend, patch("analysis.glide_path.cli.print_rec"):
            cli_main([
                "--mode", "forward-block", "--dataset", "pooled",
                "--exclude-countries", "Germany", "Japan",
                "--exclude-years", "1923", "1914-1923",
            ])
        kwargs = recommend.call_args.kwargs
        self.assertEqual(kwargs["dataset"], "pooled")
        self.assertEqual(kwargs["exclude_countries"], ["Germany", "Japan"])
        self.assertEqual(kwargs["exclude_years"], [1923, (1914, 1923)])

    def test_default_mode_is_iid_mc(self):
        # Default recommend_glide_path call uses iid-mc (the no-recovery baseline;
        # forward-block is the historical-sequencing scenario mode).
        result = self._recommend()
        self.assertEqual(result["params"]["return_mode"], "iid-mc")

    def test_all_modes_are_deterministic_end_to_end(self):
        history = synthetic_history()
        for mode in ("iid-mc", "historical-iid", "historical-block"):
            with self.subTest(mode=mode), patch(
                "analysis.glide_path.markets.load_history", return_value=history
            ):
                first = self._recommend(return_mode=mode, block_years=2)
                second = self._recommend(return_mode=mode, block_years=2)
            self.assertEqual(first, second)
            self.assertEqual(first["params"]["return_mode"], mode)
            if mode != "iid-mc":
                self.assertEqual(first["params"]["history_source"], "synthetic world")

    def test_parse_year_windows_handles_scalars_and_ranges(self):
        self.assertEqual(
            parse_year_windows(["1923", "1914-1923"]), [1923, (1914, 1923)]
        )

    def test_cli_rejects_custom_curve_for_historical_mode(self):
        stderr = io.StringIO()
        with redirect_stderr(stderr), self.assertRaises(SystemExit):
            cli_main(["--mode", "historical-iid", "--curve", "curve.csv"])
        self.assertIn("--curve is only supported", stderr.getvalue())

    def test_cli_forwards_custom_curve_to_forward_block(self):
        # forward-block rescales history to the curve's endpoints, so a custom curve applies.
        with tempfile.NamedTemporaryFile("w", suffix=".csv") as curve:
            curve.write("equity_weight,mean,vol\n0,3.0,5.0\n1,7.0,13.0\n")
            curve.flush()
            with patch(
                "analysis.glide_path.cli.recommend_glide_path", return_value={}
            ) as recommend, patch("analysis.glide_path.cli.print_rec"):
                cli_main(["--mode", "forward-block", "--curve", curve.name])
        kwargs = recommend.call_args.kwargs
        self.assertEqual(kwargs["return_mode"], "forward-block")
        self.assertEqual(kwargs["alloc_curve"], [(0.0, 3.0, 5.0), (1.0, 7.0, 13.0)])

    def test_cli_and_engine_reject_empty_or_negative_phases(self):
        for argv, message in ((["--retire", "0"], "--retire must be >= 1"),
                              (["--accum", "-5"], "--accum must be >= 0")):
            stderr = io.StringIO()
            with self.subTest(argv=argv), redirect_stderr(stderr), self.assertRaises(SystemExit):
                cli_main(argv)
            self.assertIn(message, stderr.getvalue())
        for overrides in ({"retire_years": 0}, {"accum_years": -1}):
            with self.subTest(overrides=overrides), self.assertRaisesRegex(
                    ValueError, "retire_years must be >= 1"):
                self._recommend(**overrides)
        self._recommend(accum_years=0)  # retirement-only plans stay valid

    def test_shape_leaves_out_the_final_retirement_step(self):
        # 10 working years then 20 retirement years in 5-year steps.
        layout = BlockLayout.build(10, 20, 5)
        path = lambda steps: np.repeat(np.asarray(steps, dtype=float), 5)  # noqa: E731
        shape = describe_shape(path([1, 1, 1, 1, 1, 0.2]), 10, layout, 0.10)
        self.assertEqual(shape["retire_dir"], "Flat")
        self.assertEqual(shape["tent_i"], 10)  # the 20% final step is not the tent
        rising = describe_shape(path([1, 1, 0.5, 0.8, 1, 0.2]), 10, layout, 0.10)
        self.assertEqual(rising["retire_dir"], "Rising")
        # Two retirement steps: nothing to leave out.
        short = describe_shape(path([1, 1, 1, 0.5]), 10, BlockLayout.build(10, 10, 5), 0.10)
        self.assertEqual(short["retire_dir"], "Falling")

    def test_tent_looks_both_sides_of_retirement(self):
        layout = BlockLayout.build(10, 20, 5)
        path = lambda steps: np.repeat(np.asarray(steps, dtype=float), 5)  # noqa: E731
        # A dip before retirement is the tent; among tied years, the one nearest retirement.
        self.assertEqual(describe_shape(path([1, 0.6, 0.9, 1, 1, 1]), 10, layout, 0.10)["tent_i"], 9)
        # Ties across retirement go to the retirement side.
        self.assertEqual(describe_shape(path([0.7, 0.7, 0.7, 1, 1, 0]), 10, layout, 0.10)["tent_i"], 10)
        # Years more than 15 before retirement are outside the window.
        weights = np.concatenate([np.full(5, 0.3), np.full(35, 0.8), np.full(2, 0.9)])
        far = describe_shape(weights, 22, BlockLayout.build(22, 20, 8), 0.10)
        self.assertEqual(far["tent_i"], 22)
        rec = self._recommend(start_age=40)
        # The reported tent is a year of the path, labelled by age.
        self.assertEqual(rec["tent_pct"], rec["equity_by_year"][rec["tent_age"] - 40] * 100)

    def test_retirement_equity_ceiling_does_not_limit_accumulation(self):
        rec = self._recommend(
            accum_years=3,
            retire_years=3,
            interval=2,
            gamma=1.0,
            max_leverage=1.5,
            retirement_max_equity=0.5,
            borrow_cost=0.0,
        )
        self.assertLessEqual(max(rec["equity_by_year"][3:]), 0.5)
        self.assertEqual(rec["schedule"][1]["year_end"], 2)
        self.assertEqual(rec["schedule"][2]["year_start"], 3)

    def test_coordinate_ascent_moves_off_the_flat_start(self):
        # Regression: an absolute tie tolerance (1e-12) exceeded CRRA utility differences
        # (~1e-14 at gamma=4) and froze the ascent at the flat initialisation.
        rec = recommend_glide_path(n_paths=2_000, passes=3)
        self.assertGreater(len(set(rec["equity_by_year"])), 1)

    def test_withdrawals_follow_the_floor_and_ceiling_rule(self):
        # Known returns, paid mid-year: the engine's income must be the shared rule's schedule.
        returns = np.array([[-0.30], [0.10], [0.60], [0.40], [-0.10]])
        market = SimpleNamespace(annual_returns=lambda w, sample, t: sample[t],
                                 path_count=lambda sample: sample.shape[1])
        life = Lifecycle.build(accum_years=0, retire_years=5, current_savings=1e6,
                               annual_contribution=0, guaranteed_income=20_000,
                               withdrawal_rate=0.05, floor=0.15, ceiling=0.20, gamma=4.0, beta=1.0)
        bal, first, expected = 1e6, 50_000.0, []
        for r in returns[:, 0]:
            draw = float(floor_ceiling_withdrawal(bal, first, 0.05, 0.15, 0.20))
            expected.append(draw)
            bal = bal * (1 + r) - draw * (1 + r / 2)
        self.assertEqual(expected[1], 42_500.0)  # cut, stopped at the floor
        self.assertEqual(expected[-1], 60_000.0)  # raise, stopped at the ceiling
        out = path_outcomes(np.ones(5), returns, market, life)
        self.assertAlmostEqual(out["median_income"], 20_000 + np.mean(expected), places=6)
        self.assertAlmostEqual(out["median_bequest"], bal, places=4)
        self.assertEqual(out["depletion"], 0.0)

    @staticmethod
    def _fixed_market(returns):
        """Every weight earns ``returns`` (years × paths)."""
        returns = np.asarray(returns, dtype=float)
        return returns, SimpleNamespace(annual_returns=lambda w, sample, t: sample[t],
                                        path_count=lambda sample: sample.shape[1])

    def test_a_portfolio_that_runs_out_pays_what_is_left_and_counts_as_a_shortfall(self):
        sample, market = self._fixed_market([[0.0], [0.0], [0.10], [0.0]])
        life = Lifecycle.build(accum_years=0, retire_years=4, current_savings=100_000,
                               annual_contribution=0, guaranteed_income=20_000,
                               withdrawal_rate=0.4, gamma=2.0, beta=0.9)
        # $40k, $40k, then the last $20k grows 10% but is paid mid-year: 22,000 / 1.05.
        draws = np.array([40_000, 40_000, 22_000 / 1.05, 0.0])
        out = path_outcomes(np.ones(4), sample, market, life)
        self.assertEqual(out["depletion"], 1.0)
        self.assertEqual(out["median_bequest"], 0.0)
        self.assertAlmostEqual(out["median_income"], 20_000 + draws.mean(), places=6)
        self.assertAlmostEqual(out["total_utility"],
                               float((0.9 ** np.arange(4) * crra(20_000 + draws, 2.0)).sum()), places=12)

    def test_a_portfolio_wiped_out_before_retirement_is_a_shortfall(self):
        sample, market = self._fixed_market([[-1.2, 0.0], [0.0, 0.0]])
        life = Lifecycle.build(accum_years=1, retire_years=1, current_savings=1_000_000,
                               annual_contribution=0, guaranteed_income=20_000,
                               withdrawal_rate=0.04, gamma=4.0, beta=1.0)
        self.assertEqual(path_outcomes(np.ones(2), sample, market, life)["depletion"], 0.5)

    def test_the_optimizer_scores_the_same_cash_flows_as_the_report(self):
        rng = np.random.default_rng(4)
        sample, market = self._fixed_market(rng.normal(0.03, 0.2, (12, 300)))
        common = dict(accum_years=4, retire_years=8, current_savings=50_000,
                      annual_contribution=10_000, guaranteed_income=20_000, withdrawal_rate=0.12,
                      gamma=3.0, beta=0.95, guaranteed_delay=2, bequest_weight=0.5)
        utilities = []
        for floor, ceiling in ((0.0, 0.0), (0.15, 0.20), (0.90, 2.0)):
            with self.subTest(floor=floor, ceiling=ceiling):
                life = Lifecycle.build(floor=floor, ceiling=ceiling, **common)
                utility = expected_utility(np.ones((12, 1)), sample, market, life)[0]
                report = path_outcomes(np.ones(12), sample, market, life)
                self.assertAlmostEqual(utility / report["total_utility"], 1.0, places=12)
                utilities.append(utility)
        self.assertEqual(len(set(utilities)), 3)  # the limits change the objective

    def test_median_and_bad_case_income_are_percentiles_across_paths(self):
        # One retirement year at 0% after one working year: income is 20,000 + 4% of the balance.
        growth = np.linspace(-0.5, 0.5, 101)
        sample, market = self._fixed_market([growth, np.zeros(101)])
        life = Lifecycle.build(accum_years=1, retire_years=1, current_savings=1_000_000,
                               annual_contribution=0, guaranteed_income=20_000,
                               withdrawal_rate=0.04, gamma=4.0, beta=1.0)
        out = path_outcomes(np.ones(2), sample, market, life)
        self.assertAlmostEqual(out["median_income"], 60_000, places=6)
        self.assertAlmostEqual(out["bad_case_income"], 20_000 + 0.04 * 1_000_000 * 0.55, places=6)

    def test_spending_limits_reach_the_simulation(self):
        plan = dict(retire_years=30, withdrawal_rate=0.06, n_paths=400)
        fixed = self._recommend(**plan)
        cut = self._recommend(floor=0.3, **plan)
        raised = self._recommend(ceiling=0.3, **plan)
        self.assertLess(cut["depletion"], fixed["depletion"])
        self.assertGreater(raised["median_income"], fixed["median_income"])

    def test_cli_forwards_spending_inputs_and_reports_bad_ones(self):
        with patch("analysis.glide_path.cli.recommend_glide_path", return_value={}) as recommend, \
                patch("analysis.glide_path.cli.print_rec"):
            cli_main(["--withdrawal-rate", "0.05", "--floor", "0.15", "--ceiling", "0.2"])
        kwargs = recommend.call_args.kwargs
        self.assertEqual((kwargs["withdrawal_rate"], kwargs["floor"], kwargs["ceiling"]), (0.05, 0.15, 0.2))
        for argv, message in ((["--withdrawal-rate", "4"], "withdrawal_rate must be a fraction"),
                              (["--floor", "15"], "floor must be a fraction"),
                              (["--accum", "0"], "no savings to withdraw from")):
            stderr = io.StringIO()
            with self.subTest(argv=argv), redirect_stderr(stderr), self.assertRaises(SystemExit):
                cli_main(argv)
            self.assertIn(message, stderr.getvalue())

    def test_interactive_prompt_repeats_until_in_range(self):
        with patch("builtins.input", side_effect=["4", "x", "0.04"]), \
                redirect_stdout(io.StringIO()) as out:
            self.assertEqual(_ask("Rate", 0.05, float, low=0.001, high=1), 0.04)
        self.assertIn("Must be between 0.001 and 1", out.getvalue())

    def test_no_savings_is_undetermined(self):
        for overrides in ({"current_savings": 0, "annual_contribution": 0},
                          {"current_savings": 0, "accum_years": 0}):
            with self.subTest(overrides=overrides), self.assertRaisesRegex(
                    ValueError, "allocation undetermined"):
                self._recommend(**overrides)

    def test_spending_inputs_are_validated(self):
        for overrides, message in (({"withdrawal_rate": 0}, "withdrawal_rate"),
                                   ({"withdrawal_rate": 4}, "withdrawal_rate"),
                                   ({"floor": 1.5}, "floor"), ({"ceiling": -0.1}, "ceiling"),
                                   ({"ceiling": 20}, "ceiling"), ({"beta": 98}, "beta"),
                                   ({"annual_contribution": -1}, "annual_contribution"),
                                   ({"current_savings": -1}, "current_savings")):
            with self.subTest(overrides=overrides), self.assertRaisesRegex(ValueError, message):
                self._recommend(**overrides)

    def test_shortfall_does_not_depend_on_how_much_is_saved(self):
        # Withdrawals scale with the balance, so no plan is over- or under-funded.
        small = self._recommend(retire_years=30, withdrawal_rate=0.06, n_paths=400)
        weights = small["equity_by_year"]
        common = dict(accum_years=2, retire_years=30, withdrawal_rate=0.06, n_paths=400)
        a = evaluate_path(weights, current_savings=1e5, annual_contribution=1e4, **common)
        b = evaluate_path(weights, current_savings=1e7, annual_contribution=1e6, **common)
        self.assertGreater(a["depletion"], 0)
        self.assertEqual(a["depletion"], b["depletion"])

    def test_defaults_reproduce_no_bequest_no_bridge(self):
        base = self._recommend()
        explicit = self._recommend(bequest_weight=0.0, guaranteed_delay=0)
        self.assertEqual(base, explicit)
        self.assertEqual(base["welfare_ce"], base["ce_income"])
        self.assertGreater(base["median_bequest"], 0)
        self.assertEqual(base["first_year_withdrawal"],
                         round(0.04 * base["median_retirement_balance"]))

    def test_bridge_years_are_scored_on_the_withdrawal_with_a_minimum(self):
        sample, market = self._fixed_market(np.zeros((4, 1)))
        for savings, income, scored in ((1_000_000, 20_000, [40_000, 40_000, 60_000, 60_000]),
                                        (100_000, 20_000, [10_000, 10_000, 24_000, 24_000]),
                                        (100_000, 5_000, [5_000, 5_000, 9_000, 9_000])):
            with self.subTest(savings=savings, income=income):
                life = Lifecycle.build(accum_years=0, retire_years=4, current_savings=savings,
                                       annual_contribution=0, guaranteed_income=income,
                                       withdrawal_rate=0.04, gamma=4.0, beta=1.0, guaranteed_delay=2)
                out = path_outcomes(np.ones(4), sample, market, life)
                expected = crra(np.array(scored, dtype=float), 4.0).sum()
                self.assertAlmostEqual(out["total_utility"] / expected, 1.0, places=12)
                # Reported income and its variation count what is paid, not the minimum.
                draw = 0.04 * savings
                paid = np.array([draw, draw, draw + income, draw + income])
                self.assertAlmostEqual(out["median_income"], paid.mean(), places=6)
                self.assertAlmostEqual(out["income_cv"], paid.std() / paid.mean(), places=12)

    def test_guaranteed_delay_zeroes_income_during_bridge(self):
        life = Lifecycle.build(accum_years=0, retire_years=4, current_savings=1e6,
                               annual_contribution=0, guaranteed_income=20_000,
                               withdrawal_rate=0.04, gamma=4.0, beta=1.0, guaranteed_delay=2)
        np.testing.assert_array_equal(life.guaranteed, [0, 0, 20_000, 20_000])
        np.testing.assert_array_equal(life.consumption_floor, [10_000, 10_000, 0, 0])
        no_bridge = self._recommend(retire_years=4)
        bridge = self._recommend(retire_years=4, guaranteed_delay=2)
        # The withdrawal does not grow to fill the bridge: two years of guaranteed income are lost.
        self.assertLess(bridge["median_income"], no_bridge["median_income"] - 9_000)
        self.assertEqual(bridge["params"]["guaranteed_delay"], 2)

    def test_bequest_weight_raises_welfare_and_rewards_money_left(self):
        rec = self._recommend(bequest_weight=0.5)
        self.assertGreater(rec["welfare_ce"], rec["ce_income"])
        self.assertEqual(rec["params"]["bequest_offset"], 60_000)
        with self.assertRaisesRegex(ValueError, "bequest_offset"):
            self._recommend(bequest_weight=0.5, bequest_offset=0)

    def test_tie_middle_argmax(self):
        self.assertEqual(tie_middle_argmax([1.0, 1.0, 1.0, 1.0, 1.0]), 2)
        self.assertEqual(tie_middle_argmax([0.0, 3.0, 1.0]), 1)
        self.assertEqual(tie_middle_argmax([-2.0, -1.0, -1.0, -3.0]), 2)

    @staticmethod
    def _recommend(**overrides):
        params = dict(
            accum_years=2,
            retire_years=2,
            interval=2,
            n_paths=40,
            grid_step=0.5,
            passes=1,
            seed=123,
            current_savings=100_000,
            annual_contribution=10_000,
            guaranteed_income=20_000,
        )
        params.update(overrides)
        return recommend_glide_path(**params)


if __name__ == "__main__":
    unittest.main()
