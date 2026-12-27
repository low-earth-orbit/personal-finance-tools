"use client";

import { Anchor, Text } from "@mantine/core";
import Link from "next/link";
import ToolNotes from "@/components/shared/ToolNotes";

const METHODOLOGY_URL =
  "https://github.com/low-earth-orbit/personal-finance-tools/blob/main/docs/swr/methodology.md";

/** Plain-language method, acknowledgement and caveats under the tool. */
const Notes = () => {
  return (
    <ToolNotes title="Assumptions" columns>
      <Text size="sm" pb="xs" c="dimmed">
        The safe withdrawal rate follows the logic of the 4% rule from the Trinity study: you
        withdraw a set percentage of the starting portfolio in year 1, then raise that dollar amount
        with inflation every year after, regardless of what the market does. Each cell is the
        highest first-year rate that still lasts the whole horizon in your chosen share of 10,000
        simulated markets. Because the amount is indexed to inflation, it is the same spending power
        in today&apos;s dollars every year. In the default simulated model, stocks and bonds are
        drawn separately from the nominal compound returns, volatilities, correlation and inflation
        you set. The portfolio is rebalanced every year. The same simulated markets feed every row,
        so rows change smoothly.
      </Text>
      <Text size="sm" pb="xs" c="dimmed">
        The rates are a reference for your first-year withdrawal, not a way to choose a stock/bond
        mix. They only count whether the money lasts, not how early it runs out, what is left over,
        or income from CPP, OAS and pensions. Each row also keeps one mix for the whole horizon. The
        mix with the highest rate changes with the success rate and return model you pick, often on
        differences smaller than the model&apos;s own error. That error is about 0.2 points: how far
        a rate can move between the two return models at the default inputs.{" "}
        <Anchor component={Link} href="/glide-path">
          Lifecycle Allocation
        </Anchor>{" "}
        compares mixes on retirement income and lets the mix change with age.
      </Text>
      <Text size="sm" pb="xs" c="dimmed">
        The variance ratio over 10 years, VR(10), measures memory: 1 means each year is drawn
        without memory, below 1 means bad years tend to be partly made up later, above 1 means they
        tend to come in runs. Historical data across 16 countries over 150 years gives about 0.91
        for stocks and 2.66 for bonds. The default bond ratio of 1.5 is milder than that, which
        lifts the bond-heavy rows. The model uses a simple one-year memory. With the historical
        ratios, 60/40 closely matches a bootstrap of that history, while all-stock and all-bond rows
        come out about 0.1 to 0.2 points lower; see the{" "}
        <Anchor href={METHODOLOGY_URL} target="_blank" rel="noreferrer">
          methodology notes
        </Anchor>
        .
      </Text>
      <Text size="sm" pb="xs" c="dimmed">
        Historical sequences replays blocks of about 10 consecutive years from 16 countries,
        1871–2020, rescaled to your returns and volatilities, so only the order of years and how
        stocks and bonds moved together come from history. 150 years of data hold few independent
        60-year runs, so treat the longest horizons with care.
      </Text>
    </ToolNotes>
  );
};

export default Notes;
