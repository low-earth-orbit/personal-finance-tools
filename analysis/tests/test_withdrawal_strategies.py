"""Network-free tests for the withdrawal-strategy comparison (no JST file needed)."""

import unittest

import numpy as np

from analysis.retirement.withdrawal_strategies import (
    Strategy,
    default_strategies,
    floor_ceiling_withdrawal,
    guardrails_withdrawal,
    metrics,
    portfolio_paths,
    safe_rate,
    simulate,
)

CONSTANT, FLOOR_CEILING, GUARDRAILS, GUARDRAILS_FULL = default_strategies()


def flat(years: int, value: float = 0.0, paths: int = 1) -> np.ndarray:
    return np.full((years, paths), value)


class RuleTests(unittest.TestCase):
    # $2 million at 3.5% is $70,000 in year one; amounts are in real dollars.
    FIRST = 70_000.0
    RATE = 0.035

    def test_floor_ceiling_takes_the_rate_within_the_limits(self):
        take = floor_ceiling_withdrawal(
            np.array([1_900_000.0, 1_600_000.0, 3_000_000.0]), self.FIRST, self.RATE, 0.15, 0.20)
        np.testing.assert_allclose(take, [66_500.0, 59_500.0, 84_000.0])

    def test_guardrails_cut_hold_and_raise(self):
        # Shares of 4.5% (cut), 3.7% (hold) and 2.7% (raise) against 4.2% and 2.8% guardrails.
        balance = self.FIRST / np.array([0.045, 0.037, 0.027])
        take = guardrails_withdrawal(np.full(3, self.FIRST), balance, self.RATE, 0.20, 0.10)
        np.testing.assert_allclose(take, [63_000.0, 70_000.0, 77_000.0])

    def test_guardrails_can_be_told_not_to_cut(self):
        take = guardrails_withdrawal(
            np.array([self.FIRST]), np.array([1_000_000.0]), self.RATE, 0.20, 0.10,
            allow_cut=False)
        np.testing.assert_allclose(take, [self.FIRST])

    def test_guardrails_cut_an_empty_portfolio_without_dividing(self):
        take = guardrails_withdrawal(np.array([1.0]), np.array([0.0]), self.RATE, 0.20, 0.10)
        np.testing.assert_allclose(take, [0.9])


class SimulationTests(unittest.TestCase):
    def test_constant_dollar_pays_the_same_real_amount(self):
        result = simulate(CONSTANT, 0.03, flat(30, 0.02))
        np.testing.assert_allclose(result.spending, 0.03)
        self.assertEqual(result.success, 1.0)

    def test_constant_dollar_runs_out_on_schedule_with_no_growth(self):
        # 5% a year of a portfolio that earns nothing lasts 20 years exactly, so the
        # 20th withdrawal empties it and counts as a failure.
        result = simulate(CONSTANT, 0.05, flat(25))
        funded = result.funded[:, 0]
        self.assertTrue(funded[:19].all())
        self.assertFalse(funded[19:].any())
        np.testing.assert_allclose(result.spending[:20, 0], 0.05)
        np.testing.assert_allclose(result.spending[20:, 0], 0.0)
        self.assertAlmostEqual(float(result.spending.sum()), 1.0)

    def test_floor_holds_in_a_falling_market(self):
        result = simulate(FLOOR_CEILING, 0.04, flat(10, -0.10))
        np.testing.assert_allclose(result.spending[0, 0], 0.04)
        # After a 10% loss and a 4% withdrawal the rate alone would cut about 14%.
        self.assertAlmostEqual(result.spending[1, 0], 0.04 * (0.9 - 0.04 * 0.95))
        self.assertAlmostEqual(result.spending[-1, 0], 0.04 * 0.85)

    def test_ceiling_holds_in_a_rising_market(self):
        result = simulate(FLOOR_CEILING, 0.04, flat(20, 0.15))
        self.assertAlmostEqual(result.spending[-1, 0], 0.04 * 1.20)

    def test_guardrails_cuts_repeat_without_limit(self):
        result = simulate(GUARDRAILS, 0.04, flat(10, -0.12))
        steps = result.spending[1:, 0] / result.spending[:-1, 0]
        np.testing.assert_allclose(steps[2:], 0.9)
        self.assertLess(result.spending[-1, 0], 0.04 * 0.5)

    def test_guardrails_cut_limit_is_a_floor(self):
        limited = Strategy("limited", "Limited", "guardrails", cut_limit=0.20)
        result = simulate(limited, 0.04, flat(10, -0.12))
        self.assertAlmostEqual(result.spending.min(), 0.04 * 0.80)

    def test_full_rule_skips_the_inflation_raise_after_a_loss(self):
        # A small real loss that is still a nominal loss, too small to reach a guardrail.
        returns = np.array([[-0.05], [0.0]])
        simple = simulate(GUARDRAILS, 0.04, returns, inflation=0.02)
        full = simulate(GUARDRAILS_FULL, 0.04, returns, inflation=0.02)
        self.assertAlmostEqual(simple.spending[1, 0], 0.04)
        self.assertAlmostEqual(full.spending[1, 0], 0.04 / 1.02)

    def test_full_rule_does_not_cut_near_the_end(self):
        # 15 years or fewer left: the capital-preservation rule is off, so the only
        # reduction is the skipped inflation raise.
        result = simulate(GUARDRAILS_FULL, 0.04, flat(15, -0.10), inflation=0.02)
        steps = result.spending[1:5, 0] / result.spending[:4, 0]
        np.testing.assert_allclose(steps, 1 / 1.02)


class SafeRateTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.returns = portfolio_paths("iid", 0.6, 30, 4_000, seed=7)

    def test_constant_dollar_safe_rate_is_in_the_usual_range(self):
        rate = safe_rate(CONSTANT, self.returns, 0.90)
        self.assertGreater(rate, 0.035)
        self.assertLess(rate, 0.043)
        self.assertAlmostEqual(simulate(CONSTANT, rate, self.returns).success, 0.90, places=2)

    def test_flexible_rules_support_a_higher_starting_rate(self):
        constant = safe_rate(CONSTANT, self.returns, 0.90)
        floor_ceiling = safe_rate(FLOOR_CEILING, self.returns, 0.90)
        full = safe_rate(GUARDRAILS_FULL, self.returns, 0.90)
        self.assertGreater(floor_ceiling, constant + 0.003)
        self.assertGreater(full, floor_ceiling)

    def test_limiting_cuts_lowers_the_guardrails_safe_rate(self):
        plain = safe_rate(GUARDRAILS, self.returns, 0.90)
        limited = safe_rate(GUARDRAILS, self.returns, 0.90, max_cut=0.20)
        self.assertLess(limited, plain)
        result = simulate(GUARDRAILS, limited, self.returns)
        self.assertGreaterEqual(result.success_within(0.20), 0.90)

    def test_metrics_for_constant_dollar_show_no_variation(self):
        m = metrics(simulate(CONSTANT, 0.03, self.returns), portfolio=1_000_000)
        self.assertAlmostEqual(m["first_income"], 30_000)
        self.assertEqual(m["cut_years"], 0.0)
        self.assertAlmostEqual(m["cv_median"], 0.0)
        self.assertEqual(m["longest_below_bad"], 0.0)
        self.assertAlmostEqual(m["lowest_bad_vs_first"], 0.0)

    def test_metrics_count_cuts_and_years_below_the_first_year(self):
        m = metrics(simulate(GUARDRAILS, 0.04, flat(10, -0.12)), portfolio=100)
        self.assertGreater(m["cut_years"], 0.7)
        self.assertEqual(m["raise_years"], 0.0)
        self.assertEqual(m["ever_down_30"], 1.0)
        self.assertGreaterEqual(m["longest_below_median"], 7)
        self.assertAlmostEqual(m["biggest_drop_bad"], -0.10)


if __name__ == "__main__":
    unittest.main()
