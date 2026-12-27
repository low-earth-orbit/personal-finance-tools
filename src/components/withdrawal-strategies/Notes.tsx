import { Anchor, Text } from "@mantine/core";
import ToolNotes from "@/components/shared/ToolNotes";

const METHODOLOGY_URL =
  "https://github.com/low-earth-orbit/personal-finance-tools/blob/main/docs/withdrawal-strategies/methodology.md";

/** Plain-language method and caveats under the tool. */
const Notes = () => {
  return (
    <ToolNotes title="Assumptions" columns>
      <Text size="sm" pb="xs" c="dimmed">
        Every method takes its starting rate, a percentage of the starting portfolio, in year 1.
        Constant dollar then takes that amount again every year, raised with inflation, whatever the
        market does (the 4% rule method). Floor and ceiling takes its starting rate times what the
        portfolio is worth each year, kept between a floor below and a ceiling above the first-year
        amount. Dynamic spending also takes its starting rate times what the portfolio is worth, but
        in place of a fixed floor and ceiling it limits how far the amount moves from last
        year&apos;s: up 5% or down 2.5% at most by default, as in Vanguard&apos;s rule. Its limits
        follow income, so small cuts can add up to a large one. Guardrails takes last year&apos;s
        amount, and cuts or raises it by a step when it has become too large or too small a share of
        the portfolio.
      </Text>
      <Text size="sm" pb="xs" c="dimmed">
        Variable percentage takes a share of what the portfolio is worth each year, and the share
        rises as the years left run down: it is the level payment that would use up the portfolio
        over the years left at a planned return. It is the only method here that sets each
        year&apos;s withdrawal from the years left. It cannot run out before the last year unless a
        late year loses most of the portfolio, but its income moves fully with the market and it
        leaves nothing. On its own it plans on the median market&apos;s return; at any other
        starting rate it plans on the return that gives that rate.
      </Text>
      <Text size="sm" pb="xs" c="dimmed">
        A method that keeps the money going by cutting income can show a high safe rate that is not
        safe to live on. The cut-limited safe rate is the answer to that: a market also counts as
        failed when income falls further below the first-year amount than the cut you accept. It
        puts all five methods on one scale. A method whose cuts follow the market can have no such
        rate at all, because starting lower does not stop the cuts.
      </Text>
      <Text size="sm" pb="xs" c="dimmed">
        The guardrails defaults are the Guyton-Klinger decision rules: guardrails a fifth above and
        below the starting rate, 10% steps, no inflation raise after a losing year, and no cuts in
        the last 15 years. The original rule has no limit on how far the cuts can add up, which is
        why its safe rate is high and its income can fall a long way. A largest total cut turns that
        into a floor.
      </Text>
      <Text size="sm" pb="xs" c="dimmed">
        The 10,000 markets come from one of the two return models of the Safe Withdrawal Rates tool,
        so for the same inputs constant dollar gives the rate in that tool&apos;s table. In the
        default simulated model, stocks and bonds are drawn from the returns, volatilities and
        correlation you set, and the variance ratio over 10 years, VR(10), sets their memory: 1
        means each year is drawn without memory, below 1 means bad years tend to be partly made up
        later, above 1 means they tend to come in runs. Historical sequences replays blocks of about
        10 consecutive years from 16 countries, 1871–2020, rescaled to your returns and
        volatilities, so only the order of years and how stocks and bonds moved together come from
        history.
      </Text>
      <Text size="sm" pb="xs" c="dimmed">
        The portfolio is rebalanced every year, and every method sees the same markets, so
        differences between the columns come from the methods alone. Amounts are in today&apos;s
        dollars. A market fails when the portfolio runs out before the last year&apos;s withdrawal
        is paid in full; income is zero from then on.
      </Text>
      <Text size="sm" pb="xs" c="dimmed">
        Every method is fixed to the retirement length you enter, and only variable percentage sets
        its withdrawals from the years left (guardrails just stops cutting near the end). Taxes,
        fees, pensions and changes in your spending needs are left out. Treat the results as a
        comparison of the methods under one model, not as a forecast; see the{" "}
        <Anchor href={METHODOLOGY_URL} target="_blank" rel="noreferrer">
          methodology notes
        </Anchor>
        .
      </Text>
    </ToolNotes>
  );
};

export default Notes;
