"use client";

import type { ReactNode } from "react";
import { Center, Loader, Stack, Table, Text } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { Eyebrow, Figure, FigureStrip, Notice } from "@/components/shared/Figures";
import JumpToResult from "@/components/shared/JumpToResult";
import { formatCAD } from "@/utils/format";
import { STRATEGY_LABELS } from "@/utils/withdrawal-strategies/presets";
import type { StrategyResult, WithdrawalResult } from "@/utils/withdrawal-strategies/types";
import IncomeChart from "./IncomeChart";
import classes from "./Result.module.css";

interface ResultProps {
  /** Starting portfolio, for the dollar figures. */
  portfolio: number;
  /** Computed in Main; null while inputs are incomplete/invalid or the first run is pending. */
  result: WithdrawalResult | null;
  /** Inputs are valid but the first simulation hasn't returned yet. */
  loading?: boolean;
  /** Labels of the inputs that fail validation, so a field in a collapsed section is named. */
  invalidLabels?: string[];
}

const formatRate = (rate: number) => `${(rate * 100).toFixed(1)}%`;
const formatShare = (share: number) => `${Math.round(share * 100)}%`;
/** A change as a signed whole percent with a true minus sign; "0%" for no change. */
const formatChange = (change: number) => {
  const pct = Math.round(change * 100);
  return pct === 0 ? "0%" : `${pct < 0 ? "−" : "+"}${Math.abs(pct)}%`;
};
const formatYears = (years: number) => {
  const n = Math.round(years);
  return `${n} ${n === 1 ? "year" : "years"}`;
};

/** Guardrails income this far below the first year in a poor market gets a notice. */
const DEEP_CUT = -0.3;

interface Row {
  label: string;
  value: (strategy: StrategyResult) => ReactNode;
}

