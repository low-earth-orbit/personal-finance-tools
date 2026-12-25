import { Anchor, Text } from "@mantine/core";
import ToolNotes from "@/components/shared/ToolNotes";

const METHODOLOGY_URL =
  "https://github.com/low-earth-orbit/personal-finance-tools/blob/main/docs/withdrawal-strategies/methodology.md";

/** Plain-language method and caveats under the tool. */
const Notes = () => {
  return (
    <ToolNotes title="Assumptions" columns>
      <Text size="sm" pb="xs" c="dimmed">
        All three methods take the same percentage of the starting portfolio in year 1. Constant
        dollar then takes that amount again every year, raised with inflation, whatever the market
        does (the 4% rule method). Floor and ceiling takes the starting percentage of what the
        portfolio is worth each year, kept between a floor below and a ceiling above the first-year
        amount. Guardrails takes last year&apos;s amount, and cuts or raises it by a step when it
        has become too large or too small a share of the portfolio.
      </Text>
      <Text size="sm" pb="xs" c="dimmed">
        The guardrails defaults are the Guyton-Klinger decision rules: guardrails a fifth above and
        below the starting rate, 10% steps, no inflation raise after a losing year, and no cuts in
        the last 15 years. The original rule has no limit on how far the cuts can add up, which is
        why its safe rate is high and its income can fall a long way. A largest total cut turns that
        into a floor.
      </Text>
      <Text size="sm" pb="xs" c="dimmed">
        The markets are the historical sequences of the Safe Withdrawal Rates tool: 10,000 paths
        built from blocks of about 10 consecutive years from 16 countries, 1871–2020, with stocks
        and bonds rescaled to the returns and volatilities you set. The portfolio is rebalanced
        every year, and every method sees the same markets, so differences between the columns come
        from the methods alone. Amounts are in today&apos;s dollars. A market fails when the
        portfolio is emptied; income is zero from then on.
      </Text>
      <Text size="sm" pb="xs" c="dimmed">
        None of the methods counts the years you have left, so each is fixed to the retirement
        length you enter. Taxes, fees, pensions and changes in your spending needs are left out.
        Treat the results as a comparison of the methods under one model, not as a forecast; see the{" "}
        <Anchor href={METHODOLOGY_URL} target="_blank" rel="noreferrer">
          methodology notes
        </Anchor>
        .
      </Text>
    </ToolNotes>
  );
};

export default Notes;
