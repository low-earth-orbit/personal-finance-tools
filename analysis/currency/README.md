# Currency backtest

Tests whether GDP per capita helps predict exchange rates. It was research for a possible currency tool. The tool was not built: no model clearly beat the inflation gap alone at five years, and errors were wide.

- `data.py`: World Bank panel (1990-2025) and archived October IMF World Economic Outlook editions (2008-2020, without 2011, from DBnomics). Downloads on first use into gitignored `analysis/.data/currency/`.
- `backtest.py`: models, rolling estimation, scoring. Its docstring defines every model.

```bash
python3 -m analysis.currency.backtest                                     # everything
python3 -m analysis.currency.backtest --majors --sources weo --horizons 5 # the table below
```

## Results

World Bank data as of 2026-12-16. The score is root mean squared error divided by the error of "the rate does not change": below 1 is better. Brackets are 90% block-bootstrap intervals.

Five years ahead, nominal rate against the US dollar, using the IMF projections published at the time (origins 2008-2020):

| Model                                             | 28 major currencies | 108 currencies    |
| ------------------------------------------------- | ------------------- | ----------------- |
| Inflation gap only                                | 0.79 [0.76, 0.89]   | 0.77 [0.69, 0.84] |
| + return to the country's own average             | 0.79 [0.71, 0.95]   | 0.76 [0.66, 0.83] |
| + return to the GDP baseline, no growth           | 0.85 [0.71, 1.04]   | 0.80 [0.69, 0.87] |
| + return to the GDP baseline, with growth         | 0.86 [0.74, 1.05]   | 0.81 [0.71, 0.88] |
| + GDP baseline with a country offset, with growth | 0.80 [0.71, 0.92]   | 0.76 [0.66, 0.83] |

- **Inflation does nearly all the work.** No fair-value model clearly beats it at five years.
- **Projected growth does not help.** Adding it lowered the error in only 4% (majors) and 1% (all) of bootstrap redraws. Across ten-year periods, growth explains about 1% of the variation in real exchange rate changes (slope 0.13, standard error 0.08; the cross-country slope is 0.21).
- **The GDP baseline may help at ten years.** With trend inputs, majors, origins 2004-2015: 0.83 [0.67, 0.94] against 0.89 [0.79, 1.04] for inflation only. Twelve overlapping origins hold about two independent ten-year periods, so this is weak evidence.
- **The period matters.** With trend inputs and all currencies, inflation only scored 1.41 for 1999-2009 origins (worse than no change) and 0.72 for 2010-2020, when the dollar mostly rose.
- **Errors are wide.** For the majors at five years, the root mean squared error of the inflation-only forecast is 0.23 in logs, roughly -20% / +26%.

## Limits

- World Bank figures are today's revised ones, not those known at the time. Historical PPP rates were rebuilt from later price surveys, which flatters models that use price levels.
- Rates are annual averages against the US dollar. Interest earned is not included, so this does not measure investment returns.
- Pegged currencies (under 1% recent volatility) and those with an inflation gap above 25% a year are not scored, judged only on data available at the origin.
- The list of majors was chosen today.
- The baseline is log-linear. A curved one has not been tested.
