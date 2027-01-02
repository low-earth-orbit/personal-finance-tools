import { Anchor, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import ToolNotes from "@/components/shared/ToolNotes";
import { CMA } from "@/utils/allocations";
import type { ReactNode } from "react";

function Point({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <Text size="sm" c="dimmed">
      <Text span fw={600} c="bright">
        {heading}
      </Text>{" "}
      {children}
    </Text>
  );
}

function Strong({ children }: { children: ReactNode }) {
  return (
    <Text span fw={600}>
      {children}
    </Text>
  );
}

/**
 * Static explainer rendered below the tool.
 *
 * Quotes and apostrophes are typed as typographic characters, not HTML entities: with an entity
 * in a text run, this toolchain drops the run's leading space after an inline element
 * ("<b>constant</b> equity" rendered as "constantequity").
 */
export default function Methodology() {
  return (
    <ToolNotes title="How this research model works">
      <Stack gap="lg">
        {/* Two columns on wide screens (how it works | what it finds) keep lines readable. */}
        <SimpleGrid cols={{ base: 1, md: 2 }} spacing={48} verticalSpacing="lg">
          <Stack gap="md">
            <Text size="sm" c="dimmed">
              Common allocation rules (“100 minus your age”, target-date funds) ignore how you will
              spend, your risk tolerance and your guaranteed income. This model derives an
              allocation from them instead.
            </Text>

            <Title order={3} fz="md">
              How it works
            </Title>
            <Text size="sm" c="dimmed">
              For each step of the path (5 years by default), the optimizer picks the equity weight
              that maximizes the <Strong>expected utility of retirement spending</Strong> (CRRA): a
              dollar counts for more when you would otherwise fall short. <Strong>γ</Strong> sets
              how much you dislike uncertain spending, and <Strong>β</Strong> how much later years
              count. It maximizes welfare, not the success rate, and money left at the end has no
              value.
            </Text>
            <Text size="sm" c="dimmed">
              You withdraw a share of your <Strong>balance at retirement</Strong> in the first year,
              4% by default, and the same amount in today’s dollars every year after. A maximum cut
              and raise let later withdrawals follow the portfolio within limits, as in the floor
              and ceiling method of the Withdrawal Strategies tool. Saving more raises your income
              rather than overfunding a fixed target.
            </Text>
            <Text size="sm" c="dimmed">
              Returns come from our capital-market assumptions (stocks {CMA.stockReturn}% a year
              with {CMA.stockVol}% volatility, bonds {CMA.bondReturn}% with {CMA.bondVol}%, before
              inflation), and results are in today’s dollars. By default they are simulated, as in
              the Safe Withdrawal Rates tool: the variance ratio over 10 years,{" "}
              <Strong>VR(10)</Strong>, sets their memory. At 1 each year is independent; below 1 bad
              years tend to be partly made up later; above 1 they tend to come in runs. Historical
              sequences instead replays runs of real years from 16 countries, 1871–2020, rescaled to
              the same assumptions.
            </Text>

            <Title order={3} fz="md">
              Reading your result
            </Title>
            <Text size="sm" c="dimmed">
              <Strong>CE income</Strong> (certainty-equivalent income) is the steady yearly income
              that would feel as good as the uncertain plan. <Strong>Shortfall</Strong> is the share
              of simulated retirements with at least one year the portfolio cannot pay the planned
              withdrawal. In the bad case, 1 simulation in 20 averages less income.
            </Text>
            <Text size="sm" c="dimmed">
              The tool compares three allocations: the best single <Strong>constant</Strong> equity
              weight; the best <Strong>two-number</Strong> allocation, one weight while working and
              one in retirement; and the optimized <Strong>glide path</Strong>, which can change at
              every step. It recommends the simplest one that no more detailed one beats by more
              than 1% of CE income or 2 points of shortfall. Smaller gaps are close to the model’s
              noise, and a simpler plan is easier to hold.
            </Text>
          </Stack>

          <Stack gap="md">
            <Title order={3} fz="md">
              What the model finds
            </Title>
            <Point heading="The return model sets how much equity to hold in retirement.">
              With simulated returns and a fixed 4% withdrawal, the default plan’s glide path holds
              100% equity until 65, drops to about 45%, then climbs back over about 20 years. With
              historical sequences, 100% equity throughout is about as good as the best path.
              Compare both.
            </Point>
            <Point heading="Two numbers get most of the gain in income.">
              In the default plan, 100% equity while working and about 55% in retirement comes
              within about 0.5% of the glide path’s CE income, 3% above the best constant weight.
              About as many portfolios run out as with the constant weight, but later. The glide
              path’s shortfall is about 0.9 points lower, near the tool’s limit, so another
              simulation sample can favour either. The full path matters more if you save a lot or
              have little guaranteed income.
            </Point>
            <Point heading="Memory moves the drop at retirement.">
              If every year were independent (both VR(10)s at 1), equity at 65 would be about 35%.
              Bonds whose bad years persist are less of a refuge: at history’s bond VR(10) of 2.66
              it is about 60%. Stocks that recover also favour more equity; stocks whose losses
              persist favour less.
            </Point>
            <Point heading="Before retirement, equity stays high.">
              A market fall while you are saving lowers your balance and your withdrawal together,
              so it cannot cause a shortfall. In the default plan it takes a higher risk aversion,
              or stocks whose losses persist, to lower equity clearly before 65: to about 90% in the
              last working years at a γ of 6, 75% at 8, and 80% at a stock VR(10) of 2. Saving much
              more, or retiring before your guaranteed income starts, can bring it to 85–90%.
            </Point>
            <Point heading="About 100% equity in retirement is a scenario, not the default.">
              It leans on pre-1990 history, markets that survived, and long nominal bonds as the
              only alternative, whose worst years came in the same wars and inflations that hit
              stocks.
            </Point>
            <Point heading="A higher withdrawal rate wants more equity, not less.">
              Equity at 65 is about 35% at a 3% withdrawal, 45% at 4% and 70% at 5%: a higher rate
              needs more growth to last. Shortfall rises from about 1% to 11% and 35%.
            </Point>
            <Point heading="Accepting cuts replaces the bonds.">
              Letting withdrawals fall 15% and rise 20% lifts equity at 65 from about 45% to 70% and
              cuts shortfall from 11% to 4%. With wide limits the best path is 100% equity.
            </Point>
            <Point heading="Guaranteed income mostly changes the constant mix.">
              With $10,000 a year of CPP, OAS or pension income the best constant weight is about
              75% equity; with $20,000 or more it is 100%. The path that changes with age barely
              moves. The tool needs at least $10,000; with none, rare depleted years dominate the
              score. For the same reason, a year before that income starts counts for at least
              $10,000 in the score.
            </Point>
          </Stack>
        </SimpleGrid>

        <Text size="sm" c="dimmed">
          Full methodology:{" "}
          <Anchor
            href="https://github.com/low-earth-orbit/personal-finance-tools/blob/main/docs/glide-path/methodology.md"
            target="_blank"
            rel="noopener noreferrer"
          >
            Lifecycle Allocation research note
          </Anchor>
          . Runs in your browser; nothing is sent anywhere. This is a research model for education,
          not financial advice or a recommendation for any portfolio.
        </Text>
      </Stack>
    </ToolNotes>
  );
}
