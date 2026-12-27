"use client";

import { Anchor, Center, Loader, Stack, Table, Text } from "@mantine/core";
import { IconAlertTriangle, IconInfoCircle } from "@tabler/icons-react";
import Link from "next/link";
import { Eyebrow, Notice } from "@/components/shared/Figures";
import JumpToResult from "@/components/shared/JumpToResult";
import { SWR_MODEL_ERROR } from "@/utils/swr/presets";
import type { SwrInput, SwrResult } from "@/utils/swr/types";
import classes from "./Result.module.css";

interface ResultProps {
  input: SwrInput;
  /** Computed in Main; null while inputs are incomplete/invalid or the first run is pending. */
  result: SwrResult | null;
  /** Inputs are valid but the first simulation hasn't returned yet. */
  loading?: boolean;
  /** Labels of the inputs that fail validation, so a field in a collapsed section is named. */
  invalidLabels?: string[];
}

const formatRate = (rate: number) => `${(rate * 100).toFixed(1)}%`;

/** The rate in tenths of a point, as displayed, so cells that show the same rate shade alike. */
const shownTenths = (rate: number) => Math.round(Number((rate * 100).toFixed(1)) * 10);
const ERROR_TENTHS = shownTenths(SWR_MODEL_ERROR);

const JUMP_ALLOCATION = "60/40";
const JUMP_HORIZON = 30;

export default function Result({ input, result, loading, invalidLabels = [] }: ResultProps) {
  if (!result) {
    return loading ? (
      <Center py="xl">
        <Loader size="sm" aria-label="Calculating" />
      </Center>
    ) : (
      <Notice
        tone="warn"
        icon={<IconAlertTriangle size={16} />}
        title="Fix the highlighted inputs to see the table."
      >
        {invalidLabels.length > 0 && <>Check: {invalidLabels.join(", ")}.</>}
      </Notice>
    );
  }

  // Highest rate in each horizon column. Every cell within the model error of it is shaded,
  // not the top one alone, which would read as a recommended mix.
  const highest = result.horizons.map((_, h) =>
    Math.max(...result.rates.map((row) => shownTenths(row[h]))),
  );

  const jumpRow = result.allocations.findIndex((a) => a.label === JUMP_ALLOCATION);
  const jumpCol = result.horizons.indexOf(JUMP_HORIZON);
  const jumpText =
    jumpRow >= 0 && jumpCol >= 0
      ? `${JUMP_ALLOCATION} · ${JUMP_HORIZON} yrs: ${formatRate(result.rates[jumpRow][jumpCol])}`
      : "Safe withdrawal rates";

  return (
    <Stack gap="md">
      <JumpToResult targetId="result">{jumpText}</JumpToResult>
      <Eyebrow>{`First-year withdrawal rate, then indexed to inflation · ${input.successRate}% success${result.returnModel === "historical" ? " · historical sequences" : ""}`}</Eyebrow>

      <Table.ScrollContainer minWidth={620}>
        <Table className={classes.table} verticalSpacing={6} horizontalSpacing={8}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th className={`${classes.rowLabel} ${classes.headLabel}`}>
                Stocks / bonds
              </Table.Th>
              {result.horizons.map((h) => (
                <Table.Th key={h} className={classes.cell}>
                  {h} yrs
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {result.allocations.map((allocation, i) => (
              <Table.Tr key={allocation.label}>
                <Table.Td role="rowheader" className={classes.rowLabel}>
                  {allocation.label}
                </Table.Td>
                {result.rates[i].map((rate, h) => (
                  <Table.Td
                    key={result.horizons[h]}
                    className={classes.cell}
                    data-near-highest={shownTenths(rate) >= highest[h] - ERROR_TENTHS || undefined}
                  >
                    {formatRate(rate)}
                  </Table.Td>
                ))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>

      <Text size="xs" c="dimmed">
        <span className={classes.legend}>Shaded</span> rates are within{" "}
        {(SWR_MODEL_ERROR * 100).toFixed(1)} points of the highest for that horizon. That is about
        the size of the model&apos;s own error, so treat them as equal.
      </Text>

      <Notice icon={<IconInfoCircle size={16} />} title="Don't choose your mix from this table">
        Read the row for the mix you plan to hold. A higher rate doesn&apos;t make a mix the better
        choice: the table only tests whether the money lasts, with one fixed mix throughout. To
        choose an allocation, use{" "}
        <Anchor component={Link} href="/glide-path" inherit>
          Lifecycle Allocation
        </Anchor>
        .
      </Notice>

      {result.correlationClamped && (
        <Notice tone="warn" icon={<IconAlertTriangle size={16} />} title="Correlation adjusted">
          With these variance ratios the stock-bond correlation can&apos;t be matched exactly, so
          the model caps the yearly shock correlation at ±0.99. Treat the table as approximate.
        </Notice>
      )}

      {result.flooredYears > 0 && (
        <Notice tone="warn" icon={<IconAlertTriangle size={16} />} title="Returns floored at −100%">
          At this volatility, {result.flooredYears} historical stock or bond{" "}
          {result.flooredYears === 1 ? "year" : "years"} would lose more than everything once
          rescaled, so they are capped at a total loss. Realized volatility is a little below your
          input, and a path that draws one has nothing left to withdraw from.
        </Notice>
      )}

      <Text size="xs" c="dimmed">
        Each cell is the first-year withdrawal as a % of the starting portfolio. After year 1, the
        dollar amount rises with inflation each year (the 4% rule method from the Trinity study), so
        spending power stays level. The chance of lasting the full horizon is {input.successRate}%.
        The portfolio is rebalanced yearly. It is a generic benchmark that excludes CPP, OAS and
        pensions.
      </Text>
    </Stack>
  );
}
