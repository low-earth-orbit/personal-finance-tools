# Withdrawal strategies — Methodology

Research note for the **Withdrawal Strategies** tool (`/withdrawal-strategies`). It compares five ways to set a retirement withdrawal each year over the same markets: constant dollar, floor and ceiling, dynamic spending, guardrails and variable percentage. Code: engine [`src/utils/withdrawal-strategies/engine.ts`](../../src/utils/withdrawal-strategies/engine.ts), defaults [`src/utils/withdrawal-strategies/presets.ts`](../../src/utils/withdrawal-strategies/presets.ts). The Python original of constant dollar, floor and ceiling and guardrails, with more options, is [`analysis/retirement/withdrawal_strategies.py`](../../analysis/retirement/withdrawal_strategies.py); dynamic spending and variable percentage are in the web engine only. The markets come from the two return models of the Safe withdrawal rates tool; see the [SWR table methodology](../swr/methodology.md), §3 (simulated) and §6 (historical sequences).

## 1. The five rules

Everything is in real (inflation-adjusted) dollars. Every method takes `rate × starting portfolio` in year 1. From year 2:

| Method | Each year, take | Parameters (defaults) |
| --- | --- | --- |
| Constant dollar | The first-year amount again. In nominal terms it rises with inflation. This is the Bengen / Trinity "4% rule" and the reference. | None |
| Floor and ceiling | `rate × current portfolio`, kept between a floor below and a ceiling above the first-year amount (Bengen). | Floor 15% below, ceiling 20% above |
| Dynamic spending | `rate × current portfolio`, but no more than a set percentage above or below last year's amount (Vanguard's dynamic spending rule, with its ceiling and floor on real spending). The limits move with income, so there is no fixed floor. | Up 5%, down 2.5% a year |
| Guardrails | Last year's amount, unless its share of the current portfolio is more than the guardrail width above the starting rate (cut it by one step) or below it (raise it by one step). These are the Guyton-Klinger capital-preservation and prosperity rules. | Width 20%, step 10% |
| Variable percentage | A share of the current portfolio that rises as the years left run down: the level payment that would use up the portfolio over the years left at a planned real return (an amortization, as in VPW and actuarial methods). | None; the planned return follows from the starting rate |

Guardrails has three more settings:

- **Skip the inflation raise after a losing year** (on). The Guyton-Klinger inflation rule: no raise after a year in which the portfolio's nominal return was negative, while the withdrawal is above the starting rate as a share of the portfolio. In real dollars a skipped raise is a cut by the inflation rate. It is applied before the guardrails are checked.
- **No cuts in the last N years** (15). The capital-preservation rule is switched off near the end, when less is left to protect.
- **Largest total cut** (100%, meaning no limit). Income never falls further than this below the first-year amount. The original rule has no such floor.

The defaults are the full Guyton-Klinger rule, apart from its portfolio-management rule (which asset to sell): the mix here is rebalanced every year. The inflation cap in the original (6%) never binds, because inflation is a constant.

**Variable percentage.** With `n` years left and a planned real return `g`, the share of the balance is the level mid-year payment that leaves nothing at the end under the §2 recursion: `g / ((1 + g/2)(1 − (1 + g)^−n))`, and `1/n` at `g = 0`. It is `(1 + g)/(1 + g/2)` with one year left; in that last year the method takes whatever is left, so it ends at zero in every market.

The method is run from a starting rate like the others. The planned return is the one `g` that makes the first-year share equal to that rate (`impliedReturn`, by bisection), and the later shares use the same `g`. A higher starting rate therefore plans on a higher return, and its shares rise more slowly. If the market delivers exactly `g` every year, income is level. On its own, the method plans on the compound real return of the mix in the median market (`medianCompoundReturn`: 3.3% at the defaults, which gives 5.2% for 30 years).

## 2. Model

- **Markets.** 10,000 paths from one of the two return models of the SWR tool, chosen under Return dynamics with the same control, inputs and defaults as on that page:
  - **Simulated** (default). `generateAssetPaths`: each asset's real return follows an AR(1) whose coefficient comes from its 10-year variance ratio, VR(10), with the user's same-year stock-bond correlation (defaults 0.9 stocks, 1.5 bonds, correlation 0.3). A VR(10) of 1 for both assets is independent normal years.
  - **Historical sequences.** `generateHistoricalPaths`: pooled JST history, 16 countries, 1871–2020, 10-year stationary blocks, each asset affine-rescaled to the user's real arithmetic mean and volatility. The correlation and VR(10) inputs are hidden and not used; history sets them (0.29; 0.91 stocks, 2.66 bonds).
