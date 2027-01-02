import type { ReactNode } from "react";
import { Anchor, Text } from "@mantine/core";
import ToolNotes from "@/components/shared/ToolNotes";

/**
 * Quotes and apostrophes are typed as typographic characters, not HTML entities: with an entity in
 * a text run, this toolchain drops the run's leading space after an inline element ("<b>Bond +
 * premium</b> is" rendered as "Bond + premiumis").
 */
function Point({ heading, children }: { heading?: string; children: ReactNode }) {
  return (
    <Text size="sm" pb="sm" c="dimmed">
      {heading && (
        <>
          <Text span fw={600} c="bright">
            {heading}
          </Text>{" "}
        </>
      )}
      {children}
    </Text>
  );
}

const AQR_CMA_URL =
  "https://www.aqr.com/-/media/AQR/Documents/Alternative-Thinking/AQR-Alternative-Thinking---2026-Capital-Market-Assumptions.pdf?sc_lang=en";

const UBS_YEARBOOK_URL =
  "https://www.ubs.com/global/en/investment-bank/insights-and-data/articles/global-investment-returns-yearbook-2026.html";

function Source({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Anchor href={href} target="_blank" rel="noreferrer">
      {children}
    </Anchor>
  );
}

export default function Notes() {
  return (
    <>
      <ToolNotes title="Method" columns>
        <Point>
          No single model forecasts stock returns well: most predictors barely beat the long-run
          average out of sample (
          <Source href="https://doi.org/10.1093/rfs/hhm014">Goyal and Welch, 2008</Source>). So this
          tool blends five views per region and shows how far apart they are. All returns are real
          (after inflation), in local currency and compound (geometric). Currencies are assumed to
          add nothing over the long run, so regions are blended directly by weight.
        </Point>
        <Point heading="Yield + growth.">
          The building-block model (
          <Source href="https://rpc.cfainstitute.org/sites/default/files/-/media/documents/book/rf-publication/2011/rf-v2011-n4-full-pdf.pdf">
            Grinold and Kroner
          </Source>
          ) with valuation multiples held where they are: dividend yield + net buyback yield + real
          growth of total earnings. With compound growth rates, such as long-run GDP growth, the sum
          is a compound return.
        </Point>
        <Point heading="CAPE reversion.">
          Yield + growth plus a CAPE drag. Log CAPE decays toward your target like an AR(1): half
          the gap closes every half-life, so most of the move comes early. The total change is
          averaged over your horizon. As CAPE falls, the same payouts are worth a higher yield on
          the lower price, which offsets part of the drag. In US data since 1881 the half-life is
          about 7–13 years, depending on the estimator; the default is 10. Setting the target equal
          to today switches it off for that region.
        </Point>
        <Point heading="Earnings yield.">
          1/CAPE, scaled up by 1.075: CAPE’s 10-year earnings average sits about 5 years behind
          today’s earnings, and 5 years of 1.5% real growth is 1.015<sup>5</sup> ≈ 1.075. If
          multiples stay put and retained earnings earn the cost of capital, the real return equals
          the earnings yield, with no growth input needed. FP Canada uses a Shiller earnings yield
          as one of its inputs; <Source href={AQR_CMA_URL}>AQR</Source> instead takes half of it and
          adds 1.8% growth per share (2.2% in emerging markets). It overstates returns where
          companies issue many new shares, as in emerging markets.
        </Point>
        <Point heading="Bond + premium.">
          The US 10-year TIPS yield plus a compound equity risk premium, the same for every region.
          It ties the estimate to today’s bond market, so a rise in real yields lifts the expected
          return on stocks too. The default premium, 3%, is Damodaran’s implied premium for the S&P
          500 less about a point, because his figure is closer to an arithmetic average than a
          compound return. It matches the record: stocks have beaten bonds by about 3% a year across
          countries since 1900.
        </Point>
        <Point heading="History.">
          One long-run real return for every region, about 5% for global stocks since 1900 (
          <Source href={UBS_YEARBOOK_URL}>Dimson, Marsh and Staunton</Source>;{" "}
          <Source href="https://www.macrohistory.net/database/">
            Jordà, Schularick and Taylor
          </Source>
          ). Part of that came from rising valuations, which may not repeat. The default weights are
          equal because no view has earned more. Research on short-horizon forecasts finds that
          simple averages beat the individual forecasts (
          <Source href="https://doi.org/10.1093/rfs/hhp063">Rapach, Strauss and Zhou, 2010</Source>
          ).
        </Point>
        <Point heading="Costs and conversions.">
          The headline is nominal and before costs, like most published forecasts. The after-costs
          figure takes off the fund MER plus foreign withholding tax on dividends; use it for your
          own plan. Withholding is lost in a TFSA or RRSP but mostly recoverable through the foreign
          tax credit in a non-registered account, so lower it there. It compounds your inflation
          rate on top of the blended real return; the arithmetic figure converts it with your
          volatility. Even with a century of data, the average return is only known to about ±1.5%,
          and your own result also depends on luck: the likely range shows 8 in 10 outcomes,
          combining that error with independent years at your volatility. It is before costs too.
          Check plans against its low end, less costs. Published assumptions, such as FP Canada’s{" "}
          <Source href="https://www.fpcanada.ca/docs/professionalsitelibraries/standards/projection-assumption-guidelines.pdf">
            Projection Assumption Guidelines
          </Source>
          , are a good cross-check. They are usually before fees, so compare them with the headline.
        </Point>
      </ToolNotes>

      <ToolNotes title="Where to find the inputs" columns>
        <Point>
          The defaults are based on market data from November and December 2026. Yields, CAPE, the
          real bond yield and the equity premium move with markets, so update them before relying on
          the result. Each field’s info button repeats its source.
        </Point>
        <Point heading="Dividend yield and P/E.">
          Index ETF pages list both: iShares XIC (Canada), XTOT (US), XEF (international developed)
          and XEC (emerging). Their distribution yields are after the fund’s fee and, for XTOT, XEF
          and XEC, after foreign withholding tax paid inside the fund. Add both back: divide by
          about 0.85 for US and emerging-market funds and 0.9 for developed markets (rates vary by
          country), then add the fee.
        </Point>
        <Point heading="CAPE.">
          <Source href="https://www.multpl.com/shiller-pe">multpl.com</Source> shows it daily, and{" "}
          <Source href="http://www.econ.yale.edu/~shiller/data.htm">Robert Shiller’s data</Source>{" "}
          has the full history. For other regions,{" "}
          <Source href="https://www.researchaffiliates.com/asset-allocation">
            Research Affiliates’ Asset Allocation Interactive
          </Source>{" "}
          shows CAPE by market (free sign-up).
        </Point>
        <Point heading="Real bond yield.">
          The US 10-year TIPS yield,{" "}
          <Source href="https://fred.stlouisfed.org/series/DFII10">FRED series DFII10</Source>.
        </Point>
        <Point heading="Equity risk premium.">
          <Source href="https://pages.stern.nyu.edu/~adamodar/">Aswath Damodaran’s site</Source>,
          updated at the start of each month (Implied ERP). Take off about 1 point to turn it into a
          compound premium.
        </Point>
        <Point heading="Buybacks and earnings growth.">
          S&P Dow Jones Indices reports S&P 500 buybacks quarterly. For growth, long-run real GDP
          projections such as the IMF World Economic Outlook are a rough guide. Growth plus net
          buybacks is growth per share; the defaults imply 1.7–2.7%, at or a little below{" "}
          <Source href={AQR_CMA_URL}>AQR’s</Source> 2026 estimates.
        </Point>
        <Point heading="Fund costs and weights.">
          The fund’s fact sheet has the MER and regional split. Long-run returns: the{" "}
          <Source href={UBS_YEARBOOK_URL}>UBS Global Investment Returns Yearbook</Source> (free
          summary edition).
        </Point>
      </ToolNotes>
    </>
  );
}
