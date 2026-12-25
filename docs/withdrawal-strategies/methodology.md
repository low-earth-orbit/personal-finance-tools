# Withdrawal strategies — Methodology

Research note for the **Withdrawal Strategies** tool (`/withdrawal-strategies`). It compares three ways to set a retirement withdrawal each year over the same simulated markets: constant dollar, floor and ceiling, and guardrails. Code: engine [`src/utils/withdrawal-strategies/engine.ts`](../../src/utils/withdrawal-strategies/engine.ts), defaults [`src/utils/withdrawal-strategies/presets.ts`](../../src/utils/withdrawal-strategies/presets.ts). The Python original, with more options and a second return model, is [`analysis/retirement/withdrawal_strategies.py`](../../analysis/retirement/withdrawal_strategies.py). For the return model, see the [SWR table methodology](../swr/methodology.md), §6.

## 1. The three rules

Everything is in real (inflation-adjusted) dollars. Every method takes `rate × starting portfolio` in year 1. From year 2:

| Method | Each year, take | Parameters (defaults) |
| --- | --- | --- |
| Constant dollar | The first-year amount again. In nominal terms it rises with inflation. This is the Bengen / Trinity "4% rule" and the reference. | None |
| Floor and ceiling | `rate × current portfolio`, kept between a floor below and a ceiling above the first-year amount (Bengen). | Floor 15% below, ceiling 20% above |
| Guardrails | Last year's amount, unless its share of the current portfolio is more than the guardrail width above the starting rate (cut it by one step) or below it (raise it by one step). These are the Guyton-Klinger capital-preservation and prosperity rules. | Width 20%, step 10% |

Guardrails has three more settings:

- **Skip the inflation raise after a losing year** (on). The Guyton-Klinger inflation rule: no raise after a year in which the portfolio's nominal return was negative, while the withdrawal is above the starting rate as a share of the portfolio. In real dollars a skipped raise is a cut by the inflation rate. It is applied before the guardrails are checked.
- **No cuts in the last N years** (15). The capital-preservation rule is switched off near the end, when less is left to protect.
- **Largest total cut** (100%, meaning no limit). Income never falls further than this below the first-year amount. The original rule has no such floor.

The defaults are the full Guyton-Klinger rule, apart from its portfolio-management rule (which asset to sell): the mix here is rebalanced every year. The inflation cap in the original (6%) never binds, because inflation is a constant.

## 2. Model