- **Same markets as the SWR table.** Both models use the SWR engine's seeds, and a shorter retirement is the first years of the same paths (the simulated model is drawn over the table's 60 years and cut), so constant dollar reproduces the SWR table's cell for the same mix, horizon and success rate. Identical inputs give identical results.
- **Portfolio.** Stocks and bonds, rebalanced every year: `r = w·rS + (1−w)·rB`.
- **Recursion.** The mid-year one of the SWR engines: `B' = B(1+r) − W(1+r/2)`. A market fails in the year the planned withdrawal can no longer be paid with something left over; the partial amount is paid and income is zero from then on. A year that loses everything (a return of −100% or worse, which the simulated model can draw at high volatility) leaves nothing to pay from and fails the market for every method.
- **Common random numbers.** All five methods see the same paths, so differences between them come from the rules alone.
- **Left out.** Taxes, fees, pensions (CPP, OAS, workplace) and changes in spending needs. Only variable percentage updates the plan as the remaining horizon shrinks.

## 3. Safe rate

The safe rate is the highest first-year rate at which the money lasts in the chosen share of markets. It is found by bisection on the rate (26 steps on 0.1%–50%) with a pass that only counts surviving paths. Constant dollar could use the exact quantile of the SWR table (§2 of that note); it uses the same bisection so one code path serves every rule, and tests check that it reproduces the SWR table's 60/40, 30-year cell to four decimals under both return models.

**The safe rate means different things for the methods.** For constant dollar, a market that survives paid the full income every year. For floor and ceiling, it paid at least the floor. For dynamic spending, it paid no less than 2.5% below the year before, every year, which over a long retirement can add up to half the first-year income. For guardrails without a cut limit, survival says little: repeated 10% cuts keep almost any portfolio alive, so the rule reaches a high safe rate by cutting income. Read the safe rate together with the income rows. The page shows a notice when dynamic spending or guardrails meets the success target while its income falls 30% or more below the first year in a poor market (or at least the acceptable cut, when that is wider). Where a named method has no cut-limited rate, the notice says that instead of pointing to it. At a shared rate the notice only reports how far income falls: a low rate can last without any cut, as the constant dollar column then shows. It is not shown at the cut-limited rates, which hold the cut, or for guardrails with a largest total cut.

**Variable percentage has no safe rate of this kind.** It takes a share of what is left, so every starting rate "lasts" and there is nothing to search for. The page shows the rate the method gives on its own (§1) in its place, and says so. The engine reports the share of markets in which the money lasts at that rate (`safeRateSuccess`), and when it is under the target the page says so beside the figure and shows it in the warning colour. The one exception is a late year that all but wipes out the portfolio: with two years left the share is about half the balance, which the mid-year recursion cannot pay after a loss of about 65% or more. The default inputs produce no such year in 10,000 markets; at 100% stocks and 30% volatility about 1.6% of markets fail this way or by a total loss.

**Cut-limited safe rate.** A second safe rate puts all five methods on one scale: the highest first-year rate at which, in the chosen share of markets, the money lasts **and** income never falls more than the acceptable cut (default 20%) below the first-year amount, counting the years paid in full. It is the Python script's `--max-cut` rate, found by the same bisection with the extra failure condition. It equals the plain safe rate whenever the rule cannot cut that far: constant dollar always, floor and ceiling when its floor is within the acceptable cut, guardrails when its largest total cut is, and dynamic spending only when its yearly cut is zero. The page can compare the methods at their plain safe rates, at their cut-limited safe rates, or at one shared rate.