export default function Result({ portfolio, result, loading, invalidLabels = [] }: ResultProps) {
  if (!result) {
    return loading ? (
      <Center py="xl">
        <Loader size="sm" aria-label="Calculating" />
      </Center>
    ) : (
      <Notice
        tone="warn"
        icon={<IconAlertTriangle size={16} />}
        title="Fix the highlighted inputs to see the comparison."
      >
        {invalidLabels.length > 0 && <>Check: {invalidLabels.join(", ")}.</>}
      </Notice>
    );
  }

  const { years, strategies } = result;
  const money = (fraction: number) => formatCAD(fraction * portfolio);
  /** A dollar income with its change from the strategy's first-year amount. */
  const income = (fraction: number, s: StrategyResult) => (
    <>
      {money(fraction)}{" "}
      <span className={classes.change}>({formatChange(fraction / s.rate - 1)})</span>
    </>
  );

  const groups: { title: string; rows: Row[] }[] = [
    {
      title: "Start",
      rows: [
        { label: "First-year withdrawal rate", value: (s) => formatRate(s.rate) },
        { label: "First-year income", value: (s) => money(s.rate) },
        {
          label: `Markets in which the money lasts ${years} years`,
          value: (s) => formatShare(s.metrics.success),
        },
      ],
    },
    {
      title: "Yearly income",
      rows: [
        { label: "Average, median market", value: (s) => money(s.metrics.avgIncomeMedian) },
        { label: "Average, poor market", value: (s) => money(s.metrics.avgIncomePoor) },
        {
          label: "Lowest year, median market",
          value: (s) => income(s.metrics.lowestIncomeMedian, s),
        },
        { label: "Lowest year, poor market", value: (s) => income(s.metrics.lowestIncomePoor, s) },
        {
          label: `Total spent over ${years} years, median market`,
          value: (s) => money(s.metrics.avgIncomeMedian * years),
        },
      ],
    },
    {
      title: "Cuts and variation",
      rows: [
        { label: "Years with a cut", value: (s) => formatShare(s.metrics.cutYears) },
        {
          label: "Years below the first-year income",
          value: (s) => formatShare(s.metrics.belowFirstYears),
        },
        {
          label: "Longest run below the first-year income, median market",
          value: (s) => formatYears(s.metrics.longestBelowMedian),
        },
        {
          label: "Markets in which income falls 20% or more below the first year",
          value: (s) => formatShare(s.metrics.everDown20),
        },
        {
          label: "Biggest one-year cut, poor market",
          value: (s) => formatChange(s.metrics.biggestDropPoor),
        },
        {
          label: "Income variation within a market (standard deviation ÷ average)",
          value: (s) => formatShare(s.metrics.variationMedian),
        },
      ],
    },
    {
      title: `Money left after ${years} years`,
      rows: [
        { label: "Median market", value: (s) => money(s.metrics.leftMedian) },
        { label: "Poor market", value: (s) => money(s.metrics.leftPoor) },
        { label: "Strong market", value: (s) => money(s.metrics.leftStrong) },
      ],
    },
  ];

  const guardrails = strategies.find((s) => s.key === "guardrails");
  const guardrailsPoorCut = guardrails
    ? guardrails.metrics.lowestIncomePoor / guardrails.rate - 1
    : 0;
  const guardrailsMedianCut = guardrails
    ? guardrails.metrics.lowestIncomeMedian / guardrails.rate - 1
    : 0;

  const bondPct = 100 - result.equityPct;
  const comparedAt =
    result.rateMode === "same"
      ? `Every method starting at ${formatRate(strategies[0].rate)}`
      : "Each method at its own safe rate";

  return (
    <Stack gap="lg">
      <JumpToResult targetId="result">
        Safe rates: {strategies.map((s) => formatRate(s.safeRate)).join(" · ")}
      </JumpToResult>

      <Stack gap="xs">
        <Eyebrow>{`Safe first-year withdrawal rate · ${result.equityPct}/${bondPct} · ${years} years · ${result.successRate}% success`}</Eyebrow>
        <FigureStrip>
          {strategies.map((s) => (
            <Figure
              key={s.key}
              label={STRATEGY_LABELS[s.key]}
              value={formatRate(s.safeRate)}
              note={`${money(s.safeRate)} in year 1`}
              tone={s.key === "constant" ? undefined : "accent"}
            />
          ))}
        </FigureStrip>
      </Stack>

      {guardrails && guardrailsPoorCut <= DEEP_CUT && (
        <Notice
          tone="warn"
          icon={<IconAlertTriangle size={16} />}
          title="Guardrails keeps the money going by cutting income"
        >
          Starting at {formatRate(guardrails.rate)}, its income falls{" "}
          {formatShare(-guardrailsMedianCut)} below the first year at some point in the median
          market, and {formatShare(-guardrailsPoorCut)} in a poor one. Its cuts can repeat without
          limit, so a high safe rate here is not a safe income. Set a largest total cut to see the
          rate with a floor.
        </Notice>
      )}

      <Stack gap="xs">
        <Eyebrow>{`${comparedAt} · today's dollars`}</Eyebrow>
        <Table.ScrollContainer minWidth={520}>
          <Table className={classes.table} verticalSpacing={6} horizontalSpacing={8}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th className={classes.rowLabel}>Measure</Table.Th>
                {strategies.map((s) => (
                  <Table.Th key={s.key} className={classes.cell}>
                    {STRATEGY_LABELS[s.key]}
                  </Table.Th>
                ))}
              </Table.Tr>
            </Table.Thead>
            {groups.map((group) => (
              <Table.Tbody key={group.title}>
                <Table.Tr>
                  <Table.Th
                    colSpan={strategies.length + 1}
                    scope="rowgroup"
                    className={classes.group}
                  >
                    {group.title}
                  </Table.Th>
                </Table.Tr>
                {group.rows.map((row) => (
                  <Table.Tr key={row.label}>
                    <Table.Td role="rowheader" className={classes.rowLabel}>
                      {row.label}
                    </Table.Td>
                    {strategies.map((s) => (
                      <Table.Td key={s.key} className={classes.cell}>
                        {row.value(s)}
                      </Table.Td>
                    ))}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            ))}
          </Table>
        </Table.ScrollContainer>
        <Text size="xs" c="dimmed">
          Median market: half of the simulated markets turn out better, half worse. Poor market: 1
          in 10 turns out worse. Strong market: 1 in 10 turns out better. Cuts and lows count only
          the years paid in full; markets in which the money runs out are counted in the first
          group.
        </Text>
      </Stack>

      <IncomeChart result={result} portfolio={portfolio} />

      {result.flooredYears > 0 && (
        <Notice tone="warn" icon={<IconAlertTriangle size={16} />} title="Returns floored at −100%">
          At this volatility, {result.flooredYears} historical stock or bond{" "}
          {result.flooredYears === 1 ? "year" : "years"} would lose more than everything once
          rescaled, so they are capped at a total loss. Realized volatility is a little below your
          input.
        </Notice>
      )}

      <Text size="xs" c="dimmed">
        Income here is the withdrawal from the portfolio only, before tax, in today&apos;s dollars.
        It excludes CPP, OAS and pensions, and fees are not deducted. The safe rate is the highest
        first-year withdrawal, as a % of the starting portfolio, at which the money lasts in{" "}
        {result.successRate}% of simulated markets.
      </Text>
    </Stack>
  );
}
