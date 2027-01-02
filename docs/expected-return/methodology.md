# Expected stock returns — methodology

The `/expected-return` tool estimates a long-run expected return for a global equity portfolio (default: a VEQT-like 30/45/18/7 mix of Canada, US, international developed and emerging markets) from user inputs. It doesn't fetch market data: the defaults were set from market data in Nov–Dec 2026 (see [Defaults and data sources](#defaults-and-data-sources)) and should be refreshed before use.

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

Net buyback yield is buybacks minus issuance (negative means dilution). Growth is of **total** earnings, not per share, so buybacks aren't counted twice: per-share growth ≈ total growth + net buyback yield. The defaults imply real per-share growth of 2.7% in the US, 2.0% in Canada, 1.7% in developed and 2.0% in emerging markets. [AQR's 2026 estimates](https://www.aqr.com/-/media/AQR/Documents/Alternative-Thinking/AQR-Alternative-Thinking---2026-Capital-Market-Assumptions.pdf?sc_lang=en) are about 2.7% US, 2.5% developed ex-US and 2.6% emerging, with 1.8% as the long-run anchor for developed large caps (2.2% emerging). The defaults stay below AQR outside the US because GDP growth includes new companies that existing shareholders must pay to own. Compare like with like: AQR's growth rates are per share, the growth input here is not. Damodaran's implied ERP rests on the same yield-plus-growth logic, so it isn't a separate view.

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

CAPE's 10-year earnings average sits about five years behind today's earnings, so 1/CAPE is scaled up by five years of 1.5% real growth: 1.015^5 ≈ 1.075. If multiples stay constant and retained earnings are reinvested at the cost of capital, the real return equals the earnings yield. It needs no growth input, so it checks an optimistic growth assumption in yield + growth. FP Canada uses a Shiller earnings yield as one of its five equity inputs. [AQR](https://www.aqr.com/-/media/AQR/Documents/Alternative-Thinking/AQR-Alternative-Thinking---2026-Capital-Market-Assumptions.pdf?sc_lang=en) uses a different version: 0.5 × adjusted earnings yield + 1.8% real growth per share (2.2% in emerging markets), where 0.5 is the long-run US payout ratio, averaged with payout yield + growth. With these defaults that earnings-based estimate would be about 3.7% for the portfolio, against 3.7% here. The uplift is fixed rather than tied to the growth inputs, so this view stays independent of them. The view overstates returns where heavy net share issuance dilutes existing holders (emerging markets).

The Excess CAPE Yield (Shiller) is this yield minus the real bond yield; for a total-return estimate it adds nothing beyond this view.

**4. Bond + premium.** One figure for every region, anchored to today's inflation-linked bond market:

```
bond + premium = US 10-year TIPS yield + compound equity risk premium
```

The real yield is the **US 10-year TIPS** yield: Damodaran measures his premium against the 10-year US Treasury, and US TIPS ≈ Treasury − breakeven inflation, so US TIPS + his premium is his expected return in real terms without a separate US inflation forecast. A nominal yield would count inflation twice, since the tool adds Canadian inflation at the end. Canadian Real Return Bonds stopped being issued in 2022 and trade thinly.

The premium default is 3.0%, compound. [Damodaran's implied ERP](https://pages.stern.nyu.edu/~adamodar/) variants for the S&P 500 on Nov 1, 2026 were 3.79% (trailing cash yield), 4.01% (adjusted risk-free rate) and 4.41% (sustainable payout, his headline figure). They come from the discount rate that equates price to expected cash flows, which is closer to an arithmetic return; the compound equivalent is lower by about σ²/2, or 1.3 points at 16% volatility and less if returns mean-revert. Taking about a point off the middle variant gives 3.0%. He also publishes variants outside that range: on Jan 1, 2027 they ran from 3.43% (net cash yield; normalized earnings) through 3.82% (trailing cash yield) and 4.68% (headline) to 5.60% (10-year average cash yield). The choice matters: each point of premium moves the default headline by 0.2. The model also leans on analyst earnings forecasts (15.5% a year for five years in that update), so it runs high when forecasts are optimistic. The long-run compound premium of equities over bonds across countries is also about 3% ([DMS](https://www.ubs.com/global/en/investment-bank/insights-and-data/articles/global-investment-returns-yearbook-2026.html)). The history view already carries the long-run record, so this input stays market-implied. This is the view that moves with interest rates, as Vanguard's rate-adjusted fair-value approach does. Damodaran's implied ERP itself is a yield + growth calculation, so it informs the premium input rather than being a separate view.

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

Weight presets fill in the five weights. The institutional comparisons are approximate: they say which views a method leans on, not that it is that institution's model. Results are with the Nov–Dec 2026 defaults, nominal and before costs.

| Preset | Yield + growth | CAPE reversion | Earnings yield | Bond + premium | History | Result | Leans like |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Equal (default) | 20 | 20 | 20 | 20 | 20 | 6.6% | Equal-weight forecast combination ([Rapach, Strauss and Zhou 2010](https://doi.org/10.1093/rfs/hhp063)) |
| Planner-style | 0 | 0 | 50 | 0 | 50 | 6.5% | The two inputs of [FP Canada's 2026 guidelines](https://institutpf.org/assets/Documents/Normes-projection/InstituteFP-PAG2026.pdf) that have a matching view here: history and the Shiller earnings yield (see below) |
| Asset-manager-style | 60 | 40 | 0 | 0 | 0 | 6.0% | Building blocks with partial reversion: J.P. Morgan LTCMA, BlackRock, Morningstar |

FP Canada's 2026 guidelines weight five sources at 20% each: the QPP and CPP actuarial reports, an industry survey, 50 years of history and the Shiller earnings yield. The first three are published forecasts with no matching view, so the Planner-style preset splits evenly between the other two (its history view goes back to 1900, not 50 years). The guidelines' own figures are 6.3% for Canada, 6.4% US, 6.6% developed and 7.5% emerging, nominal, compound and before fees. At the default region weights and 2.1% inflation that is about 4.3% real. They include a deliberate 0.5-point safety margin; without it, 4.8%. The preset's 4.3% real (6.5% nominal) matches the published figures.

Asset-manager-style sits well below the other two because it uses only yield + growth and CAPE reversion, and neither history nor bond + premium, the highest. The presets span 6.0–6.6% nominal and the single views 5.8–8.1%, so beliefs about valuations and bond yields drive the answer. A history-tilted preset was left out: forecast-combination research supports equal weights and modest tilts toward the historical mean about equally, and with these inputs it differed from Equal by 0.1%. Single-camp presets (no reversion like AQR, full reversion like GMO) were left out: the evidence favours combining, and custom weights cover them.

With these defaults the blend counts roughly 0.20 × 87.5% ≈ 18% of each CAPE gap closing over 30 years through the CAPE reversion view. The earnings-yield view also reflects valuations (a high CAPE means a low yield) without assuming reversion, so the blend sits between no reversion (AQR's base case, Damodaran) and the partial normalization in JPMorgan's and Research Affiliates' building blocks, and well short of GMO's full reversion.

## Costs and conversions

```
real            = portfolio blend
after costs     = portfolio blend − (MER + foreign withholding drag)
nominal geometric (headline) = (1 + real)(1 + inflation) − 1
nominal after costs = (1 + after costs)(1 + inflation) − 1
nominal arithmetic = geometricToArithmetic(nominal geometric, volatility)   // src/utils/returns.ts
range = [min, max] of the five portfolio views, before costs, converted to nominal
likely range = (1 + real) · exp(± 1.2816 · √(σ_log² / H + 0.015²)) − 1       // 10th–90th percentile
```

The headline is nominal and before costs, because published forecasts usually are (FP Canada says fees must then be subtracted). The real figure is shown under it. The after-costs figure comes next and is the one to carry into the other tools: none has a fee input, and Rent vs Buy asks for a return after fund fees.

The two ranges answer different questions. The view range shows how far the methods disagree about the _expected_ return. The likely range shows what an investor might actually earn over the horizon `H`: 8 in 10 outcomes, combining independent lognormal years at the input volatility with error in the headline itself. That error is a fixed 1.5% standard error (`ESTIMATE_ERROR`), about what a century of returns leaves on the historical mean. It does not shrink with the horizon, and it stands in for the blend's own error, which is unknown. Without it the default range would be 1.5–7.5%. The slight mean reversion in stocks (10-year variance ratio about 0.91) would narrow it a little. `σ_log` is the log-return volatility implied by the input volatility, so uncertainty in inflation is not separated out.

Defaults: MER 0.20%, withholding 0.14%, inflation 2.1%, volatility 13%. Foreign withholding tax is lost in a TFSA or RRSP; in a non-registered account the fund reports it on the T3 as foreign tax paid and most of it is recoverable through the foreign tax credit, so the drag there is close to 0. Withholding one level further down (a fund holding a US-listed ETF) is lost in every account.

Volatility is used only for the arithmetic conversion and the likely range. The other tools on the site take nominal geometric returns.

## Defaults and data sources

Market-based defaults were taken between Nov 12 and Dec 31, 2026. Refresh the first group before relying on the result.

| Input | Default | Source |
| --- | --- | --- |
| Dividend yield | CA 2.0, US 1.1, Dev 2.8, EM 2.8% | Before fees and withholding. iShares XIC 1.94%, IVV 1.11% and EEM 1.82% (÷ 0.85) plus each fund's fee, Nov 12, 2026; developed from Vanguard VIU 2.28% plus about 0.2% in fees, ÷ 0.9, Dec 31, 2026. See the cross-check below |
| Current CAPE | CA 27, US 40, Dev 21, EM 20.5 | US: multpl.com (40.1, Nov 12, 2026). Others: Research Affiliates, Nov 30, 2026 (27.0, 21.2, 20.5), as republished by [Portfolio Lab](https://www.portfoliolab.app/tools/global-cape-valuations). Providers differ: Research Affiliates has US large caps at 38.0 |
| Real bond yield | 2.9% | US 10-year TIPS yield, 2.90% on Dec 30, 2026 (FRED DFII10) |
| Equity risk premium | 3.0% | Compound. Damodaran's implied ERP variants, Nov 1, 2026, 3.79–4.41%, less about a point to turn a roughly arithmetic figure into a compound one; close to the long-run record (DMS, about 3%) ([pages.stern.nyu.edu/~adamodar](https://pages.stern.nyu.edu/~adamodar/), monthly) |
| Target CAPE | CA 20, US 25, Dev 20, EM 15 | Judgment. CA, Dev and EM are near their long-run medians (19.8, 19.9, 15.5; Research Affiliates). US 25 sits between its 1950+ (20) and 1990+ (26.5) medians (Shiller data), so it is more lenient than the others; 17, near its full-history median, would lower the headline by about 0.03 points |
| Real earnings growth | CA 1.5, US 1.7, Dev 1.2, EM 3.5% | Judgment: near long-run real GDP growth (IMF World Economic Outlook), with the US set so that growth per share matches AQR's 2026 estimate (2.7%) |
| Net buyback yield | CA 0.5, US 1.0, Dev 0.5, EM −1.5% | Judgment: S&P 500 buybacks (S&P Dow Jones Indices) less ~1% issuance; net issuance in emerging markets |
| Region weights | 30 / 45 / 18 / 7 | VEQT's approximate split (Vanguard Canada fact sheet) |
| Half-life | 10 years | Shiller US CAPE, 1881–2023 (above) |
| Long-run real return | 5% | Global stocks since 1900 ([UBS Global Investment Returns Yearbook](https://www.ubs.com/global/en/investment-bank/insights-and-data/articles/global-investment-returns-yearbook-2026.html); [JST](https://www.macrohistory.net/database/)) |
| MER, withholding | 0.20%, 0.14% | VEQT, in a TFSA or RRSP. Withholding is derived below |
| Inflation | 2.1% | FP Canada [Projection Assumption Guidelines](https://www.fpcanada.ca/docs/professionalsitelibraries/standards/projection-assumption-guidelines.pdf); Bank of Canada target is 2% |
| Volatility | 13% | Unhedged global stocks in Canadian dollars, roughly 12–14%. The site's shared assumptions use 12%; the 16% in the premium conversion is for US stocks alone |

**Dividend yield and withholding cross-check.** VEQT's underlying funds had trailing yields of 2.04% (VCN), 0.85% (VUN), 2.28% (VIU) and 1.90% (VEE) on Dec 31, 2026, after fund fees and withholding. At 30/45/18/7 that averages 1.5%. The default yields average 1.8% gross, or about 1.5% after the 0.34% of costs, so the two agree. (VEQT's own trailing yield was 1.32%, after its MER.) An earlier developed-market default of 4.0%, from EFA's 3.21%, implied about 1.7% and was too high.

The 0.14% drag comes from the same yields: US 45% × 1.1% × 15% = 0.07%; developed 18% × 2.8% × 6–10% = 0.03–0.05%; emerging 7% × 2.8% × 10–24% = 0.02–0.05%, the top of that range allowing for two layers of tax (VEE holds a US-listed fund). The total is 0.12–0.17%. The effective rates outside the US are estimates. Published figures of about 0.22% date from when yields were higher.

With these defaults, before costs: 6.6% nominal compound (views 5.8–8.1%), 4.4% real (likely range 0.9–8.1% over 30 years), 7.4% nominal arithmetic. After costs: 6.3% nominal, 4.1% real. The bond + premium view (5.9% before costs) is the highest: it doesn't see today's high CAPE. The US earnings yield (2.7%) and CAPE reversion (3.1%) sit at the other end.

**Cross-check against published forecasts**, at the default region weights, nominal and before costs, against 6.6% here: FP Canada 2026 6.5% (7.0% without its 0.5-point safety margin), AQR 2026 6.4–6.7% (it does not cover Canada, so that part is a guess of 4.2–4.9% real), PWL Capital 2026 about 6.7% (30 years; taken from press coverage, not its report). J.P. Morgan's 2027 figure for global stocks is higher: 7.5% in USD over 10–15 years.

## Left out

- **Black–Litterman equilibrium returns:** useful for relative regional returns, but adds machinery for four user-set regions.
- **Diversification return across regions:** blending regional compound returns by weight leaves out the gain from lower portfolio volatility, roughly 0.2–0.4% a year for the first three views (16–21% regional volatility, correlations 0.6–0.8). It is left out to stay conservative and avoid more inputs.
- **Published capital market assumptions** (FP Canada, PWL, Vanguard, Research Affiliates): they blend these same views, so they're a cross-check in the notes, not an input.
- **Input-specific uncertainty:** the likely range uses one fixed standard error for the headline, whatever the inputs, weights or horizon.