**No rate.** The search first checks its lowest rate, 0.1%. If the method misses the target even there, it has no rate: the page shows "None" (or "No rate keeps cuts within N%") and does not run the method in a comparison at that rate. This is common for the cut-limited rate of a flexible rule, because its cuts follow the market whatever the start, so the share of markets that stay within the cut levels off below 100% as the rate goes to zero. At the defaults with a 99% success target, dynamic spending and guardrails have no cut-limited rate (98.5% and 98.1% of markets stay within 20% at a 0.1% start), and floor and ceiling usually has none when the acceptable cut is well below its floor (none at the defaults with a 5% cut; with an 80% target and a 14% cut it has one, 0.82%). The plain safe rate has none when a year can lose everything too often, for example 100% stocks at 40% volatility with a 95% target; the SWR table shows 0 for such a cell. A rule that meets the target at every rate searched is shown at the top of the range, as "50%+".

**The search assumes a lower start never does worse.** That holds for every rule except guardrails without a cut limit, where a slightly higher start can trip a cut a year earlier and survive a market that the lower start does not. The effect is a few hundredths of a point: checked against a grid of 240 rates over 24 rule settings, the search stopped at 5.47% where 5.48% also met the target, and the gaps elsewhere were of the same size.

**Variable percentage's two figures are not ordered.** Its large figure is set by the method and its cut-limited rate is searched, so with a wide acceptable cut (about 50% or more at the defaults) the cut-limited rate is the higher one. The page says so when it happens.

## 4. Measures

Dollar figures scale with the starting portfolio. "Median", "poor" and "strong" markets are the 50th, 10th and 90th percentiles across paths, taken separately for each measure.