- **Markets.** The historical-sequences model of the SWR tool: `generateHistoricalPaths` (pooled JST history, 16 countries, 1871–2020, 10-year stationary blocks, each asset affine-rescaled to the user's real arithmetic mean and volatility). 10,000 paths. The paths are drawn year by year from one seeded stream, so a shorter retirement reuses the first years of the same markets, and identical inputs give identical results.
- **Portfolio.** Stocks and bonds, rebalanced every year: `r = w·rS + (1−w)·rB`.
- **Recursion.** The mid-year one of the SWR engines: `B' = B(1+r) − W(1+r/2)`. A market fails in the year the planned withdrawal can no longer be paid with something left over; the partial amount is paid and income is zero from then on.
- **Common random numbers.** All three methods see the same paths, so differences between them come from the rules alone.
- **Left out.** Taxes, fees, pensions (CPP, OAS, workplace), changes in spending needs, and any update of the plan as the remaining horizon shrinks.

## 3. Safe rate

The safe rate is the highest first-year rate at which the money lasts in the chosen share of markets. It is found by bisection on the rate (26 steps on 0.1%–50%) with a pass that only counts surviving paths. Constant dollar could use the exact quantile of the SWR table (§2 of that note); it uses the same bisection so one code path serves all three rules, and a test checks that it reproduces the SWR table's historical 60/40, 30-year cell to four decimals.

**The safe rate means different things for the three methods.** For constant dollar, a market that survives paid the full income every year. For floor and ceiling, it paid at least the floor. For guardrails without a cut limit, survival says little: repeated 10% cuts keep almost any portfolio alive, so the rule reaches a high safe rate by cutting income. Read the safe rate together with the income rows. The page shows a notice when guardrails income falls 30% or more below the first year in a poor market.

## 4. Measures

Dollar figures scale with the starting portfolio. "Median", "poor" and "strong" markets are the 50th, 10th and 90th percentiles across paths, taken separately for each measure.

- **Average yearly income, total spent.** The mean over all years of a path, zeros included once the money has run out.
- **Lowest year, cuts, years below the first-year income, longest run below it, income variation.** Counted over the years paid in full only, so a failed market's last partial payment and the zeros after it are not read as cuts; failures are reported by the share of markets in which the money lasts. A cut is any fall in real income from one year to the next. Income variation is the standard deviation of yearly income divided by its mean within a path.
- **Money left.** The real balance after the last year's withdrawal.
- **Chart.** Income in each year across all paths (zeros included): the median and the 10th to 90th percentile range, one panel per method on one income axis.

## 5. Results at the defaults

60/40, 30 years, 90% success, stocks 6.4% / 12%, bonds 3.8% / 5.5%, 2.1% inflation, $1 million. From the Python script (20,000 paths); "simple" guardrails has the inflation rule off and cuts allowed throughout.

Each method at its own safe rate:

| Measure | Constant dollar | Floor and ceiling | Guardrails, simple | Guardrails, full rule |
| --- | --: | --: | --: | --: |
| Safe first-year rate | 3.79% | 4.35% | 8.43% | 5.81% |
| Average yearly income, median market | $37,900 | $39,900 | $44,200 | $46,400 |
| Average yearly income, poor market | $37,900 | $37,200 | $34,300 | $34,700 |
| Lowest year, median market | 0% | −15% | −81% | −31% |
| Lowest year, poor market | 0% | −15% | −90% | −55% |
| Years with a cut | 0% | 29% | 58% | 23% |
| Years below the first-year income | 0% | 66% | 85% | 76% |
| Money left, median market | $774,000 | $658,000 | $135,000 | $252,000 |

Every method starting at 3.79%:

| Measure | Constant dollar | Floor and ceiling | Guardrails, simple | Guardrails, full rule |
| --- | --: | --: | --: | --: |
| Markets in which the money lasts | 90.0% | 95.0% | 100.0% | 99.5% |
| Average yearly income, median market | $37,900 | $36,600 | $36,000 | $36,800 |
| Lowest year, poor market | 0% | −15% | −57% | −38% |
| Markets with income ever 20% or more below the first year | 0% | 0% | 42% | 29% |
| Money left, median market | $774,000 | $857,000 | $877,000 | $865,000 |

Readings:

- **A limited cut buys about half a point.** Floor and ceiling starts 0.56 points above constant dollar. Guardrails with cuts stopped at 20% below the first year starts at 4.47%.
- **Guardrails' high rate is paid for with income.** The simple rule's 8.43% ends 81% below its first-year income in the median market. The full rule's 5.81% still means a 31% cut in the median market and 55% in a poor one.
- **Guardrails cuts follow the market, not the starting rate.** The guardrails are set relative to the starting rate, so a fall in the portfolio triggers the same cuts whether the start was 3% or 6%. Even from 3.79%, 42% of markets (simple rule) see income 20% or more below the first year. Lowering the starting rate does little to prevent it: holding that to 1 market in 10 takes a start near 1.3%.
- **At the same starting rate, flexibility lowers failures, not spending.** Median lifetime spending is a little lower than constant dollar's; failures fall from 10% to 5% or less, and more money is left.
- **The 15-year exemption matters.** Without it, the simple rule keeps cutting late in life to protect money that will not be needed.

The order and the gaps hold with independent normal years (3.90 / 4.49 / 8.87 / 6.08), over 40 years (3.11 / 3.55 / 7.74 / 5.73) and at 80/20 (3.89 / 4.46 / 8.47 / 5.97). Seed noise is about 0.03 points.

**Web engine check.** With 10,000 paths and its own random stream, the page gives 3.77% / 4.32% / 5.86% at the defaults, 8.44% for the simple rule and 4.44% with cuts stopped at 20%. Tests pin the first three to the Python figures.

## 6. Limits

- The limits of the historical-sequences model apply (SWR note, §6): 150 years hold few independent long runs, the 16 countries are survivors, and return levels come from the user's inputs, not from history.
- Inflation is constant, so the inflation rule is triggered by a nominal loss computed from the real return and that constant. In history, high inflation and poor real returns often came together.
- Each rule is fixed to the retirement length entered. None of them re-plans as the years left shrink, which a retiree can do and a variable-percentage method does by design.
- A 90% success target with the failures at zero income is a blunt summary. The income rows and the chart say more about what a method is like to live with than the safe rate does.
