# Expected stock returns — methodology

The `/expected-return` tool estimates a long-run expected return for a global equity portfolio (default: a VEQT-like 30/45/18/7 mix of Canada, US, international developed and emerging markets) from user inputs. It doesn't fetch market data: the defaults were set from market data on Nov 12, 2026 (see [Defaults and data sources](#defaults-and-data-sources)) and should be refreshed before use.

Engine: `src/utils/expected-return/engine.ts` (pure functions, no Monte Carlo).

## Conventions

- Every return is **real** (after inflation), **local currency**, and **geometric** (compound), as a fraction inside the engine and a percent in the inputs.
- Currency is assumed to add no expected return over the long run (purchasing power parity), so local real returns are blended across regions by weight with no FX term.
- Yield + growth is a compound return when the growth rate is compound, as long-run GDP or earnings growth rates are: with a constant multiple, wealth compounds at yield + growth. An IRR on _expected_ cash flows, such as Damodaran's implied premium, is closer to an arithmetic return, so it is converted before it enters the bond + premium view (below).

## The five views (per region)

**1. Yield + growth.** Building blocks ([Grinold–Kroner](https://rpc.cfainstitute.org/sites/default/files/-/media/documents/book/rf-publication/2011/rf-v2011-n4-full-pdf.pdf)) with the valuation multiple held constant:

```
yield + growth = dividend yield + net buyback yield + real growth of total earnings
```

Net buyback yield is buybacks minus issuance (negative means dilution). Growth is of **total** earnings, not per share, so buybacks aren't counted twice: per-share growth ≈ total growth + net buyback yield. Damodaran's implied ERP rests on the same yield-plus-growth logic, so it isn't a separate view.

**2. CAPE reversion.** Yield + growth plus a CAPE drag and the yield lift that comes with it. Log CAPE decays toward log target CAPE like an AR(1) with half-life `L` (persistence ρ = 0.5^(1/L)); the horizon `H` is the years the expected return is averaged over:

```
s        = 1 − 0.5^(H / L)                         // share of the log gap closed by the end of the horizon
CAPE_end = CAPE_now^(1−s) · CAPE_target^s
drag     = (CAPE_end / CAPE_now)^(1/H) − 1
lift     = (dividend yield + net buyback yield) · (average over the horizon of CAPE_now / CAPE_t − 1)
CAPE reversion = yield + growth + drag + lift
```

The lift is there because today's yield is quoted on today's price. Payouts stay tied to earnings, so when CAPE falls the same payouts are a higher yield on the lower price, and dividends are reinvested at that yield. Holding the yield at today's level would overstate the cost of reversion: for the US at the defaults the drag is −1.36% a year and the lift +0.67%, a net −0.69%. The lift is negative when CAPE rises toward its target. The engine averages over 120 midpoints of the CAPE path; a test checks the result against a month-by-month simulation (within 0.05%). The results table shows the net effect (drag + lift).

Most of the move comes early, but its total is averaged over the horizon, so the yearly drag shrinks as `H` grows. A target equal to today's CAPE switches the view off for a region.

**Default half-life: 10 years.** AR(1) on annual (January) US log CAPE from [Shiller's data](http://www.econ.yale.edu/~shiller/data.htm), 1881–2023:

| Estimate                          | ρ                | Half-life |
| --------------------------------- | ---------------- | --------- |
| OLS, 1881–2023                    | 0.909 (SE 0.037) | 7.2 yrs   |
| OLS, 1900–2023                    | 0.914            | 7.7 yrs   |
| Kendall bias-corrected, 1881–2023 | 0.935            | 10.3 yrs  |
| Monthly AR(1), annualized         | 0.949            | 13.3 yrs  |

OLS understates persistence in short, persistent samples, so the corrected estimates are the better guide. Post-1950 and post-1990 subsamples are too short to pin down (corrected half-lives from 4 to 25 years). These estimate reversion toward the _sample mean_ (median CAPE 16.5 since 1881, 20 since 1950, 26.5 since 1990); if the mean itself has shifted up, true reversion toward today's mean is slower.

A 10-year return variance ratio (≈0.91 for equities in the [JST](https://www.macrohistory.net/database/) pooled data) doesn't pin down the half-life: it mixes how strongly valuations predict returns with how persistent they are. It does say the reversion visible in returns is weak, which argues against putting all the weight on the CAPE reversion view.

**3. Earnings yield.** Shiller's cyclically adjusted earnings yield, scaled for the lag in CAPE's 10-year earnings average:

```
earnings yield = 1.075 / CAPE
```

CAPE's 10-year earnings average sits about five years behind today's earnings, so 1/CAPE is scaled up by five years of 1.5% real growth: 1.015^5 ≈ 1.075. If multiples stay constant and retained earnings are reinvested at the cost of capital, the real return equals the earnings yield. It needs no growth input, so it checks an optimistic growth assumption in yield + growth. FP Canada uses a Shiller earnings yield as one of its five equity inputs. [AQR](https://www.aqr.com/-/media/AQR/Documents/Alternative-Thinking/AQR-Alternative-Thinking---2024-Capital-Market-Assumptions.pdf?sc_lang=en) uses a different version: 0.5 × adjusted earnings yield + 1.5% real growth (2% in emerging markets), where 0.5 is the long-run US payout ratio, averaged with payout yield + growth. With these defaults that earnings-based estimate would be about 3.5% for the portfolio, against 3.8% here. The uplift is fixed rather than tied to the growth inputs, so this view stays independent of them. The view overstates returns where heavy net share issuance dilutes existing holders (emerging markets).

The Excess CAPE Yield (Shiller) is this yield minus the real bond yield; for a total-return estimate it adds nothing beyond this view.

**4. Bond + premium.** One figure for every region, anchored to today's inflation-linked bond market:

```
bond + premium = US 10-year TIPS yield + compound equity risk premium
```

The real yield is the **US 10-year TIPS** yield: Damodaran measures his premium against the 10-year US Treasury, and US TIPS ≈ Treasury − breakeven inflation, so US TIPS + his premium is his expected return in real terms without a separate US inflation forecast. A nominal yield would count inflation twice, since the tool adds Canadian inflation at the end. Canadian Real Return Bonds stopped being issued in 2022 and trade thinly.

The premium default is 3.0%, compound. [Damodaran's implied ERP](https://pages.stern.nyu.edu/~adamodar/) variants for the S&P 500 on Nov 1, 2026 were 3.79% (trailing cash yield), 4.01% (adjusted risk-free rate) and 4.41% (sustainable payout, his headline figure). They come from the discount rate that equates price to expected cash flows, which is closer to an arithmetic return; the compound equivalent is lower by about σ²/2, or 1.3 points at 16% volatility and less if returns mean-revert. Taking about a point off the middle variant gives 3.0%. The model also leans on analyst earnings forecasts (15.5% a year for five years in that update), so it runs high when forecasts are optimistic. The long-run compound premium of equities over bonds across countries is also about 3% ([DMS](https://www.ubs.com/global/en/investment-bank/insights-and-data/articles/global-investment-returns-yearbook-2026.html)). The history view already carries the long-run record, so this input stays market-implied. This is the view that moves with interest rates, as Vanguard's rate-adjusted fair-value approach does. Damodaran's implied ERP itself is a yield + growth calculation, so it informs the premium input rather than being a separate view.

**5. History.** One long-run real return for every region (default 5%, global equities since 1900 per DMS / JST). The US-only figure (about 6.6%) has survivorship bias. The record also includes rising valuations, which may not repeat: US CAPE went from about 19 in 1900 to 40, worth roughly 0.6% a year. The default is not reduced for that, so this view leans optimistic.

Components are combined additively. The change in yield as CAPE moves is modelled (the lift above); the remaining compounding cross terms are below 0.05% and ignored.

## Blending

```
region blend    = Σ w_view · view over yield + growth, CAPE reversion, earnings yield, bond + premium, history
                                                                                 (weights sum to 100%)
portfolio view  = Σ region weight · region view                                  (weights sum to 100%)
```

Default view weights: 20% each, equal. Single predictors barely beat the historical mean out of sample ([Goyal–Welch 2008](https://doi.org/10.1093/rfs/hhm014); [Campbell–Thompson 2008](https://doi.org/10.1093/rfs/hhm055)), and simple averages of forecasts have beaten the individual ones ([Rapach, Strauss and Zhou 2010](https://doi.org/10.1093/rfs/hhp063)). That research tested short-horizon regressions of the US equity premium, not long-run building blocks like these, so it supports combining views in general rather than 20% each in particular. Equal weights are the default because nothing favours one view clearly enough.

The views overlap. Yield + growth, CAPE reversion and earnings yield all rest on today's payouts and valuations, so equal weights put 60% there, 20% on the bond market and 20% on history. Yield + growth and CAPE reversion are the same model without and with reversion, so their relative weights act as a second reversion setting beside the half-life.

The horizon already enters through the CAPE drag, so the weights don't change with it.

Weight presets fill in the five weights. The institutional comparisons are approximate: they say which views a method leans on, not that it is that institution's model. Results are with the Nov 12, 2026 defaults, real and after costs.

| Preset | Yield + growth | CAPE reversion | Earnings yield | Bond + premium | History | Result | Leans like |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Equal (default) | 20 | 20 | 20 | 20 | 20 | 4.3% | Equal-weight forecast combination ([Rapach, Strauss and Zhou 2010](https://doi.org/10.1093/rfs/hhp063)) |
| Planner-style | 0 | 0 | 50 | 0 | 50 | 4.1% | The two inputs of [FP Canada's 2026 guidelines](https://institutpf.org/assets/Documents/Normes-projection/InstituteFP-PAG2026.pdf) that have a matching view here: history and the Shiller earnings yield (see below) |
| Asset-manager-style | 60 | 40 | 0 | 0 | 0 | 3.9% | Building blocks with partial reversion: J.P. Morgan LTCMA, BlackRock, Morningstar |

FP Canada's 2026 guidelines weight five sources at 20% each: the QPP and CPP actuarial reports, an industry survey, 50 years of history and the Shiller earnings yield. The first three are published forecasts with no matching view, so the Planner-style preset splits evenly between the other two (its history view goes back to 1900, not 50 years). The guidelines' own figures are 6.3% for Canada, 6.4% US, 6.6% developed and 7.5% emerging, nominal, compound and before fees. At the default region weights and 2.1% inflation that is about 4.3% real, or 4.0% after this tool's costs. They include a deliberate 0.5-point safety margin; without it, 4.5% after costs. The preset's 4.1% falls between the two.

Both camps sit below Equal because neither uses the bond + premium view, the highest at these defaults. The presets span 3.9–4.3%, but the single views span 3.5–5.5%: beliefs about valuations and bond yields drive the answer more than the choice of preset. A history-tilted preset was left out: forecast-combination research supports equal weights and modest tilts toward the historical mean about equally, and with these inputs it differed from Equal by 0.1%. Single-camp presets (no reversion like AQR, full reversion like GMO) were left out: the evidence favours combining, and custom weights cover them.

With these defaults the blend counts roughly 0.20 × 87.5% ≈ 18% of each CAPE gap closing over 30 years through the CAPE reversion view. The earnings-yield view also reflects valuations (a high CAPE means a low yield) without assuming reversion, so the blend sits between no reversion (AQR's base case, Damodaran) and the partial normalization in JPMorgan's and Research Affiliates' building blocks, and well short of GMO's full reversion.

## Costs and conversions

```
real (headline) = portfolio blend − (MER + foreign withholding drag)
nominal geometric = (1 + real)(1 + inflation) − 1
nominal arithmetic = geometricToArithmetic(nominal geometric, volatility)   // src/utils/returns.ts
range = [min, max] of the five portfolio views, after costs
likely range = (1 + real) · exp(± 1.2816 · σ_log / √H) − 1                   // 10th–90th percentile
```

The two ranges answer different questions. The view range shows how far the methods disagree about the _expected_ return. The likely range shows what an investor might actually earn over the horizon `H`: 8 in 10 outcomes for independent lognormal years at the input volatility, taking the headline as correct. Error in the headline itself would widen it; the slight mean reversion in stocks (10-year variance ratio about 0.91) would narrow it a little. `σ_log` is the log-return volatility implied by the input volatility, so uncertainty in inflation is not separated out.

Defaults: MER 0.20%, withholding 0.14%, inflation 2.1%, volatility 13%. Foreign withholding tax is lost in a TFSA or RRSP; in a non-registered account the fund reports it on the T3 as foreign tax paid and most of it is recoverable through the foreign tax credit, so the drag there is close to 0. Withholding one level further down (a fund holding a US-listed ETF) is lost in every account.

Volatility is used only for the arithmetic conversion and the likely range. The other tools on the site take nominal geometric returns.

## Defaults and data sources

Market-based defaults were taken on Nov 12, 2026. Refresh the first group before relying on the result.

| Input | Default | Source |
| --- | --- | --- |
| Dividend yield | CA 2.0, US 1.1, Dev 4.0, EM 2.8% | Trailing 12-month distribution yields of iShares XIC 1.94%, IVV 1.11%, EFA 3.21%, EEM 1.82%; foreign withholding added back for EFA and EEM (÷ 0.85), plus each fund's fee. Withholding comes off once, under costs |
| Current CAPE | CA 25, US 40, Dev 21, EM 18 | US: multpl.com (40.1). Others: no free daily CAPE; estimated from trailing P/E (XIC 21.7, EFA 19.3, EEM 18.2) with a smaller CAPE-to-P/E gap than the US (40 vs 28.7). Research Affiliates' Asset Allocation Interactive shows CAPE by market |
| Real bond yield | 2.8% | US 10-year TIPS yield, 2.78% on Nov 10, 2026 (FRED DFII10) |
| Equity risk premium | 3.0% | Compound. Damodaran's implied ERP variants, Nov 1, 2026, 3.79–4.41%, less about a point to turn a roughly arithmetic figure into a compound one; close to the long-run record (DMS, about 3%) ([pages.stern.nyu.edu/~adamodar](https://pages.stern.nyu.edu/~adamodar/), monthly) |
| Target CAPE | CA 20, US 25, Dev 20, EM 15 | Judgment: US 25 sits between its 1950+ (20) and 1990+ (26.5) medians (Shiller data); others near their own long-run levels |
| Real earnings growth | CA 1.5, US 2.0, Dev 1.2, EM 3.5% | Judgment: long-run real GDP growth (IMF World Economic Outlook) |
| Net buyback yield | CA 0.5, US 1.0, Dev 0.5, EM −1.5% | Judgment: S&P 500 buybacks (S&P Dow Jones Indices) less ~1% issuance; net issuance in emerging markets |
| Region weights | 30 / 45 / 18 / 7 | VEQT's approximate split (Vanguard Canada fact sheet) |
| Half-life | 10 years | Shiller US CAPE, 1881–2023 (above) |
| Long-run real return | 5% | Global stocks since 1900 ([UBS Global Investment Returns Yearbook](https://www.ubs.com/global/en/investment-bank/insights-and-data/articles/global-investment-returns-yearbook-2026.html); [JST](https://www.macrohistory.net/database/)) |
| MER, withholding | 0.20%, 0.14% | VEQT, in a TFSA or RRSP |
| Inflation | 2.1% | FP Canada [Projection Assumption Guidelines](https://www.fpcanada.ca/docs/professionalsitelibraries/standards/projection-assumption-guidelines.pdf); Bank of Canada target is 2% |
| Volatility | 13% | Unhedged global stocks in Canadian dollars, roughly 12–14% |

With these defaults: 4.3% real after costs (views 3.5–5.5%, likely range 1.3–7.3% over 30 years), 6.5% nominal compound, 7.2% nominal arithmetic. The bond + premium view (5.8% before costs) is the highest: it doesn't see today's high CAPE. The US earnings yield (2.7%) and CAPE reversion (3.4%) sit at the other end.

## Left out

- **Black–Litterman equilibrium returns:** useful for relative regional returns, but adds machinery for four user-set regions.
- **Diversification return across regions:** blending regional compound returns by weight leaves out the gain from lower portfolio volatility, roughly 0.2–0.4% a year for the first three views (16–21% regional volatility, correlations 0.6–0.8). It is left out to stay conservative and avoid more inputs.
- **Published capital market assumptions** (FP Canada, PWL, Vanguard, Research Affiliates): they blend these same views, so they're a cross-check in the notes, not an input.
- **Parameter uncertainty:** the ranges show disagreement across views and market luck; the ±1.5% standard error of the historical mean isn't simulated.