- **Average yearly income, total spent.** The mean over all years of a path, zeros included once the money has run out.
- **Lowest year, cuts, years below the first-year income, longest run below it, income variation.** Counted over the years paid in full only, so a failed market's last partial payment and the zeros after it are not read as cuts; failures are reported by the share of markets in which the money lasts. A cut is any fall in real income from one year to the next. Income variation is the standard deviation of yearly income divided by its mean within a path.
- **Markets in which it lasts and income never falls more than the cut.** The share of paths that are fully paid to the end with no year further below the first-year amount than the acceptable cut. It is the measure behind the cut-limited safe rate, at the rate being compared.
- **Markets in which income falls more than the cut.** The share of paths with a fully paid year further below the first-year amount than the acceptable cut, whether or not the money lasts. A market with no year paid in full is not counted, and neither is a fall of exactly the cut, so a floor set at the cut reads 0%. (The Python script's "20% or more" measure counts it.)
- **Money left.** The real balance after the last year's withdrawal. Variable percentage leaves nothing by design.
- **Chart.** Income in each year across all paths (zeros included): the median and the 10th to 90th percentile range, one panel per method on one income axis.

## 5. Results at the defaults

60/40, 30 years, 90% success, stocks 6.4% / 12%, bonds 3.8% / 5.5%, 2.1% inflation, $1 million, on historical sequences (the Python script's default model, not the page's). From the Python script (20,000 paths); "simple" guardrails has the inflation rule off and cuts allowed throughout.

Each method at its own safe rate:

| Measure | Constant dollar | Floor and ceiling | Guardrails, simple | Guardrails, full rule |
| --- | --: | --: | --: | --: |
| Safe first-year rate | 3.79% | 4.35% | 8.43% | 5.81% |
| Cut-limited safe rate (income never more than 20% below the first year) | 3.79% | 4.35% | 1.29% | 1.70% |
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

The cut-limited rates of guardrails are low because of the third reading above: a fall in the portfolio triggers the cuts whatever the start. They are 2.01% and 2.86% with a 30% acceptable cut, and 1.92% and 1.93% with independent normal years.

The order and the gaps hold with independent normal years (3.90 / 4.49 / 8.87 / 6.08), over 40 years (3.11 / 3.55 / 7.74 / 5.73) and at 80/20 (3.89 / 4.46 / 8.47 / 5.97). Seed noise is about 0.03 points.

**Web engine check.** With 10,000 paths and its own random stream, the page on historical sequences gives 3.77% / 4.32% / 5.86% for constant dollar, floor and ceiling and guardrails at the defaults, 8.44% for the simple rule and 4.44% with cuts stopped at 20%. Tests pin the first three to the Python figures.

**Simulated model.** At the page's defaults (simulated, VR(10) 0.9 / 1.5) the safe rates of the same three methods are 3.89% / 4.49% / 6.10%, 8.91% for the simple rule and 4.64% with cuts stopped at 20%. These are 0.1 to 0.25 points above the historical-sequences figures; the order, the gaps and the depth of the guardrails cuts (37% below the first year in the median market, 57% in a poor one) are much the same. With both variance ratios at 1 the page gives 3.89% / 4.48% / 6.08% and 8.89% for the simple rule, against the Python script's independent-years figures above; a test pins the first three.

**Cut-limited rates on the page.** Guardrails (full rule) gives 1.64% on historical sequences, 1.93% at the simulated defaults, 1.90% with both variance ratios at 1 and 2.82% on historical sequences with a 30% acceptable cut. Tests pin the historical-sequences and independent-years figures to the Python ones within 0.15 points.

**Dynamic spending on the page** (no Python counterpart; tests check its invariants: it is constant dollar when the amount may not move, a fixed percentage of the portfolio when the limits never bind, and no yearly change goes beyond the limits).

| At the defaults (up 5%, down 2.5% a year) | Simulated | Historical sequences |
| --- | --: | --: |
| Safe rate | 5.06% | 4.91% |
| At that rate: lowest year, median market | −37% | −34% |
| At that rate: lowest year, poor market | −51% | −50% |
| At that rate: years with a cut | 82% | 79% |
| At that rate: markets in which income stays within 20% of the first year | 22% | 25% |
| At that rate: money left, median market | $422,000 | $523,000 |
| Cut-limited safe rate | 1.71% | 1.61% |

- **Its safe rate sits between floor and ceiling's and guardrails'** (4.49% and 6.10% in the simulated model).
- **Small cuts, in most years.** No cut is larger than 2.5%, but at the safe rate income falls in four years out of five. A start above the portfolio's return shrinks the portfolio in real terms, and a percentage of it shrinks with it. The rule limits the change in a year, not the total.
- **Its cut-limited rate is as low as guardrails'.** As with guardrails, the cuts follow the portfolio whatever the start. From a 4% start the money lasts in 99% of simulated markets, and income is at some point 20% or more below the first year in 54% of them.

**Variable percentage on the page** (no Python counterpart; tests check its invariants: level income and an empty portfolio when the market delivers the planned return, and no failures at any rate at the defaults).

| At the defaults | Simulated | Historical sequences |
| --- | --: | --: |
| Median market's compound real return | 3.33% | 3.43% |
| Rate the method gives for 30 years | 5.23% | 5.30% |
| At that rate: lowest year, median market | −23% | −22% |
| At that rate: lowest year, poor market | −50% | −58% |
| At that rate: markets in which income stays within 20% of the first year | 45% | 47% |
| Cut-limited safe rate | 3.63% | 3.07% |
| Planned return at the cut-limited rate | 0.6% | −0.5% |

- **It starts higher than any method with a limited cut, and does not run out at the defaults.** The price is income that moves fully with the portfolio: level in the median market, half below the first year in a poor one.
- **Its cut-limited rate is below constant dollar's.** Holding income within 20% of the first year in 9 markets out of 10 means starting low enough that the rising shares outrun a falling portfolio. At that rate the method plans on almost no real return, so in the median market income more than doubles by the last year. A retiree who cannot accept large cuts gets little from this method that constant dollar does not give.
- **It is still far above guardrails' cut-limited rate**, because its shares rise as the years run down while guardrails only reacts to the portfolio.

## 6. Limits

- The limits of the chosen return model apply. Simulated (SWR note, §3): normal shocks with a one-year memory, so no fat tails or skew. Historical sequences (SWR note, §6): 150 years hold few independent long runs, the 16 countries are survivors, and return levels come from the user's inputs, not from history.
- Inflation is constant, so the inflation rule is triggered by a nominal loss computed from the real return and that constant. In history, high inflation and poor real returns often came together.
- Each rule is fixed to the retirement length entered. Only variable percentage re-plans as the years left shrink; the other four do not, which a retiree can do.
- Variable percentage keeps one planned return for the whole retirement. Practical versions (VPW tables, the RRIF minimum) fix the shares by age and do not let the user's starting rate set the plan.
- The cut-limited rate judges a method by its worst year against the first year. It says nothing about how long a cut lasts or about income that rises well above the first year.
- A 90% success target with the failures at zero income is a blunt summary. The income rows and the chart say more about what a method is like to live with than the safe rate does.
