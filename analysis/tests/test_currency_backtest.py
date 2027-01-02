import unittest

import numpy as np
import pandas as pd

from analysis.currency.backtest import expectations, fit_baseline, fit_reversion, run, score
from analysis.currency.data import END_YEAR, START_YEAR, build_panel, parse_weo

YEARS = range(START_YEAR, END_YEAR + 1)


def synthetic_panel(seed=0, n=40, slope=0.3, reversion=0.2, noise=0.03):
    """Currencies that close a fixed share of their gap to a known baseline every year."""
    rng = np.random.default_rng(seed)
    names = ["USA"] + [f"C{i:02d}" for i in range(n)]
    y = np.linspace(-3, 0, n)[:, None] + np.cumsum(rng.normal(0.01, 0.02, (n, len(YEARS))), axis=1)
    q = np.empty_like(y)
    q[:, 0] = slope * y[:, 0] + rng.normal(0, 0.4, n)
    for t in range(1, len(YEARS)):
        gap = slope * y[:, t - 1] - q[:, t - 1]
        q[:, t] = (q[:, t - 1] + slope * (y[:, t] - y[:, t - 1]) + reversion * gap
                   + rng.normal(0, noise, n))
    p = np.cumsum(np.full_like(y, 0.02), axis=1)
    tables = {k: np.vstack([np.zeros(len(YEARS)), t]) for k, t in {"q": q, "y": y, "p": p}.items()}
    panel = {k: pd.DataFrame(t, index=names, columns=YEARS) for k, t in tables.items()}
    panel["v"] = panel["q"] - panel["p"]
    return panel


class BacktestTests(unittest.TestCase):
    def test_recovers_known_parameters(self):
        panel = synthetic_panel()
        a, b = fit_baseline(panel["q"], panel["y"], 2020)
        self.assertAlmostEqual(a, 0, delta=0.05)
        self.assertAlmostEqual(b, 0.3, delta=0.03)
        k = fit_reversion(panel["q"], panel["y"], 2020, 5, 0.0, 0.3)
        self.assertAlmostEqual(k["penn"], 1 - 0.8**5, delta=0.08)

    def test_finds_skill_when_the_model_is_true(self):
        table = score(run(synthetic_panel(), {}, 5, "perfect"), 5, draws=200)
        self.assertLess(table.loc["penn", "high"], 1)
        self.assertLess(table.loc["penn", "rmse"], table.loc["inflation", "rmse"])

    def test_forecasts_ignore_data_after_the_origin(self):
        panel = synthetic_panel()
        before = run(panel, {}, 5, "trend")
        altered = {k: t.copy() for k, t in panel.items()}
        for name in altered:
            altered[name].loc[:, 2011:] += 5 * np.random.default_rng(1).normal(
                size=altered[name].loc[:, 2011:].shape)
        after = run(altered, {}, 5, "trend")
        columns = ["inflation", "own_mean", "penn", "penn_offset"]
        pick = lambda r: r[r["origin"] <= 2010].set_index(["country", "origin"])[columns]
        self.assertGreater(len(pick(before)), 0)
        pd.testing.assert_frame_equal(pick(before), pick(after))

    def test_weo_expectations_are_relative_to_the_us(self):
        panel = synthetic_panel(n=1)
        table = lambda c, us: pd.DataFrame({2010: [0.0, 0.0], 2015: [c, us]}, index=["C00", "USA"])
        weo = {2010: {"PPPEX": table(0.10, 0.0), "NGDPRPC": table(0.25, 0.05)}}
        dp, dy = expectations(panel, weo, 2010, 5, "weo")
        self.assertAlmostEqual(dp["C00"], 0.10)
        self.assertAlmostEqual(dy["C00"], 0.20)
        self.assertIsNone(expectations(panel, weo, 2011, 5, "weo"))


class PanelTests(unittest.TestCase):
    def test_euro_members_hand_over_to_the_aggregate(self):
        index = ["USA", "DEU", "EMU"]
        frame = lambda *values: pd.DataFrame(
            {year: values for year in YEARS}, index=index, dtype=float)
        panel = build_panel({
            "gdp_market": frame(60, 40, 30), "gdp_ppp": frame(60, 50, 50),
            "gdp_real": frame(60, 50, 50), "ppp": frame(1, 0.7, np.nan),
            "fx": frame(1, 0.9, 0.9), "population": frame(3e8, 8e7, 3e8),
        })
        self.assertTrue(np.isfinite(panel["v"].loc["DEU", 1998]))
        self.assertTrue(np.isnan(panel["v"].loc["DEU", 1999]))
        self.assertTrue(np.isnan(panel["v"].loc["EMU", 1998]))
        self.assertAlmostEqual(panel["v"].loc["EMU", 1999], -np.log(0.9))
        self.assertAlmostEqual(panel["q"].loc["EMU", 1999], np.log(0.6))

    def test_parse_weo_skips_missing_values(self):
        docs = [{"series_code": "CHN.PPPEX.x", "period": ["2010", "2011"], "value": ["NA", 2.0]}]
        docs += [{"series_code": "CHN.NGDPRPC.x", "period": ["2010"], "value": [1.0]}]
        parsed = parse_weo({"series": {"docs": docs}})
        self.assertAlmostEqual(parsed["PPPEX"].loc["CHN", 2011], np.log(2))


if __name__ == "__main__":
    unittest.main()
