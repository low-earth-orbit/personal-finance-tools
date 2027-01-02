# Lifecycle Allocation — Methodology

Research note for Lifecycle Allocation (`/glide-path`). The question: **what equity weight should a household hold at each age, before and after retirement?** It is the open question of asset allocation over the lifecycle (age-in-bonds rules, target-date funds, rising glides or one constant mix), tested with simulation and market history.

It assumes you know personal-finance basics (asset allocation, safe withdrawal rates, real versus nominal returns), not the statistics behind the tool. Terms are defined in [Key terms](#key-terms).

**How the answer is found.** A Monte Carlo optimizer tries equity weights age by age and keeps those that maximize the expected utility of retirement consumption. No rule of thumb such as "100 minus your age" is assumed. Results are reported under two main return models:

- **iid**: each year's return is an independent draw from forward-looking assumptions;
- **forward-block**: the same forward-looking averages, but with the year-to-year patterns of real historical sequences (the app's "Historical sequences" toggle).

The app's default, **simulated**, starts from the iid assumptions and adds a user-set memory from year to year, the 10-year variance ratios VR(10). At the default ratios (0.9 for stocks, 1.5 for bonds) the equity it recommends in retirement falls between the two, closer to iid (§2g). Setting both ratios to 1 gives iid, so the app can also run that model. Its fixed 5-year steps can differ from the 1-year tables here by a grid step or two.

## Contents

- [Summary](#summary)
- [Applying this](#applying-this)
- [Key terms](#key-terms)
- [1. Model](#1-model)
- [2. Results under iid returns](#2-results-under-iid-returns)
- [3. Results under historical sequencing](#3-results-under-historical-sequencing-forward-block)
- [4. Real versus nominal bonds](#4-real-versus-nominal-bonds)
- [5. Comparison with ACO and ERN](#5-comparison-with-aco-and-ern)
- [6. Caveats](#6-caveats)
- [7. Code and reproduction](#7-code-and-reproduction)
- [References](#references)

---

## Summary

Default household: age 25 with nothing saved, $10k/yr contributions for 40 years, retirement at 65 for 30 years, withdrawing **4% of the balance at retirement** and the same real amount every year after, $20k a year of guaranteed income (CPP/OAS/DB), risk aversion γ = 4 and time preference β = 0.98. The median balance at retirement is about $1.04M.

1. **Before retirement, hold ~100% equity, in both models.** Withdrawals are a share of the balance, so a market fall while saving lowers income but cannot cause a shortfall. For the default household only a higher risk aversion (γ of 6 or more) lowers equity clearly before 65 (§2d); in the app's simulated model, strongly persistent stock returns do too (§2g). Saving much more ($50k a year), or retiring before guaranteed income starts (see [Applying this](#applying-this)), can bring it to about 75–80% in the last working years, mostly under iid.
2. **In retirement, the return model decides.** Under iid, equity drops to 30–40% at 65 and climbs back to 95–100% over 20–25 years (§2b). Under forward-block it dips to about 80% for a few years, and a constant 100% for life does as well within 0.3% of certainty-equivalent (CE) income (§3a). The app's simulated default, with mild memory, drops to about 45% (§2g).
3. **Under iid the drop at retirement is worth ~5% of CE income over the best constant weight; the shape after it is worth little.** A two-number allocation, 100% equity until 65 and 40% after, gets about 90% of that gain; at the app's defaults, 100% and then 55% gets about 85% (§2h). Within retirement alone, the glide beats the best constant weight by 0.6% (§2e).
4. **A higher withdrawal rate wants more equity, not less.** Under iid, equity at 65 is 20% for a 3% withdrawal, 30–35% for 4% and 60% for 5%, with shortfalls of 0.5%, 12% and 37% (§2f).
5. **Accepting spending cuts replaces bonds.** Letting withdrawals fall 15% and rise 20% lifts equity at 65 to 60–70% and cuts shortfall from 12% to 4–5%. With wide limits, 100% equity is best throughout, in both models (§2f).
6. **Forward-block prefers stocks because of long nominal bonds.** Their bad years came in long spells of inflation and war in which stocks also lost. In retirement at 4%, the best constant weight is 90% with historical bonds and 50% with the same bonds without their inflation losses (§4a).
7. **A real bond earns a place in retirement.** At a 1.50% real return, 0.3pp below the nominal bond, it lowers the best constant retirement weight to about 60% and adds 2.6–2.8% of CE at a 4% withdrawal, and 1.3–1.4% at 3% (§4c). Mixing real and nominal bonds limits the loss from guessing the regime wrong (§4d).
8. **If you don't know which model is right, 60–70% equity in retirement is the safe middle.** It costs at most 1.6% of CE in any regime tested, against up to 5.5% for 100% and 4.2% for 40% (§3d).

The app compares three allocations from the selected model's simulation: the optimized glide, the best two-number allocation (one weight while working, one in retirement) and the best constant weight. It recommends the simplest one that no more detailed one clearly beats (§1.5). Run iid and forward-block (`--compare-modes` in the CLI), or both settings of **Return model** under Simulation in the app: they agree on the saving years and disagree on retirement.

---

## Applying this

- **The sharp drop at 65 is a feature of the model, not a deadline.** The first withdrawal is set by the balance on one day, so the model sees no reason to de-risk before it and a strong one after it. Spreading the change over the five years before retirement costs under 1% of CE; over ten years, about 1.6%.
- **Leverage earns little.** Allowing up to 150% equity raised the default plan's CE by 1.6% under iid and 2.1% under forward-block ($825 and $1,050 a year), almost all of it from borrowing before age 60 at a 2% real cost. That ignores margin calls, rate changes and behaviour, and is close to the model's own uncertainty.
- **The lowest withdrawal rate the app accepts is 3%.** Below it the portfolio almost never runs out, every retirement allocation pays about the same income, and the "best" path is noise (§2f). If you plan to spend less than 3%, the allocation is a question about what you leave behind, not about your income.
- **Bequest weight (Python only; the web app fixes θ = 0).** A weight θ of 0.25 or 0.5 gives money left at the end some value (§1.4). With γ = 4 a large estate adds little utility: neither weight moved the default plan by more than one 5pp grid step at a 4% withdrawal, or at all at 3%.
- **Guaranteed-income start age.** A start age after retirement models a bridge until CPP/OAS/DB begins (§1.1). The withdrawal does not rise to fill the gap, so income is lower until it starts. Retiring at 60 for 35 years with $20k from 65 gives a CE of $34.9k, against $43.7k with the income from 60 and $31.0k with it from 70 (iid). Shortfall is 22% in all three. A later start also lowers stocks before retirement under iid, to 80% in the last five working years, because the first years then rest on the withdrawal alone. Under forward-block this plan stays at 100% until retirement.
- **The app's bonds are nominal.** Its bond asset is the forward assumptions' bond (simulated) or JST long government bonds (forward-block). Real-return bonds are research only (§4). If your bonds are mostly real-return bonds, see §4c: they support more bonds in retirement than the app's historical sequences show.

---

## Key terms

**Returns and simulation**

| Term | Meaning here |
| --- | --- |
| **Real return** | Return after inflation. All amounts in this note are real (today's) dollars. |
| **Geometric vs arithmetic return** | Geometric is the rate a balance actually compounds at; arithmetic is the simple average of yearly returns, higher by roughly σ²/2 for a volatile asset. Planning assumptions are quoted geometric; a Monte Carlo draws from the arithmetic mean (§1.3). |
| **Monte Carlo** | Simulating thousands of possible market paths and averaging the outcomes. |
| **iid** | Independent and identically distributed: each year's return is a fresh draw, unrelated to earlier years. |
| **Sequencing** | The order in which good and bad years arrive, such as crashes followed by recoveries, or inflation decades. iid removes it. _Sequence-of-returns risk_ is a retiree's exposure to it: an early crash does more damage than a later one. |
| **Timing** | Whether stocks' and bonds' bad years, and bad decades, arrive together. The yearly correlation measures it only on average; history's worst years lined up more often than that correlation implies (§3). |
| **Block bootstrap** | Simulating from history while keeping sequencing: paths are stitched from runs (blocks) of consecutive historical years. The _stationary_ version uses random block lengths with a set mean (here 10 years). |
| **Forward-block** | This note's historical-sequencing model: JST history rescaled to the forward-looking assumptions, then block-bootstrapped (§1.3). |
| **Variance ratio, VR(q)** | Variance of q-year cumulative returns ÷ (q × variance of one-year returns). It is 1 for iid returns. |
| **Mean reversion (VR < 1)** | Bad years tend to be followed by better ones, so multi-year outcomes spread _less_ than iid predicts. |
| **Persistence (VR > 1)** | Bad years tend to be followed by more bad years, so multi-year outcomes spread _more_ than iid predicts. |
| **AR(1), φ** | Each year's deviation from the mean is φ times last year's plus fresh noise. φ > 0 means persistence. Over long horizons VR approaches (1+φ)/(1−φ); at 10 years it is lower (about 1.7 at φ = 0.30). |

**Spending, welfare and the optimizer**

| Term | Meaning here |
| --- | --- |
| **Glide path** | The equity weight as a function of age. A **constant** weight holds one mix for life; the **best constant weight** is the single mix with the highest CE. |
| **Two-number allocation** | One equity weight for every working year and one for every retirement year (§2h). |
| **Bond tent** | A glide path that lowers equity around retirement and raises it afterwards, to protect early-retirement years against sequence risk. |
| **Withdrawal rate** | The first year's withdrawal as a share of the balance at retirement (4% by default). |
| **Maximum cut / raise** | How far later withdrawals may fall below or rise above the first year's, in real dollars. 0% / 0% is constant real dollars (§1.2). |
| **Guaranteed floor** | Guaranteed income (CPP/OAS/DB). Consumption falls to it when the portfolio runs out. |
| **SWR, success rate** | Safe withdrawal rate: the highest initial withdrawal, as a share of the starting balance, that a constant-dollar plan sustains in a given share of paths (the success rate). |
| **CRRA utility, γ** | A dollar matters more when consumption is low, and a given _percentage_ gamble is disliked equally at any income level. γ sets how strongly: 4 is the base case, ~1–10 the plausible range. |
| **β** | Time preference: each later year's utility is weighted by β per year (0.98). |
| **Certainty-equivalent (CE) income** | The guaranteed constant annual consumption the household would value the same as the risky plan. It usually sits below average spending because bad outcomes hurt more than good ones help; §1.1 gives the exception. It is the headline welfare measure. |
| **Median / bad-case income** | Each simulated retirement's average yearly income: the middle simulation, and the one with only 5% below it. |
| **Income shortfall** | The share of simulated retirements with at least one year in which the portfolio could not pay the planned withdrawal ("depletion" in the code). |
| **Regret** | The CE a choice loses against the best choice for a given scenario. _Maximum regret_ is the worst such loss across scenarios. |

**Bonds, data and sources**

| Term | Meaning here |
| --- | --- |
| **Duration** | A bond's price sensitivity to yield changes, in years. A 10-year bond (~7–10) swings with rates; a short bond (~2–3) barely does. |
| **Carry** | The income a bond earns from its starting yield, before any price change. |
| **Term premium** | The extra expected return long bonds earn over short ones for bearing rate risk. |
| **Bond sleeve** | The non-equity part of the portfolio; §4d mixes real and nominal bonds in it. |
| **Simulated real bond** | §4's first version of a real-return bond: a simulated series with a chosen real return, 5.5% volatility, a 0.30 correlation with stocks, a 0.65 correlation with nominal bonds before inflation, and mild persistence (§4c). |
| **Real-bond proxy** | §4's second version: the historical JST bond without its inflation losses, rescaled to a chosen return and volatility. It keeps history's timing against stocks (§4a). |
| **TIPS / RRB** | Inflation-linked government bonds: US Treasury Inflation-Protected Securities and Canadian Real Return Bonds. VTIP is a US short-TIPS ETF. |
| **JST** | The [Jordà–Schularick–Taylor Macrohistory database](https://www.macrohistory.net/database/) (R6): annual returns for 16 countries with both stock and bond series, 1871–2020. |
| **ACO** | [Anarkulova, Cederburg & O'Doherty](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4590406), whose block-bootstrap study recommends 100% equity for life (§5). |
| **ERN, CAPE** | [Early Retirement Now](https://earlyretirementnow.com/2017/09/20/the-ultimate-guide-to-safe-withdrawal-rates-part-20-more-thoughts-on-equity-glidepaths/), a blog series on safe withdrawal rates (§5). CAPE is the cyclically adjusted price/earnings ratio, a valuation signal. |

---

## 1. Model

**In brief.** A household saves, retires and spends a share of what it saved. Each year its portfolio is split between one equity asset and one bond asset at that age's equity weight. The optimizer picks the weights that maximize the expected utility of retirement consumption. All amounts are real dollars.

### 1.1 Household and phases

- **Accumulation:** the starting balance plus fixed real contributions, made mid-year. Consumption while working does not depend on the allocation, so the accumulation allocation matters only through the balance it hands to retirement.
- **Retirement:** a fixed horizon, with no mortality weighting. The portfolio pays a withdrawal mid-year on top of guaranteed income. Wealth left at the end is worth nothing unless a bequest weight is set (§1.4).
- **Guaranteed-income start age:** guaranteed income starts at retirement by default. A later start models a _pre-pension bridge_: the guaranteed income is 0 until it starts, and the withdrawal stays as the rule sets it. Bridge years are scored on that withdrawal, but on no less than $10,000, the lowest guaranteed income the app accepts (§1.6), or the guaranteed income itself if that is lower (possible only in Python). The engine needs some such minimum: without it, a portfolio that runs out before the pension starts scores close to −∞, and retiring at 55 with the pension from 70 (4%, historical sequences) gives a CE of about $20 a year. The shortfall is still counted, and median and bad-case income count only what is paid. If withdrawals are below $10,000, raising them during the bridge adds nothing to the score, and CE can exceed the median income: by 7% when saving $2,000 a year, retiring at 55 and receiving $10,000 from 70, and by more with a longer bridge.

### 1.2 Spending rule

The withdrawal is a share of the balance at retirement, then follows the **floor-and-ceiling** rule of the [Withdrawal strategies](../withdrawal-strategies/methodology.md) tool (the same function in both engines):

```
first        = withdrawal rate · balance at retirement
plannedₜ     = withdrawal rate · start-of-year balanceₜ,
               kept between (1 − max cut)·first and (1 + max raise)·first
withdrawalₜ  = min(plannedₜ, what the portfolio can afford)
consumptionₜ = guaranteed incomeₜ + withdrawalₜ    (during a bridge, scored as ≥ $10,000 or guaranteed income if lower)
```

- **Cut 0% / raise 0% (the default):** the first year's amount in constant real dollars until the money runs out, then guaranteed income only. This is the "4% rule".
- **Cut 15% / raise 20%:** the withdrawal-strategies tool's defaults, used in this note as the middle case.
- **Cut 90% / raise 200%:** the widest limits the app allows. Spending follows the current balance, so the portfolio in effect never runs out, and risk shows up as income that varies.

Two consequences:

- **No plan is over- or underfunded.** Saving more raises the withdrawal with the balance. The amount saved changes how guaranteed income compares with withdrawals, but not how often a given allocation runs short.
- **Saving years and retirement separate.** A loss before retirement lowers every later withdrawal by the same proportion; only losses after the first withdrawal can exhaust the portfolio.

An earlier version of this model had a fixed real spending target. A well-funded plan then had no best allocation, because every mix delivered the target.

### 1.3 Returns

**Capital-market curve.** The default curve (`CMA_CURVE` in Python) is the stock/bond blend the other tools use ([`allocations.ts`](../../src/utils/allocations.ts)): stocks 6.4% return / 12% volatility, bonds 3.8% / 5.5%, stock-bond correlation 0.3, 2.1% inflation. It lists nominal **geometric** returns and volatilities by equity weight, every 10 points. Monte Carlo draws need **arithmetic** means, so each point is converted with the exact lognormal relation

```
(1+A)² = [ (1+G)² + √((1+G)⁴ + 4(1+G)²σ²) ] / 2
```

then deflated to real (`(1+A)/(1+π) − 1`, volatility `σ/(1+π)`) and interpolated to any weight. Simulated compound growth then matches each mix's stated rate within ~1bp.

|                | Real geometric | Real arithmetic | Real volatility |
| -------------- | -------------- | --------------- | --------------- |
| 100% equity    | 4.21%          | 4.86%           | 11.8%           |
| 0% equity      | 1.67%          | 1.81%           | 5.4%            |
| Equity premium | 2.55pp         | 3.06pp          |                 |

The app applies the same conversion to stocks and bonds only and mixes their returns each year, which gives the same means and volatilities.

The curve's volatilities imply a stock/bond correlation of ≈0.30, the CMA's input. Because inflation is a constant 2.1%, iid bonds carry no inflation risk.

**Return modes.** All five share the cash flows, objective and optimizer; only the source of yearly returns differs:

| Mode | Sequencing | Return levels (mean, volatility) | Stock/bond timing |
| --- | --- | --- | --- |
| `iid-mc` (Python's default) | none (normal draws, each year independent) | forward curve | normal, at the correlation implicit in the curve's vols (≈0.30) |
| `simulated` (app only, its default) | set by VR(10) per asset (normal draws) | stocks and bonds from the CMA | normal, correlation 0.30 |
| `historical-iid` | none (history's years drawn one at a time) | raw history | history's: stock and bond from the same year |
| `historical-block` | stationary block bootstrap | raw history | history's: stock and bond from the same year |
| `forward-block` (scenario) | stationary block bootstrap | history rescaled to the forward 0%- and 100%-equity endpoints | history's (correlation ≈0.29 pooled) |

- **Simulated memory:** the generator of the [SWR tool](../swr/methodology.md#3-simulated-model-vr10--ar1). Each asset follows an AR(1) process whose persistence comes from its VR(10), with the one-year volatility unchanged. The inputs accept 0.5–3. At 1 and 1 it is `iid-mc`.
- **History:** JST R6 real stock and long-government-bond returns (16 countries, 1871–2020), deflated by each country's CPI.
- **Datasets:** `pooled` (default) strings together each country's own sequence, so a block is consecutive years of one country: the sequence risk a single-country investor actually lived. `world` averages countries within each year. Pooled runs accept country and year exclusions. Blocks never cross countries or data gaps; at the end of a country's run they wrap to its first year.
- **Stationary block bootstrap:** each simulated year continues the current historical run with probability `1 − 1/L` or jumps to a random year with probability `1/L`, so blocks average `L` years (default 10, an annual analogue of ACO's 120 months). Figure 2 in §3 shows one path.
- **Rescaling** (forward-block) gives each asset's series the forward mean and volatility. It keeps the year-to-year pattern, the stock/bond correlation and which years were bad for both, so any difference from iid comes from timing, persistence and extreme years, not from history's higher returns. Only the endpoints (100% stocks, 100% bonds) are matched to the curve; mixes in between follow the historical correlation (≈0.29), close to the curve's 0.30.
- **Leverage:** above 100% equity the return is `w·stock − (w−1)·real borrowing cost`; a wipeout is ruin.

The historical modes are annual sequencing checks, not an ACO replication (ACO bootstraps a monthly four-asset panel, with mortality-weighted horizons and terminal wealth in the objective).

### 1.4 Objective and optimizer

- **Objective:** maximize expected Σ βᵗ·u(consumptionₜ) + θ·u(W_T + k) over retirement, with CRRA utility `u(c) = c^(1−γ)/(1−γ)` (log at γ = 1). The optional bequest term values final wealth W_T with the same γ, offset by k (default $60,000, so a zero estate is finite) and undiscounted. θ = 0 by default (no bequest). CE income converts the consumption part back into dollars; with θ > 0 a **welfare CE** also includes the bequest term, measured against an empty estate.
- **Why not average income?** The average is dominated by the best markets and mostly rewards more stocks. CE income also counts how low income falls and how much it varies.
- **Decision variable:** the equity weight for each step, a run of years held at one weight: 1 year in §2a–§2e and §3a; 5 years in the `research_history` sections (§2f, §3b–§4) and by default in the app, where the user can choose 1 to 5 years. Weights sit on a 5pp grid (10pp in §2a–§2e).
- **Coordinate ascent:** starting from the best constant weight, the optimizer tries every weight for one step with the others fixed, keeps the best, and cycles through the steps until nothing moves (at most 10–12 passes in Python, 6 in the app). No shape is imposed. The result is a coordinate-wise optimum, not a guaranteed global one.
- **Common random numbers:** all candidates are scored on the same simulated paths, so differences between them are not sampling noise.

Grids and step lengths differ between sections, so equity levels from §2b (10pp, 1-year) and from §2f or §3b (5pp, 5-year) can differ by a grid step or two.

### 1.5 Evaluation and the product recommendation

Three independent sets of simulated paths keep the comparison honest: the glide is fitted on an **optimization sample**, the best constant weight and, in the app, the best two-number allocation are picked on a **selection sample**, and all are scored on an **evaluation sample**. Every CE and shortfall figure in this note is out of sample in this sense.

**Simplicity rule (web app).** From simplest to most detailed, the app has the constant weight, the two-number allocation and the glide. It recommends the simplest one that no more detailed one beats by more than 1% on CE income or by more than 2 points on shortfall (`SIMPLICITY_*` in [`recommendation.ts`](../../src/utils/glide-path/recommendation.ts)). With a bequest weight (direct engine calls only; the app fixes θ = 0), the gate still compares spending CE, not welfare CE, which swings widely on tiny differences when a plan is well funded.

The gate was checked on 96 plans: iid (both VR(10)s at 1) and forward-block; withdrawal rates of 3%, 3.5%, 4% and 5%; limits 0/0, 15/20 and 90/200; γ 3 and 6; guaranteed income $20k and $40k; two seeds each. In all of them guaranteed income starts at retirement. The figures below compare the glide with the constant weight; the last bullet adds the two-number allocation.

- **Historical sequences:** the glide's edge was at most 0.5%, so the constant weight is recommended every time.
- **iid, fixed withdrawals:** the edge was 0.3–5.2% (median 1.5%), so the glide usually beats the constant. With 15/20 limits the median edge was 0.2% (at most 3.9%), and with 90/200 at most 0.1%.
- **Noise:** changing the seed moved a plan's CE by up to 1.2%, but the glide's edge by at most 0.42 points, because both allocations share the same paths. 2 of the 96 results changed with the seed. Over six seeds (with γ 4 added), the standard deviation of a more detailed allocation's edge over the constant was at most 0.3 points of CE and 0.66 points of shortfall, so each limit is about three times the largest noise. In the 180 plans where every allocation stays under 15% shortfall, seeds changed the pick in 6; with a 1-point shortfall limit it was 15. The price is that the simpler pick can carry up to 2 points more shortfall.
- **Simulated defaults (VR(10) 0.9 / 1.5):** the same 48 plans gave an edge of 0.2–4.1% with fixed withdrawals (median 0.9%), up to 3.1% with 15/20 limits (median 0.0%) and none with 90/200. The glide clearly beats the constant in 16 of the 32 fixed-withdrawal runs. Seeds moved the edge by up to 0.6 points and changed 2 of the 48 results.
- **Long bridges are an exception.** A few paths that run out before guaranteed income starts then carry much of the score, so the glide can win under historical sequences too, with more noise. Saving $50k a year, retiring at 55 and receiving $40k from 70, its edge was 1.6–3.3% across four seeds.
- **Two numbers replace most glides.** Where the glide clearly beats the constant, the two-number allocation usually comes close enough to be recommended instead: in all 24 runs at the simulated defaults and all 38 under iid. Over six seeds it was 66 of 69 and 113 of 116. The glide led it by at most 1.1% of CE, and the few glides still picked just pass the 1% limit. These counts include 5% withdrawals, where shortfall is above 15% and the app states no preference. With three allocations to choose from, seeds changed 2 of 48 picks at the simulated defaults and 1 of 96 in the iid and forward-block grid.

The Python CLI has no simplicity rule or two-number allocation; it flags the constant weight when its CE beats the glide's by more than 5%. Both always report the raw optimized glide.

**Ties.** Weights that score exactly or almost exactly the same go to the middle of the tied range, for the optimizer's starting weight and for the best constant weight; a first-wins rule would report 0% equity, a corner the objective did not choose.

**What the app reports.** For each allocation: CE income, median and bad-case income, shortfall, the median money left at the end, and the median balance at retirement with the first-year withdrawal it pays. When two or all three of the searches end on the same schedule (common with wide spending limits or high withdrawal rates), the app shows it once, under its simplest name. When the preferred allocation has a shortfall of 15% or more, the app states no preference and shows them all. When CE income is far below the median, a note says what pulls it down: paths that run out (common with large portfolios), or the years before guaranteed income starts. A "Test another simulation sample" button reruns the same plan on fresh paths to show how much of the result is Monte Carlo noise.

### 1.6 Scope limits

- **Guaranteed income is required.** Without it, a depleted year drives consumption to ~$0, where CRRA utility plunges toward −∞ and a handful of ruined paths decide the comparison. Raising the floor would invent income; scoring only surviving paths would make every γ agree. The app therefore requires ≥ $10,000 of guaranteed income; Python accepts less and prints a warning: its schedule, the saving years included, then changes with the random seed, and the comparison with a constant weight is inconclusive. A bridge is handled by the minimum in §1.1.
- **Large portfolios lean on the same tail.** With guaranteed income small next to the withdrawal, running out is a large percentage loss, and the few paths where it happens dominate CE.
- **Undetermined allocation.** With no savings and no contributions there is nothing to withdraw, so every allocation ties. Both engines reject this input.
- **Final retirement step.** With no bequest weight, the last step's allocation barely matters (the last year with 1-year steps, the last five years at the app's default). It is reported (the `end` column) but left out of the retirement slope and the tent whenever at least two earlier retirement steps exist; read it loosely.

---

## 2. Results under iid returns

**In brief.** With independent yearly returns, the best path is 100% equity until retirement. A household with fixed real withdrawals then drops to 30–40% equity and climbs back. How deep the drop goes depends on the withdrawal rate, and above all on how far spending may be cut: with wide limits there is no drop.

`python3 -m analysis.glide_path.research` runs a per-age glide (1-year steps) on a 10pp grid with 8,000 optimization paths, scored on 60,000 independent paths.

**Reading the glide tables.** Columns are equity %:

- `start`, `acc. avg`, `pre-ret`, `@ret`: equity at the first age, the accumulation average, the year before retirement, and the retirement year;
- `tent (age)`: the lowest equity within 15 years either side of retirement, and the age where it occurs (the same rule the app and CLI use; ties go to the retirement side);
- `end`: final-year equity (read loosely, §1.6);
- `BEFORE` / `AFTER`: the slope of the accumulation and retirement segments;
- `CE income`, and `Shortfall`.

Spending rules are named by their limits: **constant $** is 0/0, **15/20** a maximum 15% cut and 20% raise, **90/200** the widest limits.

### 2a. Safe-withdrawal-rate check

First, the familiar SWR framing: retirement only, constant dollar, the highest initial withdrawal rate with 90% success. Columns give that SWR for the best constant weight (in brackets), for 100% equity, and for a retirement glide rising from 60% to 100%.

| Horizon | Best constant (w\*) | 100% equity | Rising 60→100 |
| ------- | ------------------- | ----------- | ------------- |
| 30y     | **3.89%** (60%)     | 3.74%       | 3.90%         |
| 40y     | **3.23%** (70%)     | 3.14%       | 3.25%         |
| 50y     | **2.85%** (70%)     | 2.79%       | 2.88%         |

The SWR-maximizing weight is 60–70%, and the curve is flat near the top (100% equity costs 0.06–0.15pp). A rising glide only ties the best constant weight, within 0.03pp: **no SWR premium under iid**. ERN's rising-glide effect needs valuation signals or mean reversion, which iid excludes.

The SWR counts only whether the money lasts. CE income also counts how early it runs out, which favours less equity at a given rate: at 4% for 30 years, the best constant retirement weight is 40% (§3b).

### 2b. Retirement-horizon sweep (40-year accumulation)

The default household (retiring at 65) with retirements of 30, 40 and 50 years, under each spending rule.

| Spending | Ret. horizon | start | acc. avg | pre-ret | @ret | tent (age) | end | BEFORE | AFTER | CE income | Shortfall |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| constant $ | 30y | 100 | 100 | 100 | 40 | 30 (@66) | 90 | Flat | Rising | $52,309 | 12.1% |
| constant $ | 40y | 100 | 100 | 100 | 60 | 50 (@66) | 100 | Flat | Rising | $44,704 | 28.9% |
| constant $ | 50y | 100 | 100 | 100 | 70 | 70 (@65) | 100 | Flat | Rising | $40,064 | 37.0% |
| 15/20 | 30y | 100 | 100 | 100 | 70 | 60 (@66) | 100 | Flat | Rising | $53,383 | 4.5% |
| 15/20 | 40y | 100 | 100 | 100 | 60 | 60 (@65) | 50 | Flat | Rising | $49,188 | 15.6% |
| 15/20 | 50y | 100 | 100 | 100 | 80 | 60 (@69) | 100 | Flat | Rising | $44,560 | 26.2% |
| 90/200 | 30y | 100 | 100 | 100 | 100 | 100 (@65) | 100 | Flat | Flat | $52,428 | 0.0% |
| 90/200 | 40y | 100 | 100 | 100 | 100 | 100 (@65) | 100 | Flat | Flat | $51,705 | 0.0% |
| 90/200 | 50y | 100 | 100 | 100 | 100 | 100 (@65) | 100 | Flat | Flat | $51,095 | 0.0% |

- **Every rule saves at 100% equity** and changes only at retirement.
- **Constant dollar → a sharp drop, then a climb.** Equity falls to 30% at 30 years, 50% at 40 and 70% at 50. A longer retirement at the same 4% needs more growth, so it holds more equity and still runs short more often (12%, 29%, 37%). A 40- or 50-year retirement calls for a lower rate as well as more equity (§2a).
- **15/20 limits → a shallower drop,** to 60–80%, with about 40–70% of the constant-dollar shortfall.
- **Widest limits → 100% throughout.** Shortfall is 0%; the cost is income that moves with the market.

### 2c. Accumulation-horizon sweep (30-year retirement)

Start age stays 25; the retirement age moves to 45, 55 or 65, so the household saves for 20, 30 or 40 years. At 90/200 every row is 100% throughout.

| Spending | Accum. years | start | acc. avg | pre-ret | @ret | tent (age) | end | BEFORE | AFTER | CE income | Shortfall |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| constant $ | 20y | 100 | 100 | 100 | 30 | 30 (@45) | 100 | Flat | Rising | $32,021 | 12.2% |
| constant $ | 30y | 100 | 100 | 100 | 30 | 30 (@55) | 100 | Flat | Rising | $41,241 | 12.1% |
| constant $ | 40y | 100 | 100 | 100 | 40 | 30 (@66) | 90 | Flat | Rising | $52,309 | 12.1% |
| 15/20 | 20y | 100 | 100 | 100 | 100 | 90 (@51) | 100 | Flat | Flat | $32,157 | 6.7% |
| 15/20 | 30y | 100 | 100 | 100 | 80 | 70 (@57) | 100 | Flat | Rising | $41,518 | 5.4% |
| 15/20 | 40y | 100 | 100 | 100 | 70 | 60 (@66) | 100 | Flat | Rising | $53,383 | 4.5% |

How long you save changes the income, not the constant-dollar path or its 12% shortfall. With 15/20 limits a smaller portfolio holds more equity: guaranteed income is then most of the total, so a 15% cut in withdrawals is a small cut in income.

### 2d. Risk aversion (40y + 30y)

| Spending   | γ   | start | acc. avg | pre-ret | @ret | tent (age) | end | BEFORE  | AFTER   |
| ---------- | --- | ----- | -------- | ------- | ---- | ---------- | --- | ------- | ------- |
| constant $ | 2   | 100   | 100      | 100     | 40   | 30 (@66)   | 100 | Flat    | Rising  |
| constant $ | 4   | 100   | 100      | 100     | 40   | 30 (@66)   | 90  | Flat    | Rising  |
| constant $ | 8   | 100   | 89       | 70      | 40   | 30 (@66)   | 100 | Falling | Rising  |
| 90/200     | 8   | 100   | 92       | 70      | 80   | 70 (@66)   | 90  | Falling | Falling |

At 90/200, γ = 2 and 4 hold 100% throughout.

- **γ does not move the constant-dollar path in retirement.** Once the first withdrawal is set, a retirement year pays either that amount or guaranteed income alone. Utility then depends on how many years are spent at the floor, and every γ wants fewer of them.
- **γ moves the saving years,** because the size of the balance at retirement is a gamble on income itself. With 5-year steps, equity in the five years before retirement is 100% at γ = 4, 90–95% at 5, 80% at 6, 70–75% at 7 and 65–70% at 8, and it starts to fall at about 45 for γ = 8.
- **It moves the best constant weight even more:** 100% at γ = 1 and 2, 90% at 4 and 50% at 8, since one weight has to serve both phases.
- **Between γ = 1 and 4 the choice is worth nothing:** scored under any one γ, their optimized glides differ by at most $13 a year. Using the γ = 8 glide costs $822 at γ = 4 and $3,630 at γ = 1 (`research_history --sections gamma`).

### 2e. Is the glide shape worth anything? (out of sample)

CE income ($/yr) on the evaluation sample. `best constant` is picked on the separate selection sample (§1.5).

| Spending   | Ret. horizon | optimum | 100% equity | best constant (w\*) | glide vs best constant |
| ---------- | ------------ | ------- | ----------- | ------------------- | ---------------------- |
| constant $ | 30y          | $52,222 | $49,606     | $49,662 (90%)       | **+$2,560** (5.2%)     |
| constant $ | 40y          | $44,626 | $43,676     | $43,676 (100%)      | **+$950** (2.2%)       |
| constant $ | 50y          | $39,979 | $39,752     | $39,752 (100%)      | **+$227** (0.6%)       |
| 15/20      | 30y          | $53,312 | $52,620     | $52,620 (100%)      | **+$692** (1.3%)       |
| 15/20      | 40y          | $49,088 | $47,945     | $47,945 (100%)      | **+$1,143** (2.4%)     |
| 15/20      | 50y          | $44,447 | $43,951     | $43,951 (100%)      | **+$496** (1.1%)       |
| 90/200     | any          | —       | —           | 100%                | $0                     |

- **The value is in the switch at retirement, not in the shape after it.** One lifetime weight has to compromise between saving years that want 100% and retirement years that want about 40%. Holding 100% until 65 and a constant weight after it gives:

  | Retirement weight | CE income | Shortfall |
  | ----------------- | --------- | --------- |
  | 30%               | $51,697   | 16.0%     |
  | 40%               | $51,980   | 13.6%     |
  | 50%               | $51,924   | 12.6%     |
  | 60%               | $51,698   | 12.1%     |
  | optimized glide   | $52,206   | 12.4%     |

  The best of these gets 91% of the glide's gain over a constant 90% ($49,667), and anything from 30% to 60% is within 1% of the glide.

- **Within retirement, shape is worth little.** For a household that has already retired, the glide beats the best constant weight by 0.6% ($316; §3b). This matches [Estrada's](https://doi.org/10.3905/jpm.2014.40.4.052) "glidepath illusion": in his historical tests, lifecycle glide paths do no better than a well-chosen fixed mix.

### 2f. Withdrawal rate, spending limits and guaranteed income

`research_history --sections withdrawal` (default household, 5-year steps). `Path` is the equity weight in each five-year step from 65; it is 100% before 65 in every row.

**Withdrawal rate (constant dollars, iid).**

| Rate | Path from 65            | Best constant | CE income | Glide's edge   | Shortfall |
| ---- | ----------------------- | ------------- | --------- | -------------- | --------- |
| 2%   | 45/20/100/100/100/100   | 100%          | $38,941   | +$12 (0.0%)    | 0.0%      |
| 2.5% | 10/30/20/50/80/20       | 100%          | $43,162   | +$110 (0.3%)   | 0.0%      |
| 3%   | 20/20/30/40/40/100      | 100%          | $47,267   | +$554 (1.2%)   | 0.5%      |
| 3.5% | 30/30/40/55/70/95       | 100%          | $50,878   | +$1,676 (3.4%) | 3.4%      |
| 4%   | 30/40/50/70/95/100      | 90%           | $52,269   | +$2,574 (5.2%) | 12.3%     |
| 4.5% | 45/60/70/100/100/100    | 80%           | $49,869   | +$1,844 (3.8%) | 24.2%     |
| 5%   | 60/75/90/100/100/100    | 90%           | $45,442   | +$859 (1.9%)   | 36.9%     |
| 6%   | 100/100/100/100/100/100 | 100%          | $37,686   | $0             | 56.0%     |

- **A higher rate wants more equity in retirement.** At 3% almost any mix lasts, so bonds are enough. At 6% only strong markets can fund the plan.
- **CE peaks at about 4%.** Below it the household leaves money unspent; above it the years at guaranteed income alone cost more than the extra spending adds.
- **Why the app stops at 3%.** Below it the portfolio almost never runs out, so the allocation in retirement hardly changes income: the glide's edge is 0.0–0.3% and the path jumps around (10/30/20/50/80/20 at 2.5%).

**Spending limits (4%, iid).**

| Max cut / raise | Path from 65 | Best constant | CE income | Glide's edge | Shortfall |
| --- | --- | --- | --- | --- | --- |
| 0% / 0% | 30/40/50/70/95/100 | 90% | $52,269 | +$2,574 (5.2%) | 12.3% |
| 15% / 0% | 50/55/65/85/95/100 | 100% | $52,278 | +$1,139 (2.2%) | 3.5% |
| 15% / 20% | 70/70/80/100/100/100 | 100% | $53,335 | +$704 (1.3%) | 4.5% |
| 30% / 20% | 85/95/100/100/100/100 | 100% | $52,879 | +$66 (0.1%) | 2.1% |
| 90% / 200% | 100/100/100/100/100/100 | 100% | $52,406 | $0 | 0.0% |

- **The cut limit removes the shortfall; the raise adds the income.** Each lifts equity at 65 by 20 points. With a 15% cut the household absorbs part of a bad market in its spending, so the portfolio no longer has to. With a 20% raise it also gains from good markets, which is where nearly all of the CE gain comes from.
- **Flexibility changes the mix more than the welfare.** CE is within 2% across the table: fewer shortfalls are paid for with more frequent cuts.

**Guaranteed income (4%, constant dollars, iid).**

| Guaranteed income | Path from 65        | Best constant | CE income | Glide's edge   |
| ----------------- | ------------------- | ------------- | --------- | -------------- |
| $10,000           | 30/40/55/65/100/100 | 60%           | $36,017   | +$2,334 (6.9%) |
| $20,000           | 30/40/50/70/95/100  | 90%           | $52,269   | +$2,574 (5.2%) |
| $40,000           | 30/40/55/65/100/100 | 100%          | $76,331   | +$1,450 (1.9%) |

Guaranteed income barely moves the path, for the reason in §2d: in retirement the goal is fewer depleted years at any floor. It moves the best constant weight a lot, because more guaranteed income makes the gamble on the balance at retirement easier to bear.

**Under forward-block** the same sweeps give a best constant weight of 100% in every row, and the glide's edge is at most $169 (0.5%).

### 2g. Adding memory: VR(10)

The app's simulated model for the default household (5-year steps, 20,000 optimization paths, average of three seeds). `Path` is the equity weight in each five-year step from 65; it is 100% before 65 in every row.

| VR(10) stocks / bonds | Path from 65 | Best constant | CE income | Glide's edge | Shortfall |
| --- | --- | --- | --- | --- | --- |
| 1 / 1 (iid) | 35/40/55/65/85/100 | 90–95% | $52,408 | +$2,552 (5.1%) | 12.2% |
| 0.9 / 1 | 35/45/55/70/95/100 | 95–100% | $53,115 | +$2,289 (4.5%) | 10.8% |
| 1 / 1.5 | 40/50/65/80/100/100 | 95% | $51,751 | +$1,932 (3.9%) | 12.9% |
| **0.9 / 1.5 (app default)** | 45/55/65/85/95/100 | 100% | $52,519 | +$1,688 (3.3%) | 11.5% |
| 0.91 / 2.66 (history's) | 60/75/85/100/100/100 | 100% | $51,635 | +$913 (1.8%) | 11.9% |
| 0.7 / 1.5 | 50/65/80/95/100/100 | 100% | $54,248 | +$1,068 (2.0%) | 8.6% |
| 1.3 / 1.5 | 35/45/55/70/90/95 | 80–85% | $49,848 | +$2,347 (4.9%) | 16.1% |
| forward-block, for comparison | 75/90/100/100/100/100 | 100% | $51,159 | +$109 (0.2%) | 10.7% |

- **Bond persistence shrinks the drop at 65.** It makes long bond losses likelier, so bonds protect a retiree less. It costs only about 1% of CE: the persistence is mild, and the path holds more stocks in response.
- **Stock mean reversion raises income as well as equity.** While saving, it narrows the range of balances at retirement, which raises CE. In retirement, it makes early losses easier to recover from, which lowers shortfall and raises CE further. Persistent stock returns do the opposite.
- **History's ratios alone do not reproduce forward-block.** They close 60–70% of the gap to it in equity at 65 and in the glide's edge. The rest is likely what a normal AR(1) leaves out: bad years that stocks and bonds share, and extreme years (§3b). Memory longer than an AR(1)'s may also play a part; this note does not test it.
- **The other levers work as in §2d and §2f.** At the app's defaults, equity at 65 is 35–40% for a 3% withdrawal and 65–70% for 5%, with shortfalls of 0.7% and 35%; 15/20 limits lift it to 70–75% and cut shortfall to 4.3%. Before retirement, γ of 6 or more lowers equity for the default household (90% in the last five working years at 6, 75% at 8), and so do strongly persistent stocks (80% at a stock VR(10) of 2).

### 2h. The two-number allocation

One equity weight for every working year and one for every retirement year, from the app's engine (5-year steps for the glide, 20,000 optimization paths, average of three seeds; the simulated defaults unless the row says otherwise). `Two numbers` are the weights before and after retirement.

| Plan | Two numbers | CE over best constant | Glide's CE over two numbers | Shortfall: glide / two / constant |
| --- | --- | --- | --- | --- |
| **App default** | 100 / 55–60 | +2.8% | +0.5% | 11.5% / 12.1% / 12.1% |
| Both VR(10)s at 1 (iid) | 100 / 40–45 | +4.7% | +0.4% | 12.2% / 13.0% / 12.9% |
| 3% withdrawal | 100 / 35–45 | +0.7% | +0.0% | 0.7% / 0.8% / 2.3% |
| 5% withdrawal | 100 / 85 | +0.5% | +0.6% | 34.9% / 34.6% / 32.6% |
| 15/20 limits | 100 / 80 | +0.5% | +0.2% | 4.3% / 4.5% / 5.6% |
| 90/200 limits | 100 / 100 | $0 | $0 | 0.0% / 0.0% / 0.0% |
| γ = 8 | 95–100 / 55 | +0.5% | +1.0% | 11.6% / 12.3% / 11.9% |
| $10k guaranteed income | 100 / 55 | +4.1% | +1.2% | 11.5% / 12.3% / 11.4% |
| $40k guaranteed income | 100 / 55–60 | +1.0% | +0.2% | 11.5% / 12.1% / 12.1% |
| Saving $50k a year | 100 / 55 | +1.2% | +2.3% | 11.5% / 12.3% / 11.9% |
| forward-block | 100 / 90 | +0.1% | +0.1% | 10.7% / 11.1% / 10.8% |

- **At the defaults, two weights get most of the glide's CE gain** (85%), but none of its lower shortfall. About as many portfolios run out as with 100% stocks, only later: the ones that do miss 4.3 years of withdrawals on average, against 5.9. With γ = 8, a 5% withdrawal, $50k a year saved or historical sequences, two weights get less than half of the CE gain.
- **What the glide adds is mostly the climb.** Holding more stocks later in retirement leaves fewer portfolios running out. Scored on fixed paths over 12 seeds, against 100% to 65 and 55% after, the climb alone adds 0.4% of CE and cuts shortfall by 1.1 points. Starting at 45% instead of 55% for the first five years adds 0.1% of CE and raises shortfall by 0.2 points. Together they add 0.5% and cut shortfall by about 0.9 points (0.6 in the table's three seeds).
- **At the defaults two numbers are enough.** With the app's 5,000 optimization paths, the glide's shortfall lead was 0.2–1.5 points over five seeds, below the 2-point limit, so two numbers are recommended.
- **The glide earns its detail when withdrawals are large next to guaranteed income,** as in the $50k-a-year and $10k-guaranteed rows. Running out then means a bigger fall in income, so the glide's lower shortfall is worth more. With $50k a year saved it also lowers equity to about 90% in the last working years, but that adds almost nothing (0.01% of CE).
- **How the pair is found.** The search starts at the best constant weight and improves one weight at a time on the selection sample. In 31 test plans, including leverage, historical sequences and late guaranteed income, it found the same pair as trying every combination.

---

## 3. Results under historical sequencing (forward-block)

**In brief.** History has three features iid drops: long nominal bonds had many of their worst years at the same time as stocks (**timing**); their bad years came in runs (**persistence**); and some years were extreme (**extreme years**). At a 4% withdrawal, timing and extreme years barely matter one year at a time; runs of bad bond years matter more. Together, as long spells of inflation and war in which both assets lost, they lift the best constant weight for a retiree from 40–45% equity to 90%. Before retirement both models already hold 100%, so over a whole life the optimum becomes ~100% equity throughout.

### What history adds to iid

Forward-block replays JST single-country sequences, rescaled to iid's forward return levels, with stocks and bonds from the same country and year. iid already matches history's average stock/bond correlation (0.30 against 0.29). Three features differ:

1. **Timing: bonds' bad years came with stocks'.** 37% of the bond's worst 10% of years were also among stocks' worst 10%. Unrelated assets would give 10%, and a normal pair with the same 0.29 correlation 21%. 70 of these 81 years fall in four decades: the 1910s, 1920s, 1940s and 1970s, the world wars and the great inflations. Over decades the link is tighter: the two assets' 10-year returns correlate 0.42, against 0.29 year to year.
2. **Persistence: bad years came in runs.** Measured by the **variance ratio** (how widely q-year returns spread compared with independent years). Long bonds: VR(10y) ≈ 2.7, so bad years cluster into bad decades and the 10-year spread is about 1.6× the iid spread. Over the full sample two-thirds of this comes from inflation; after 1950, about half comes from the interest-rate cycle (§4b). Equities lean slightly the other way, toward mean reversion: VR(10y) ≈ 0.91, a 10-year spread about 0.95× the iid spread, a modest effect.
3. **Extreme years: some years moved far more than a normal distribution allows.** Rescaled bonds have a long left tail from hyperinflations (worst year −8.6 s.d.); rescaled equity is right-skewed. On their own, extreme years matter little at a 4% withdrawal (§3b).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="img/variance-ratio-dark.svg">
  <img alt="Two panels of cumulative real return against years held, in units of one-year standard deviation. Left, equities: the ±1 s.d. band (VR(10y) ≈ 0.91) runs just inside the dashed iid ±√years band. Right, long bonds: the band (VR(10y) ≈ 2.66) fans out well beyond the iid band, to about 1.6 times its width at 10 years. Thin grey lines are 40 actual 10-year historical windows." src="img/variance-ratio-light.svg">
</picture>

_Figure 1. Persistence (feature 2). The coloured band is ±1 standard deviation of the cumulative real return after each number of years held, in units of the one-year standard deviation. The dashed band is the iid value, ±√years. VR < 1 pulls the band inside (mean reversion); VR > 1 pushes it outside (persistence). Thin lines are 40 random actual 10-year windows from the pooled history._

Why this matters: the bond leg is the part of a retirement plan meant to be safe. In history it failed when it was needed, and for years at a time, because its worst years and decades came in the same wars and inflations as stocks'. VR(10) measures each asset on its own, so it cannot show the overlap.

Each block is a run of consecutive real years, stocks and bonds together, so timing and persistence survive in full over a few years and partly over a decade (a 10-year window lies inside one 10-year-average block only ~40% of the time):

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="img/block-bootstrap-dark.svg">
  <img alt="One simulated 40-year sequence made of four historical blocks: Italy 2007–13, Sweden 1940–48, USA 1966–73 and Finland 1984–99, with the path of $1 of real equity growth underneath and dotted lines at block boundaries." src="img/block-bootstrap-light.svg">
</picture>

_Figure 2. One simulated 40-year path from the stationary block bootstrap. Within a block, years follow in historical order, for stocks and bonds together; at each boundary the path jumps to a random country and year. The engine applies this to the rescaled series._

### 3a. The drop at retirement shrinks and stops mattering

The product engine (`recommend_glide_path`, forward-block), 1-year steps, 5pp grid, 15,000 paths, γ = 4, 40-year accumulation. Columns as in §2:

| Spending | Ret. horizon | start | acc. avg | pre-ret | @ret | tent (age) | end | CE income | Shortfall | Edge over constant 100% |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| constant $ | 30y | 100 | 100 | 100 | 85 | 60 (@66) | 100 | $51,097 | 10.7% | +$70 |
| constant $ | 40y | 100 | 100 | 100 | 85 | 70 (@66) | 95 | $45,621 | 22.1% | +$64 |
| constant $ | 50y | 100 | 100 | 100 | 95 | 85 (@66) | 100 | $41,534 | 31.4% | +$19 |
| 15/20 | 30y | 100 | 100 | 100 | 100 | 85 (@66) | 100 | $53,572 | 5.4% | −$9 |
| 15/20 | 40y | 100 | 100 | 100 | 95 | 75 (@66) | 100 | $49,661 | 12.8% | +$1 |
| 15/20 | 50y | 100 | 100 | 100 | 100 | 80 (@66) | 100 | $45,955 | 20.6% | +$7 |
| 90/200 | 30y | 100 | 100 | 100 | 100 | 100 (@65) | 100 | $53,766 | 0.0% | $0 |

The best constant weight is 100% in every row. With fixed withdrawals the glide still dips just after retirement, but at 30 years it is back at 80% by age 68, and the dip is worth at most $70 a year (0.1%). Compared with iid, constant-dollar CE is 2% lower at 30 years and 2–4% higher at 40 and 50. This reproduces ACO's flat 100% on our own capital-market assumptions.

### 3b. What drives the flip

**Measured on retirement only.** Over a whole life the best constant weight is 85–100% in every cell below except raw historical-iid pooled (65%), because the saving years want stocks whatever bonds do. That hides what the bonds change. From here to §4 the household has therefore already retired: age 65, $1M, $40,000 in the first year (4%), constant dollars, $20k guaranteed, 30 years, 5-year steps. A 3% withdrawal ($30,000) is the low-rate check.

`research_history --sections matrix blocks channels`; best constant weight per cell.

**Not pooling.** Best constant weight by dataset (CE in brackets):

| Return model                                            | pooled       | world         |
| ------------------------------------------------------- | ------------ | ------------- |
| forward-block (forward levels, historical sequencing)   | 90% ($53.2k) | 100% ($52.4k) |
| raw historical-block (historical levels and sequencing) | 70% ($43.5k) | 100% ($56.4k) |
| raw historical-iid (historical levels, no sequencing)   | 50% ($45.4k) | 55% ($56.8k)  |

iid-mc gives 40% ($55.4k). Sequencing raises the weight on either dataset, so pooling is not the driver. Dropping Germany, Japan and the two world-war decades (1914–23, 1939–48) leaves forward-block at 70%.

**Multi-year sequencing does most of it.** By mean block length, forward-block pooled: 1y → 50%, 3y → 70%, 5y → 80%, 10y → 90%, 20y and 40y → 95%. A 1-year mean block is nearly the same as drawing history's years one at a time (cell c below: 50%).

**Which feature.** Forward-block differs from iid in four ingredients at once: timing, bond persistence, equity persistence and extreme years. The stock/bond correlation is about the same in both (0.30 vs 0.29). The `channels` section switches the ingredients on one at a time, with each asset's forward mean and volatility held fixed:

- **Timing (worst together):** the share of the bond's worst 10% of years that were also stocks' worst 10%. Unrelated assets give 10% and normal returns at this correlation about 21% (the b cells' samples happen to give 24–25%); history gives 37%.
- **Persistence:** VR(10y), 1 whenever years are drawn independently of the year before.
- **Extreme years:** whether each year's size comes from history, extremes included, or from a normal distribution.

| Cell | Returns drawn | Timing (worst together) | Stock/bond corr. | Bond VR(10y) | Equity VR(10y) | Extreme years | Best constant, 4% | Best constant, 3% |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| a | Python's `iid-mc` engine: each mix's return drawn fresh every year from the curve's return and volatility for that mix | normal (≈21%) | 0.30 | 1 | 1 | no | 40% | 30% |
| b1 | A pool of 2,212 normal years (history's count), stock and bond drawn separately at the curve's correlation, then drawn one at a time like c | normal (25%) | 0.30 | 1 | 1 | no | 45% | 25% |
| b2 | As b1, at history's correlation | normal (24%) | 0.29 | 1 | 1 | no | 45% | 25% |
| c | History's years drawn one at a time at random, stock and bond from the same year | **history's (37%)** | 0.29 | 1 | 1 | **yes** | 50% | 40% |
| c1 | As c, but history's stock and bond years re-paired as in b2: extremes without the timing | normal (24%) | 0.29 | 1 | 1 | **yes** | 50% | 40% |
| c2 | As c, but each year resized to a normal draw: timing without the extremes | **history's (37%)** | 0.33 | 1 | 1 | no | 45% | 25% |
| d | Stocks in historical blocks, bond years shuffled | none (~10%) | ≈0 | 1 | **0.91** | yes | 45% | 35% |
| e | Bonds in historical blocks, stock years shuffled | none (~10%) | ≈0 | **2.66** | 1 | yes | 65% | 65% |
| f | Full forward-block: both assets in the same historical blocks | **history's (37%)** | 0.29 | **2.66** | **0.91** | yes | **90%** | **75%** |

- **a → b1: engine check.** b1 puts normal returns through the same machinery as cells c–f: two separate assets, a fixed pool of years drawn at random. It gives 45% against `iid-mc`'s 40%, one grid step apart (CE within 0.3%), so the machinery barely matters and later cells can be compared with b1.
- **b1 → b2: correlation.** The curve's correlation (0.30) is almost history's (0.29), so this step changes nothing.
- **c, c1, c2: one bad year at a time, history is little worse than iid.** With years drawn independently, history's timing alone (c2) changes nothing, and its extreme years (c1, c) add 5pp at 4% and 15pp at 3%. A single year in which both assets crash is survivable when the next year is a fresh draw.
- **d: equity persistence does not matter** (45%).
- **e: bond runs matter on their own.** Persistent bonds unrelated to stocks move the answer to 65%.
- **f: runs plus timing matter most.** When the runs keep their place in history, so that stocks lose in the same spells, the answer is 90%.

At a 3.5% withdrawal the cells fall in between (b2 35%, c 45%, e 65%, f 80%). §4a adds the same features to the bond alone, in a different order, and agrees.

### 3c. Era and country cuts

Each cut restricts the history before rescaling, so the return levels stay fixed and only history's patterns change. Timing (worst together) is the measure of §3b. VRs are on arithmetic returns (what the engine samples). Bills (short-term government paper) are shown for comparison. Best constant weights are for the retirement-only plan of §3b.

| History | Timing (worst together) | Stock/bond corr. | Bond VR(10y) | Equity VR(10y) | Bill VR(10y) | Best constant, 4% | Its CE gain over 100% | Best constant, 3% |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| full 1871–2020 | 37% | 0.29 | 2.66 | 0.91 | 3.29 | 90% | +0.1% | 75% |
| post-1950 | 26% | 0.24 | 2.21 | 0.91 | 4.97 | 75% | +0.7% | 65% |
| ex Germany + Japan | 37% | 0.34 | 2.54 | 0.94 | 3.63 | 90% | +0.1% | 70% |
| stable six¹ | 33% | 0.29 | 1.92 | 0.73 | 3.23 | 70% | +1.1% | 45% |
| 1990–2020 | **6%** | **0.06** | **0.58** | 0.69 | 3.85 | **35%** | +4.8% | 35% |

¹ USA, UK, Canada, Australia, Switzerland, Sweden. JST has no return data for Canada, so five countries contribute.

**Is the bond persistence more than chance?** Short samples bias VR below 1 even when years are independent, so each cut's bond VR(10y) is compared with the same returns shuffled 300–1,000 times (mean and 5th–95th percentile). Shuffling within each country treats the 16 countries as independent. Where the panel is balanced (post-1950, 1990–2020), shuffling by common year applies the same reordering of calendar years to every country, which keeps the countries moving together, so the range is realistic.

| History            | Bond VR(10y) | Shuffled within each country | Shuffled by common year |
| ------------------ | ------------ | ---------------------------- | ----------------------- |
| full 1871–2020     | 2.66         | 1.00 [0.87, 1.15]            | —                       |
| post-1950          | 2.21         | 0.94 [0.78, 1.09]            | 0.93 [0.65, 1.28]       |
| ex Germany + Japan | 2.54         | 0.99 [0.85, 1.13]            | —                       |
| stable six         | 1.92         | 0.96 [0.77, 1.19]            | —                       |
| 1990–2020          | 0.58         | 0.82 [0.61, 1.08]            | 0.79 [0.44, 1.35]       |

- **Not a German or Japanese artifact.** Dropping both leaves the timing (37% worst together), the bond persistence (2.54 vs 2.66) and the answer (90%) about the same. Dropping the world-war decades too lowers the answer to 70% (§3b), so wartime explains part of it.
- **Era-dependent for bonds.** In 1990–2020 bonds stopped falling in the same years as stocks (correlation 0.06; 6% of the bond's worst years were also stocks', below the 10% of unrelated assets) and bond persistence disappears too. The best retirement weight is then 35%, close to iid's 40%. That is one 31-year regime (about three independent decades), and it ends before the 2021–22 inflation shock. §4b explains why.
- **The 1990–2020 bond VR is consistent with independent years, not evidence of mean reversion.** 0.58 sits at the 2nd percentile of the within-country shuffle but only the ~23rd of the common-year shuffle, because the 16 countries' bond markets moved together. It is below 1 in all 16 countries (0.13–0.86) and in every nearby window (0.41–0.74 for 1980/1985/1995 starts or 2010/2015 ends), so the loss of persistence is robust; the reversion beyond iid is not. The full-history and post-1950 persistence (2.66, 2.21) lie far outside either shuffle's range.
- **Block sequencing matters only where there are bad runs.** Drawing the same years independently instead of in blocks (`--sections era-seq`) lowers the full-history answer from 90% to 50%, and leaves 1990–2020 at 40% either way (10pp grid).
- **Bills stay persistent in every era** (VR 3.2–5.0), through lagging inflation in the long samples and the policy-rate cycle in 1990–2020 (§4b). Short duration removes neither.

### 3d. Welfare regret across regimes (robustness check)

A weight's **regret** in a regime is that regime's best constant CE minus the weight's CE; **maximum regret** is the most it could cost if you don't know which regime is true. `research_history --sections regret`, retirement-only at 4%; cells in $/yr of CE income:

| Regime (forward-block unless noted) | best weight | 40% | 50% | 60% | 70% | 80% | 90% | 100% |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| full 1871–2020 | 90% | 2,252 | 1,428 | 799 | 355 | 85 | 0 | 79 |
| post-1950 | 75% | 1,153 | 547 | 192 | 26 | 18 | 126 | 351 |
| ex Germany + Japan | 90% | 1,753 | 1,087 | 594 | 258 | 59 | 0 | 75 |
| stable six | 70% | 1,100 | 446 | 103 | 0 | 63 | 264 | 573 |
| 1990–2020 | 35% | 6 | 162 | 462 | 873 | 1,385 | 2,003 | 2,719 |
| iid-mc | 40% | 0 | 79 | 375 | 875 | 1,514 | 2,262 | 3,039 |
| **max regret** |  | 2,252 | 1,428 | **799** | 875 | 1,514 | 2,262 | 3,039 |

- **In retirement, 60–70% is the safe middle.** It loses at most 1.6% of CE in any regime. 40% loses up to 4.2% (full history) and 100% up to 5.5% (iid).
- **At a 3% withdrawal the choice barely matters:** 60% loses at most $88 (0.2%), and even 100% at most $702 (1.4%).
- **Over the whole life, a constant 90–100% is safe.** With the default household, 100% loses at most $52 and 90% at most $752 (1.5%) in any of the six regimes; 80% loses up to $1,700 (3.3%). That is a statement about holding one weight for life. Under iid, switching at retirement still beats it by 5% (§2e).
- **The iid glide is a bet on its regime.** The iid-optimized retirement glide loses up to $2,070 (3.9%) against the best constant weight if the full history repeats.

This is a robustness check, not a product rule.

---

## 4. Real versus nominal bonds

§2 and §3 give the portfolio one safe asset, a long nominal government bond. Under historical sequencing it earns little place, even in retirement. This section asks why, and whether a real-return bond (one indexed to inflation, like US TIPS or Canadian Real Return Bonds) would do better.

The household is §3b's retiree ($1M at 65, 30 years, constant dollars, $20k guaranteed), at a **4%** and a **3%** withdrawal. Stocks keep their historical sequencing (forward-block). Each result is the **best constant equity weight**, the single mix with the highest CE income when held through retirement, and its CE gain over the historical nominal bond. With that bond the best weights are 90% (CE $53,243) and 75% ($49,178). At 3%, full payment every year is worth $50,000, so no bond can add more than $822.

**In short:**

- **Nominal bonds lose because of long spells in which stocks lost too,** mostly wars and inflations. Without the inflation losses the same bond would hold half the portfolio (§4a).
- **At a 1.50% real return, a real bond takes about 40% of the portfolio at a 4% withdrawal** and adds 2.6–2.8% of CE. At 3% it takes 65–75% and adds 1.3–1.4% (§4c).
- **It hardly matters which version of a real bond is tested:** one built from a simulation or one built from history's yields (§4c).
- **Mixing real and nominal bonds insures against not knowing the regime;** it is not a free gain (§4d).

### 4a. Why nominal bonds earn little place

**Which returns.** Levels come from the forward assumptions, patterns from history. Every bond in the table, the real-bond proxy included, averages the forward nominal bond's 1.81% real return with 5.39% volatility (§1.3), so the rows differ only in pattern. The historical rows use JST's 2,212 country-years of bond returns (16 countries, 1871–2020), rescaled to that level; raw, they averaged 2.18% with 11.85% volatility. Stocks are JST equity history rescaled the same way, to 4.86% real with 11.75% volatility. "History" below therefore means the timing, persistence and extreme years of past returns, never their level.

Start from a **simulated bond** with that return and volatility and a 0.30 correlation with stocks, about the historical bond's. Then add history's features one at a time. Best constant equity weight at each step:

| Step | Adds | Bond | 4% withdrawal | 3% withdrawal |
| --- | --- | --- | --- | --- |
| 1 | — | Simulated bond with the historical bond's return, volatility and correlation with stocks; no persistence (VR(10) 1) | 45% | 21% |
| 2 | persistence | As step 1, with bad years in runs as long as history's (VR(10) 2.7) | 62% | 42% |
| 3 | extreme years | Step 2's order filled with history's own yearly bond returns (rescaled), worst years included, but not in the years they happened | 64% | 53.5% |
| 4 | timing | The historical bond (rescaled): the same returns, each in the year it happened | 90% | 75% |
| — | — | The historical bond without its inflation losses (the **real-bond proxy**, below), still at 1.81% | 50% | 20% |

Steps 1–3 average 10 simulated series, whose answers differ by up to 10pp at 4% and 15pp at 3%.

- **Persistence matters.** Step 2 adds 17–21pp of equity.
- **Extreme years matter little at 4%** (2pp), more at 3% (11.5pp), where a plan runs short only in the very worst cases.
- **Timing matters most, on top of persistence.** Steps 3 and 4 have the same returns and similar persistence; only the order differs, and it adds 22–26pp. In history, 37% of the bond's worst 10% of years were also among stocks' worst 10%, mostly in WWI, the early 1920s, the 1940s and above all the 1970s; in step 3 it is 20% (10% would mean unrelated). In the bond's worst 2% of years, stocks were 1.5 s.d. below their average, against 0.6 in step 3. Without persistence, the same timing changes nothing (§3b, cell c2).
- **The inflation losses are the problem.** Take them out and the best weight falls from 90% to 50% at 4% (a gain of $2,203, 4.1% of CE) and from 75% to 20% at 3% ($744, 1.5%). The bond's worst years then overlap with stocks' less (23%), and its bad runs are shorter (VR(10) 1.86).
- **The interest-rate cycle is not.** Without inflation, bonds and stocks still had their good and bad decades together (10-year correlation 0.41, against 0.42 with it), because rising yields hurt both and falling yields lifted both. The proxy still earns about as much room as a simulated bond without persistence.

**The real-bond proxy.** Real-return bonds did not exist in these crises (UK index-linked gilts start in 1981, US TIPS in 1997). The proxy stands in for them. It keeps the historical bond's interest income and its price changes as yields moved, and drops the loss of real value from inflation (carry + price, in §4b's terms). Here it is rescaled to the nominal bond's 1.81% and 5.39%, to isolate the effect of inflation; §4c rescales it to the returns a real bond might earn (1.00–2.00%, 5.5% volatility). It is rough: historical yields included compensation for expected inflation, and their moves partly reflected changing inflation expectations. A real bond's yield includes neither.

### 4b. Where bond persistence comes from

Why do bond returns come in bad decades? A nominal bond's real return has three parts: **carry** (its starting yield), **price** (gains or losses as yields move, the interest-rate cycle) and **inflation** (the loss of real value). `--sections bond-decomp` splits bond VR(10) into the three parts' contributions, which add up exactly:

- **1871–2020:** inflation supplies about two-thirds (1.81 of 2.66).
- **After 1950:** the rate cycle is larger (1.12, against 0.85 for inflation).
- **1990–2020:** both shrink. Inflation adds about nothing, and bond VR(10) is 0.58, below 1.

This is accounting, not cause and effect. Inflation targeting is the likely **condition** for bond VR near 1 or below, but 31 years cannot separate it from that period's falling rates.

**Short bonds don't escape it, but lose less.** Real bill returns are _more_ persistent than long bonds (VR(10) 3.29 vs 2.66), because bill rates lag inflation. In 1990–2020 the rate term alone more than accounts for bill persistence (124%). Their low volatility still helps: bills earning 0.75% real, with their own historical persistence, lower the best constant weight to 65% at a 4% withdrawal and 35% at 3%, and add $729 (1.4%) and $476 (1.0%) of CE over the long nominal bond (`--sections bills-block`). If bill returns were independent from year to year, the weights would be 35% and 10%. Short bonds limit near-term losses, but only long bonds rally in deflationary crashes, and long bonds fall with stocks in inflationary ones, as in 2022.

### 4c. What a real bond is worth

Two versions of a long real bond are tested, each rescaled to the real returns below with 5.5% volatility:

- **Simulated real bond.** Built like step 2 of §4a, with a 0.30 correlation with stocks, and also linked to the nominal bond (below). The part it shares with neither has mild persistence (φ = 0.30), and the whole series has a VR(10) of 1.77.
- **Real-bond proxy** of §4a. Year to year it moves with stocks less (correlation 0.22), but it keeps history's decade-scale timing against them, the interest-rate cycle (10-year correlation 0.41, against 0.37 for the simulated real bond).

**The link to nominal bonds.** Real and nominal bonds share moves in real yields, but not the nominal bond's inflation losses. The simulated real bond therefore has a 0.65 correlation with the nominal bond's return _before_ inflation. That is what US data show: 0.64–0.65 between the yearly real returns of TIPS and the pre-inflation returns of Treasuries of the same maturity (5 and 10 years, 2004–2025; 22 years, so a standard error of about 0.13). Its correlation with the nominal bond's _real_ return is then 0.50 over the full history, where inflation separates the two, and 0.66 in 1990–2020; in the US data it is 0.60–0.63. The link matters little for the results: from 0.50 to 0.80, the gain from the 1.50% real bond at a 4% withdrawal stays at 2.4–2.7% of CE (§4d's method, 6 simulated series). With no link it is 3.1%.

A real bond whose bad years matched stocks' the way the nominal bond's did would gain nothing. No data can say which version the future will resemble.

The real return is an arithmetic average, net of costs. The base is **1.50%**, 0.3pp below the nominal bond's 1.81%. Nominal bonds should pay a small premium for carrying inflation risk, and a Canadian holding real bonds pays fund fees and hedging costs on US TIPS, which also track US rather than Canadian inflation (§4d). 1.00% is the conservative case. 2.00% is the highest tested, still below the 5-year TIPS yield of 2.64% (12 Nov 2026, [FRED DFII5](https://fred.stlouisfed.org/series/DFII5)). Best constant equity weight, and CE gain over the nominal bond:

| Real return | 4%: simulated real bond | 4%: real-bond proxy | 3%: simulated real bond | 3%: real-bond proxy |
| --- | --- | --- | --- | --- |
| 1.00% | 72%, +$681 (1.3%) | 70%, +$722 (1.4%) | 40.5%, +$510 (1.0%) | 35%, +$566 (1.2%) |
| **1.50% (base)** | 61.5%, +$1,409 (2.6%) | 60%, +$1,510 (2.8%) | 33.5%, +$625 (1.3%) | 25%, +$679 (1.4%) |
| 2.00% | 52%, +$2,351 (4.4%) | 50%, +$2,536 (4.8%) | 27.5%, +$712 (1.4%) | 15%, +$757 (1.5%) |

- **A real bond helps even when it earns less.** At 1.00%, 0.8pp below the nominal bond, it still adds 1.3–1.4% of CE at a 4% withdrawal. A retiree who withdraws a fixed real amount needs an asset that holds its real value, more than one that pays more on average.
- **At 4% the real return decides how much.** Each 0.5pp moves the best weight by about 10pp and CE by 1.3–2%.
- **At 3% it hardly matters.** Any real bond recovers at least 60% of the $822 there is to gain.
- **The two versions agree** within 2pp of equity and $185 of CE at 4%, and within $56 at 3% (where the weights differ by up to 13pp), so the rate cycle's timing is not a reason to avoid real bonds.
- **Its own persistence matters somewhat.** With none in the unshared part (φ = 0, VR(10) 1.36), the portfolio holds 2–5.5pp less equity at 4% and 6.5–7.5pp less at 3%, and gains $45–316 more.
- **A glide path adds under 1% of CE** over the best constant weight in every case.
- **Precision.** Simulated-real-bond figures average 10 simulated series, whose best weights differ by up to 15pp. CE figures have no standard errors.

**Over the whole life,** the default household still saves at 100% equity with either 1.50% real bond, then holds 55–60% at 65 and climbs back to 90–100% by 85–90. That path adds 2.3–2.7% of CE over a constant 100%. With a real bond, historical sequences therefore give the same advice as iid.

### 4d. Mixing nominal and real bonds

The bond sleeve (the non-equity part of the portfolio) holds a share s in the simulated real bond of §4c, at the 1.50% base, and the rest in nominal bonds, rebalanced yearly. Each mix is tested over the full history and over 1990–2020, when nominal bonds did well (`--sections sleeve-blend regime-mix`, 10 simulated series). CE is computed slightly differently here than in §4c, so nominal-only figures differ by under 0.5%.

**Best constant weight and CE by real share:**

| Real share s     | 4%: full history | 4%: 1990–2020 | 3%: full history | 3%: 1990–2020 |
| ---------------- | ---------------- | ------------- | ---------------- | ------------- |
| 0 (nominal only) | 90%, $53.4k      | 40%, $59.0k   | 70%, $49.2k      | 40%, $50.0k   |
| 0.25             | 80%, $53.7k      | 40%, $58.6k   | 50%, $49.4k      | 50%, $50.0k   |
| 0.5              | 60%, $54.1k      | 50%, $58.0k   | 30%, $49.6k      | 40%, $50.0k   |
| 0.75             | 60%, $54.5k      | 60%, $57.5k   | 30%, $49.7k      | 50%, $50.0k   |
| 1 (real only)    | 60%, $54.7k      | 70%, $57.0k   | 30%, $49.8k      | 60%, $50.0k   |

- **Over the full history, an all-real sleeve adds $1,306 (2.4% of CE)** at 4% and $596 (1.2%) at 3%.
- **In 1990–2020 it costs $2,015 (3.4%)** at 4%, because nominal bonds did better then, and nothing at 3%. The 3.4% is probably too high: the simulated real bond keeps its 0.30 correlation with stocks, while the nominal bond's was 0.06 in those years. With the nominal bond's correlation the cost is 2.4%, and with the real-bond proxy 1.6%.
- **Half and half limits the loss either way.** At 4% it falls 1.2% short of the best sleeve over the full history and 1.7% short in 1990–2020. An all-nominal sleeve can fall 2.4% short, and an all-real one 3.4%.

**Not knowing the regime.** Suppose the future is either the full history or 1990–2020, with unknown odds. A weight's **maximum regret** is the most it can fall short of the best weight for the true odds, as a percentage of the best CE with the same sleeve. For each sleeve, the weight with the smallest maximum regret:

| Bond sleeve  | 4%: weight (max regret) | 3%: weight (max regret) |
| ------------ | ----------------------- | ----------------------- |
| Nominal only | 60% (1.29%)             | 70% (0.01%)             |
| Half real    | 60% (0.18%)             | 30% (0.00%)             |
| All real     | 70% (0.16%)             | 40% (0.02%)             |

With some real bonds, one weight (about 60% at a 4% withdrawal) is close to best in both regimes. With nominal bonds only, the two regimes want very different weights (90% and 40%). It makes almost no difference whether each simulated path keeps one regime or switches regime about every 30 years.

**Without the wars and the 1970s.** Real bonds gain almost nothing outside a few episodes. The table drops the world wars with their aftermath (1914–1923 and 1939–1948), the 1970s inflation (1970–1982), or both, and gives the CE gain of an all-real sleeve over an all-nominal one at a 4% withdrawal (`--sections episodes`). The second simulated column gives the real bond the nominal bond's correlation with stocks in that sample instead of 0.30.

| History used | Nominal bond: VR(10) / correlation with stocks | Simulated real bond | Simulated, nominal bond's stock correlation | Real-bond proxy |
| --- | --- | --- | --- | --- |
| Full, 1871–2020 | 2.66 / 0.29 | +2.4% | +2.5% | +2.7% |
| Without the wars | 2.06 / 0.28 | +1.4% | +1.6% | +2.4% |
| Without 1970–1982 | 2.77 / 0.27 | +2.1% | +2.3% | +2.4% |
| **Without either** | 1.42 / 0.22 | +0.1% | +0.4% | +0.5% |
| Without either, before 1990 only | 1.72 / 0.31 | +0.5% | +0.5% | +0.6% |
| **1990–2020** | 0.58 / 0.06 | −3.4% | −2.4% | −1.6% |

- **In earlier calm years real bonds roughly broke even.** In 1990–2020 they cost money, because nominal bonds then made up their bad years and barely moved with stocks. Quiet inflation alone does not explain that period's result.
- **At a 3% withdrawal** the gain without either is 0.3–0.4%, and nothing in 1990–2020.
- **Limits.** Every row is rescaled to the same average returns, so the rows differ only in pattern. Dropping years also cuts long bad runs short, which may understate the gain in what is left.

**US versus Canadian inflation.** A real bond linked to US CPI only partly hedges Canadian inflation. `--sections cpi-basis` measures the **hedged share** as 1 − Var(US − CA) / Var(CA) on cumulative log inflation:

| Era            | 1y  | 5y  | 10y | Canadian 10y inflation s.d. |
| -------------- | --- | --- | --- | --------------------------- |
| full 1871–2020 | 70% | 87% | 92% | 26.6%                       |
| post-1950      | 85% | 92% | 94% | 23.5%                       |
| 1965–1985      | 75% | 86% | 88% | 14.9%                       |
| 1990–2020      | 50% | 18% | 20% | 2.0%                        |

Where inflation mattered, US-linked bonds hedged about 90% of Canadian 10-year inflation. The 1990–2020 share is low because Canadian inflation barely moved, leaving little to hedge.

**Verdict.** Real bonds are insurance against inflation regimes, not a free gain. At the 1.50% base and a 4% withdrawal they add about 2.5% of CE over the full history, almost all of it from the world wars and the 1970s, and cost 1.6–3.4% in 1990–2020. A mix makes sense because the two bonds fail in different crises: nominal bonds in the inflations of §4a, real bonds when real yields jump, as in 2022 (they also lagged nominal bonds in the 2008 deflation scare). The mixes were run at 1.50% only, and the 2.64% market yield is untested.

---

## 5. Comparison with ACO and ERN

- **ACO**: Anarkulova, Cederburg & O'Doherty, _Beyond the Status Quo_ ([SSRN 4590406](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4590406)). This section reads the working paper dated August 27, 2026. A block bootstrap of a monthly 39-country panel (Global Financial Data, 1890–2023; domestic stocks, international stocks, bonds, bills) finds that 100% equity at every age is optimal, on average 34% domestic and 66% international, with no bonds or bills. One fixed 34/66 mix for life does virtually as well as the best age-based path.
- **ERN**: [earlyretirementnow.com, Part 20](https://earlyretirementnow.com/2017/09/20/the-ultimate-guide-to-safe-withdrawal-rates-part-20-more-thoughts-on-equity-glidepaths/). A US backtest finds a rising retirement glide (e.g. 60%→100%) adds ~0.1–0.3pp to the SWR, but only when CAPE > 20.
- **Kitces & Pfau** ([2014](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2324930)): a rising equity glide through retirement beats a constant or declining one on success rate, by reducing exposure in the early, sequence-sensitive years.

**Our setup against ACO's:**

|  | ACO (August 2026) | This tool |
| --- | --- | --- |
| Household | A couple, 25, no wealth, retiring at 65 | 25, no savings, retiring at 65 |
| Working income and saving | Uncertain labor income ([Guvenen, Karahan, Ozkan & Song, 2021](https://doi.org/10.3982/ECTA14603)); saving is a share of income above $15,000, optimized with age and wealth (8.1% of lifetime gross income on average) | A fixed $10,000 a year in real dollars |
| Withdrawals | A share of current wealth each month, optimized with age and wealth: median 5.4% a year at 65, 19.5% at 95 | 4% of the balance at retirement, then constant real dollars; the maximum cut and raise move it toward the current balance |
| Guaranteed income | Social Security formulas, with spousal and survivor benefits and a minimum income | A fixed amount, $20,000 by default |
| Lifespan | Random (SSA life tables); the longer-lived partner dies at a median age of 88.9 | Fixed, to 95 |
| Assets | Domestic stocks, international stocks, bonds, bills | One stock asset, one bond asset |
| Returns | Stationary block bootstrap of monthly history, 120-month average blocks, at historical levels | Simulated from forward assumptions, with a user-set VR(10) per asset (iid when both are 1), or annual history in 10-year average blocks rescaled to them |
| Preferences | CRRA over lifetime consumption per √(household size), γ = 3.84, annual discount factor 0.98, plus a [De Nardi, French & Jones (2010)](https://doi.org/10.1086/651674) bequest term | CRRA over retirement consumption, γ = 4, β = 0.98, no bequest by default |

**Left out of our model on purpose:** the domestic/international split, random lifespans, uncertain wages and optimized saving. Each would add inputs or run time. ACO's results do not hinge on the bequest term: without it, their allocation is the same.

**ACO's earlier draft (December 6, 2024) withdrew 4% of the balance at retirement, then inflation-indexed,** which is our default rule. It also found 100% equity best (33% domestic, 67% international), and so did its variants with 3%, 5% and 4% of the current balance. The newer version replaces the fixed rule with the optimized one above. The setting closest to it here is a 90% maximum cut and 200% maximum raise.

| Claim | Verdict |
| --- | --- |
| ACO: ~100% equity, flat | **Reproduced** under forward-block: a constant 100% is within 0.3% of the best path with any spending rule. Under iid it is reproduced for the saving years, and for retirement only when spending may be cut widely or the withdrawal rate is very high (6%). With a fixed 4% withdrawal, iid prefers 30–40% equity at 65, worth ~5% of CE. |
| ERN / Kitces–Pfau: rising retirement glide | The drop-then-rise shape appears under iid with fixed withdrawals, and is worth almost nothing under forward-block. ERN's SWR boost does **not** reproduce under iid (§2a): the rising glide only ties the best constant weight. |
| ACO: target-date funds sell stocks too early | Agreed for the default household at γ ≤ 4: neither iid nor forward-block lowers equity before retirement, and nor does the app's simulated default (§2g). At γ = 8 all three do: iid (§2d), the app's default (§2g), and forward-block, to 85–90% in the last five working years. |

**Why our iid path differs from ACO's.** Three differences pull iid with fixed withdrawals away from 100% in retirement:

- **Spending that follows wealth.** ACO's household cuts spending after a crash. With our widest limits, iid also gives 100% (§2f). ACO does not need this one: its 2024 draft found 100% equity with a fixed 4% withdrawal, so the next two matter more there.
- **Risky bonds.** ACO's bonds carry history's inflation losses. Ours do under forward-block, where a constant 90–100% is best, but not under iid (§3b, §4a).
- **International stocks.** ACO's menu has a second stock asset that diversifies the first. Ours has one.

ACO tests the last two directly (their §5.3). Starting from a model with domestic stocks only, γ = 10, a different pension rule and a hypothetical risk-free asset paying 2% real, equity falls below half by retirement. Replacing that asset with actual bonds and bills brings it to at least 87% at every age; adding international stocks instead brings it to at least 86%. Our §4 agrees with that starting point: with one stock asset and a bond that keeps its real value, historical sequences also favour a large bond share in retirement. But with international stocks and the actual Social Security formulas, ACO's household holds 100% equity even against a risk-free asset paying 2% real. §4's case for real bonds therefore depends on having a single stock asset.

ACO uses Global Financial Data rather than JST, but the two cover largely the same markets and events, so reproducing ACO is a consistency check, not independent confirmation.

**What bonds cost in ACO.** Holding a fixed 10%, 20%, 30% or 40% in bonds costs their household the equivalent of a 0.31%, 0.68%, 1.10% or 1.56% annual fee, and a target-date fund 1.90%. In our forward-block, 40% in bonds for life costs 8% of CE income ($4,136), against 2.4% ($1,197) under iid.

**Bond persistence in ACO.** ACO reports bond VR(10) of 1.88 on actual data and 2.16 in its 10-year-block bootstrap. Excluding war and hyperinflation years, our full-history bond VR(10y) is 2.06 (1.77 demeaned), close to ACO's figures; with them it is 2.66. ACO's only era cut is post-WWII, which still gives 100% equity. It does not test an inflation-targeting or post-1990 period, so §4b's 1990–2020 result (bond VR 0.58) has no counterpart in ACO.

**Real bonds in ACO.** A footnote (untabulated) adds TIPS, simulated as fitted values from a regression of a TIPS fund (VIPSX, 2000–2023, R² 66%) on ACO's four assets plus noise, and finds zero weight. That proxy is built from nominal bonds and stocks, so it inherits their inflation exposure. The footnote therefore does not test an asset whose real value is protected, which is what §4's simulated real bond and ACO's hypothetical risk-free asset stand for.

---

## 6. Caveats

- **iid has no valuation signal or mean reversion.** It cannot reproduce ERN's CAPE effect, and it overstates the case for derisking if history's recoveries persist. The app's VR(10) inputs add mean reversion, but none of the models has a valuation signal or changes the plan as markets move.
- **The sequencing evidence is statistically weak.** 150 years × 16 correlated countries amount to a handful of independent 70-year lifecycles, and equity VR(10y) ≈ 0.91 is probably not distinguishable from 1. The timing rests on a few episodes: 70 of the 81 years in which bonds and stocks both had a worst-decile year fall in the 1910s, 1920s, 1940s and 1970s. Read §3 as one end of a range, not a point estimate.
- **Which era describes the next 70 years** (full-sample or 1990–2020 structure) is a judgment about monetary regimes the data cannot settle.
- **Survivorship.** JST covers markets that survived with usable data; the recoveries behind §3 partly reflect that.
- **Sequencing is assumed independent of the return level.** Forward-block applies history's crash-and-recovery patterns to a lower forward equity premium. If those patterns came partly from history's higher returns, forward-block overstates them.
- **One equity asset, two-asset menu.** No domestic/international split. ACO's optimum holds about two-thirds in international stocks, which diversify the household's own market.
- **iid bonds** have a fixed 0.30 stock correlation (about history's 0.29) and no inflation risk or persistence (bond-friendly). The app's bond VR(10) adds persistence, not the timing of inflation losses.
- **Real-bond inputs are assumptions, not estimates.** The real returns (1.00%, the 1.50% base, 2.00%) are chosen and sit below the 5-year TIPS yield of 2.64% (12 Nov 2026). The base's 0.3pp gap to the nominal bond is a judgment, not a measured premium. Volatility (5.5%), the correlation with stocks (0.30) and the link to nominal bonds (0.65) are held fixed. The link is measured on 22 years (2004–2025) that hold one inflation shock, and it was tighter after 2021 (about 0.95). Persistence φ = 0.30 is a choice too: VTIP's short history gives φ ≈ 0.13 with a standard error of 0.27. Fees and hedging costs enter only through the chosen return, the ~3-month indexation lag is not modelled, and a 0–5 year fund's yield will differ from the 5-year point.
- **Neither real bond is real history.** The simulated one follows stocks and nominal bonds only through fixed correlations, so its worst years land with stocks' less often than the nominal bond's did (20% against 37%), and over decades it moves with them slightly less (10-year correlation 0.37 against 0.42). The real-bond proxy keeps that timing but is built from nominal yields. Real bonds have no history in the crises of §4a. Since then they have fallen with stocks when real yields jumped (2022) and lagged nominal bonds in a deflation scare (2008). Indexation itself can fail when a government under stress understates its CPI, as Argentina's did in 2007–15.
- **Seed spread.** Simulated bonds are averaged over 10 series (seeds 1–10). Best-weight spreads are reported; CE standard errors are not computed.
- **One day sets the income.** The first withdrawal depends on the balance on the day of retirement, so a crash the year before lowers income for good. Real households can delay retirement or adjust, which the model does not credit.
- **Fixed horizon, no mortality weighting, bequest optional and off by default, fixed contributions, no wage risk, no taxes or fees, annual rebalancing, discrete grid.** Read the direction and rough size, not basis points.

---

## 7. Code and reproduction

**Python** (`analysis/glide_path/`): module roles, API and run commands are in its [README](../../analysis/glide_path/README.md). Research code can pass `history=` (a custom or cut return series) and `sampler=` (a custom index sampler) to `recommend_glide_path`.

**Web** (`src/utils/glide-path/`): `engine.ts` (the same model, one simulation kernel for both return models), `recommendation.ts` (simplicity rule); the spending rule is `floorCeilingWithdrawal` from `src/utils/withdrawal-strategies/`; the generated bundle and block sampler are shared with the SWR tool in `src/utils/jst/` (`jstData.ts`, `blockBootstrap.ts`), and simulated paths come from its `generateAssetPaths`. The app offers simulated and forward-block returns and requires ≥ $10k of guaranteed income from its start age. It accepts withdrawal rates from 3% to 10%. It fixes 5-year steps, θ = 0 (no bequest weight), one equity ceiling for all years and 2.1% inflation; those stay adjustable in Python.

**CLI.** `python3 analysis/recommend_glide.py -i` prompts for every input and prints the equivalent command. `--withdrawal-rate`, `--floor` and `--ceiling` set the spending rule (0.04, 0 and 0 by default), `--guaranteed-start-age AGE` (with `--start-age`) sets the bridge, `--bequest-weight θ` and `--bequest-offset k` the bequest term (the interactive "Leave money to heirs?" prompt maps none / some / strong to θ = 0 / 0.25 / 0.5), and `--compare-modes` prints one table across iid-mc, forward-block, historical-block and historical-block restricted to 1990–2020.

Where each result comes from (`research_history` sections are passed as `--sections <name> ...`):

| Note section | Source |
| --- | --- |
| §2a–§2e | `research` |
| §2d (γ sweep), §2f | `research_history` `gamma`, `withdrawal`. Figures at γ = 5–7 come from the app's engine with both VR(10)s at 1, over four seeds |
| §2e, retirement-weight table | `evaluate_path` on 100% to 65, then each weight; average of three seeds |
| §1.5, simplicity gate | The app's engine (`recommendGlidePath`) at its default 5,000 paths; seeds 0–1, and 0–5 where six seeds are quoted |
| §2g, §2h | The app's engine, 20,000 paths, seeds 0–2. In §2h, the close pick uses 5,000 paths and seeds 0–4; the fixed paths and missed years use the engine's 8,000 scoring paths and seeds 0–11 |
| §3a | `recommend_glide_path(..., interval=1, return_mode="forward-block", n_paths=15_000)` |
| §3b | `matrix`, `blocks`, `channels` |
| §3c | `vr` (variance ratios, nulls and timing), `regret` (best constant per cut), `era-seq` (block vs iid draws) |
| §3d | `regret` |
| §4a, §4c | `real-leg` (both withdrawal rates; 10 simulated series). The whole-life check in §4c calls `_solve_with_bond` with `APP_HOUSEHOLD` |
| §4b | `bond-decomp`, `bills-block` |
| §4d | `sleeve-blend`, `regime-mix`, `episodes`, `cpi-basis` |

```bash
python3 -m analysis.glide_path.research               # §2a–§2e tables + figures (~5 min)
# Default household: --accum 40 --savings 0 --contrib 10000 (withdrawal always uses it)
python3 -m analysis.glide_path.research_history --sections withdrawal --paths 8000
python3 -m analysis.glide_path.research_history --sections gamma matrix channels regret \
    --accum 40 --savings 0 --contrib 10000 --paths 8000
# Retirement only ($1M at 65, 4%), the script's default household; add --withdrawal-rate 0.03 for 3%
python3 -m analysis.glide_path.research_history --sections matrix blocks channels regret era-seq \
    bills-block sleeve-blend regime-mix episodes
python3 -m analysis.glide_path.research_history --sections real-leg   # both rates, 10 seeds in parallel
python3 -m analysis.glide_path.research_history --sections vr bond-decomp cpi-basis   # history only, no household
python3 -m analysis.glide_path.doc_figures  # variance-ratio, block-bootstrap and bond-persistence SVGs (light and dark)
python3 -m analysis.glide_path.generate_bundle         # regenerate src/utils/jst/jstData.ts
```

Historical modes download JST R6 to the gitignored `analysis/.data/` on first use (needs pandas and openpyxl; the figures also need matplotlib).

---

## References

- Anarkulova, Cederburg & O'Doherty (2026) — _Beyond the Status Quo: A Critical Assessment of Lifecycle Investment Advice_, working paper, August 27, 2026 ([SSRN 4590406](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4590406)); §5 also cites the December 6, 2024 draft.
- Early Retirement Now (2017) — [Safe Withdrawal Rate Series, Part 20](https://earlyretirementnow.com/2017/09/20/the-ultimate-guide-to-safe-withdrawal-rates-part-20-more-thoughts-on-equity-glidepaths/) (equity glidepaths).
- Kitces & Pfau (2014) — "[Reducing Retirement Risk with a Rising Equity Glide Path](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2324930)", _Journal of Financial Planning_.
- Estrada (2014) — "[The Glidepath Illusion: An International Perspective](https://doi.org/10.3905/jpm.2014.40.4.052)", _Journal of Portfolio Management_.
- Jordà, Knoll, Kuvshinov, Schularick & Taylor (2019) — "[The Rate of Return on Everything, 1870–2015](https://doi.org/10.1093/qje/qjz012)", _QJE_ 134(3). This note uses the [JST Macrohistory Database](https://www.macrohistory.net/database/) R6, which extends the series to 2020.
- VTIP annual returns — [Vanguard's published annual total returns](https://investor.vanguard.com/investment-products/etfs/profile/vtip).
- FRED, 5-Year Treasury Inflation-Indexed Security, constant maturity (DFII5), [fred.stlouisfed.org/series/DFII5](https://fred.stlouisfed.org/series/DFII5): 2.64% on 12 Nov 2026, accessed 16 Nov 2026.
- FRED, constant-maturity 5- and 10-year yields on TIPS ([DFII5](https://fred.stlouisfed.org/series/DFII5), [DFII10](https://fred.stlouisfed.org/series/DFII10)) and Treasuries ([DGS5](https://fred.stlouisfed.org/series/DGS5), [DGS10](https://fred.stlouisfed.org/series/DGS10)), their monthly averages (FII5, FII10, GS5, GS10), and CPI ([CPIAUCNS](https://fred.stlouisfed.org/series/CPIAUCNS)), accessed 27 Dec 2026. Used for the link to nominal bonds in §4c: each month's return is the price change of a par bond plus interest.
- Lo & MacKinlay (1988) — "[Stock Market Prices Do Not Follow Random Walks: Evidence from a Simple Specification Test](https://doi.org/10.1093/rfs/1.1.41)", _Review of Financial Studies_ 1(1) (the variance-ratio test).
- Politis & Romano (1994) — "[The Stationary Bootstrap](https://doi.org/10.1080/01621459.1994.10476870)", _JASA_ 89(428).
