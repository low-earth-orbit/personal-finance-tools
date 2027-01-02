"""Country panel and archived IMF projections for the currency backtest.

Sources (downloaded on first use, cached under the gitignored ``analysis/.data/currency/``):

- World Bank World Development Indicators: GDP per capita at market rates and at PPP, PPP
  conversion factors, market exchange rates, population. PPP series start in 1990.
- IMF World Economic Outlook, October editions, from DBnomics: the PPP rates and real GDP per
  capita projected at the time. Editions DBnomics does not hold are skipped.

Notation, all in logs and relative to the United States:

- ``q``: price level, ln(PPP rate / market rate). The US is 0 by construction.
- ``y``: real GDP per capita at PPP relative to the US.
- ``p``: PPP rate, local currency per international dollar. Its change is the inflation gap.
- ``v = q - p``: US dollars per unit of local currency, so a rise is an appreciation.

``q`` comes from the ratio of GDP per capita at market rates to GDP per capita at PPP. That is
unit-consistent through redenominations and euro adoption, unlike PPP / official rate.
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

import numpy as np
import pandas as pd

DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), ".data", "currency")
START_YEAR, END_YEAR = 1990, 2025
WDI = {
    "gdp_market": "NY.GDP.PCAP.CD",
    "gdp_ppp": "NY.GDP.PCAP.PP.CD",
    "gdp_real": "NY.GDP.PCAP.PP.KD",
    "ppp": "PA.NUS.PPP",
    "fx": "PA.NUS.FCRF",
    "population": "SP.POP.TOTL",
}
WEO_YEARS = range(2008, 2021)
WEO_SUBJECTS = ("PPPEX", "NGDPRPC")

# First year each member used the euro. From then on the currency is the EMU aggregate.
EURO_JOIN = {
    **dict.fromkeys(
        ("AUT", "BEL", "DEU", "ESP", "FIN", "FRA", "IRL", "ITA", "LUX", "NLD", "PRT"), 1999
    ),
    "GRC": 2001, "SVN": 2007, "CYP": 2008, "MLT": 2008, "SVK": 2009,
    "EST": 2011, "LVA": 2014, "LTU": 2015, "HRV": 2023,
}
EURO_START = 1999
EURO_PROXY = ("DEU", "FRA", "ITA", "ESP")  # WEO has no PPP rate for the euro area itself
# One currency should count once: keep Cote d'Ivoire and Cameroon for the two CFA francs, and
# drop economies that use the US dollar.
SHARED_CURRENCY = {
    "BEN", "BFA", "GNB", "MLI", "NER", "SEN", "TGO", "CAF", "TCD", "COG", "GAB", "GNQ",
    "ECU", "SLV", "PAN", "PRI", "TLS", "XKX", "MNE", "PSE",
}


def _get_json(url: str):
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=90) as response:
        return json.load(response)


def _download(url: str, attempts: int = 3):
    """Fetch JSON, or None on 404. DBnomics often times out on the first request for an edition."""
    for attempt in range(1, attempts + 1):
        try:
            return _get_json(url)
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            if attempt == attempts or (error.code != 429 and error.code < 500):
                raise
        except (TimeoutError, urllib.error.URLError):
            if attempt == attempts:
                raise
        time.sleep(15)


def _cached(name: str, url: str):
    """Return cached JSON, downloading it once. None when the source has no such dataset."""
    path = os.path.join(DATA_DIR, name)
    if not os.path.exists(path):
        os.makedirs(DATA_DIR, exist_ok=True)
        print(f"Downloading {name} ...")
        payload = _download(url)
        with open(path, "w") as output:
            json.dump(payload, output)
        time.sleep(1)
    with open(path) as source:
        return json.load(source)


def _wdi_url(indicator: str) -> str:
    return (
        f"https://api.worldbank.org/v2/country/all/indicator/{indicator}"
        f"?format=json&per_page=20000&date={START_YEAR}:{END_YEAR}"
    )


def build_panel(raw: dict[str, pd.DataFrame], min_population: float = 1e6) -> dict[str, pd.DataFrame]:
    """Turn raw WDI tables (country x year) into the q, y, p and v tables described above."""
    q = np.log(raw["gdp_market"] / raw["gdp_ppp"])
    y = np.log(raw["gdp_real"]).sub(np.log(raw["gdp_real"].loc["USA"]), axis=1)
    p = np.log(raw["ppp"])
    if "EMU" in q.index:
        p.loc["EMU"] = q.loc["EMU"] + np.log(raw["fx"].loc["EMU"])
        p.loc["EMU", [c for c in p.columns if c < EURO_START]] = np.nan
    for country, joined in EURO_JOIN.items():
        if country in p.index:
            p.loc[country, [c for c in p.columns if c >= joined]] = np.nan
    big = raw["population"].max(axis=1) >= min_population
    keep = [c for c in p.index if big.get(c, False) and c not in SHARED_CURRENCY]
    q, y, p = (t.reindex(index=keep) for t in (q, y, p))
    valid = q.notna() & y.notna() & p.notna()
    q, y, p = (t.where(valid) for t in (q, y, p))
    rows = valid.any(axis=1)
    return {"q": q[rows], "y": y[rows], "p": p[rows], "v": (q - p)[rows]}


def load_panel(min_population: float = 1e6) -> dict[str, pd.DataFrame]:
    countries = _cached(
        "countries.json", "https://api.worldbank.org/v2/country?format=json&per_page=400"
    )[1]
    real = {c["id"] for c in countries if c["region"]["value"].strip() != "Aggregates"} | {"EMU"}
    raw = {}
    for name, indicator in WDI.items():
        rows = _cached(f"{indicator}.json", _wdi_url(indicator))[1]
        frame = pd.DataFrame(
            [(r["countryiso3code"], int(r["date"]), r["value"]) for r in rows],
            columns=["country", "year", "value"],
        )
        frame = frame[frame["country"].isin(real)]
        raw[name] = (
            frame.pivot(index="country", columns="year", values="value")
            .astype(float)
            .reindex(columns=range(START_YEAR, END_YEAR + 1))
        )
    return build_panel(raw, min_population)


def parse_weo(payload: dict) -> dict[str, pd.DataFrame]:
    """Log PPP rate and log real GDP per capita by country and year from one WEO edition."""
    tables: dict[str, dict] = {s: {} for s in WEO_SUBJECTS}
    for series in payload["series"]["docs"]:
        country, subject = series["series_code"].split(".")[:2]
        if subject in tables:
            tables[subject][country] = {
                int(year): float(value)
                for year, value in zip(series["period"], series["value"])
                if value not in ("NA", None) and float(value) > 0
            }
    out = {s: np.log(pd.DataFrame(t).T.sort_index(axis=1)) for s, t in tables.items()}
    for table in out.values():
        members = [c for c in EURO_PROXY if c in table.index]
        if members:
            table.loc["EMU"] = table.loc[members].mean()
    return out


def load_weo() -> dict[int, dict[str, pd.DataFrame]]:
    """October WEO editions keyed by year. Missing editions are left out."""
    editions = {}
    for year in WEO_YEARS:
        query = urllib.parse.urlencode({
            "dimensions": json.dumps({"weo-subject": list(WEO_SUBJECTS)}),
            "limit": 1000, "observations": 1, "metadata": "false",
        })
        payload = _cached(
            f"weo-{year}-10.json",
            f"https://api.db.nomics.world/v22/series/IMF/WEO:{year}-10?{query}",
        )
        if payload:
            editions[year] = parse_weo(payload)
    return editions
