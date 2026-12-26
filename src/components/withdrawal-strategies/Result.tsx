"use client";

import { Fragment, type ReactNode } from "react";
import { Center, Loader, Stack, Table, Text } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { Eyebrow, Figure, FigureStrip, Notice } from "@/components/shared/Figures";
import JumpToResult from "@/components/shared/JumpToResult";
import { formatCAD } from "@/utils/format";
import { hasRun } from "@/utils/withdrawal-strategies/engine";
import {
  SAFE_RATE_MAX,
  SAFE_RATE_MIN,
  STRATEGY_LABELS,
} from "@/utils/withdrawal-strategies/presets";
import type { RanStrategy, WithdrawalResult } from "@/utils/withdrawal-strategies/types";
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
/** A searched rate: "None" when no rate meets the target, "50%+" at the top of the search. */
const formatSafeRate = (rate: number | null) =>
  rate == null
    ? "None"
    : rate > SAFE_RATE_MAX - 1e-6
      ? `${SAFE_RATE_MAX * 100}%+`
      : formatRate(rate);
const formatShare = (share: number) => `${Math.round(share * 100)}%`;
/** A rate to one decimal with a true minus sign. */
const formatSigned = (rate: number) => formatRate(rate).replace("-", "−");
/** A change with a true minus sign, to `decimals` places without trailing zeros; "0%" for none. */
const formatChange = (change: number, decimals = 0) => {
  const pct = +(change * 100).toFixed(decimals);
  return pct === 0 ? "0%" : `${pct < 0 ? "−" : "+"}${Math.abs(pct)}%`;
};
const formatYears = (years: number) => {
  const n = Math.round(years);
  return `${n} ${n === 1 ? "year" : "years"}`;
};

/** A share that falls short of a target, rounded down so it never prints as the target. */
const formatShortShare = (share: number) => `${Math.floor(share * 1000) / 10}%`;

/**
 * Dynamic spending and guardrails cut in steps that can add up without limit; income this far
 * below the first year in a poor market gets a notice, unless the cut the reader accepts is
 * deeper still.
 */
const DEEP_CUT = 0.3;

/** Shown in a table cell for a method that has no rate to be run at. */
const NOT_RUN = "—";

interface Row {
  label: string;
  value: (strategy: RanStrategy) => ReactNode;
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

  const { years, strategies, maxCutPct } = result;
  // A method with no rate for this comparison (see `formatSafeRate`) is listed but not run.
  const ran = strategies.filter(hasRun);
  const money = (fraction: number) => formatCAD(fraction * portfolio);
  /** A dollar income with its change from the strategy's first-year amount. */
  const income = (fraction: number, s: RanStrategy) => (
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
        {
          label: `Markets in which it lasts and income never falls more than ${maxCutPct}% below the first year`,
          value: (s) => formatShare(s.metrics.withinCut),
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
          label: `Markets in which income falls more than ${maxCutPct}% below the first year`,
          value: (s) => formatShare(s.metrics.beyondCut),
        },
        {
          // One decimal: dynamic spending's default limit is 2.5%.
          label: "Biggest one-year cut, poor market",
          value: (s) => formatChange(s.metrics.biggestDropPoor, 1),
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

  // The notice is about a method that meets the target by cutting without limit. It does not
  // apply at the cut-limited rates (they hold the cut), to guardrails with a largest total cut,
  // or to a method that misses the target anyway.
  const lowestChange = (s: RanStrategy, lowest: number) => lowest / s.rate - 1;
  const deepCutters =
    result.rateMode === "incomeSafe"
      ? []
      : ran.filter(
          (s) =>
            (s.key === "dynamicSpending" ||
              (s.key === "guardrails" && !result.guardrailsCutLimited)) &&
            -lowestChange(s, s.metrics.lowestIncomePoor) >= Math.max(DEEP_CUT, maxCutPct / 100) &&
            s.metrics.success >= result.successRate / 100,
        );
  const deepCutNames = deepCutters
    .map((s, i) => (i === 0 ? STRATEGY_LABELS[s.key] : STRATEGY_LABELS[s.key].toLowerCase()))
    .join(" and ");

  // In safe-rate mode the notice sends the reader to the cut-limited safe rate, which a named
  // method may not have.
  const deepCuttersWithoutRate = deepCutters.filter((s) => s.incomeSafeRate == null);
  const deepCutTail =
    result.rateMode !== "safe"
      ? "."
      : deepCuttersWithoutRate.length === 0
        ? ", so a high safe rate here is not a safe income. The cut-limited safe rate is the one to compare."
        : deepCuttersWithoutRate.length === deepCutters.length
          ? `, so a high safe rate here is not a safe income: no starting rate keeps ${deepCutters.length === 1 ? "its" : "their"} cuts within ${maxCutPct}% in ${result.successRate}% of markets.`
          : `, so a high safe rate here is not a safe income. The cut-limited safe rate is the one to compare, and ${STRATEGY_LABELS[deepCuttersWithoutRate[0].key].toLowerCase()} has none.`;

  // Variable percentage's large figure is set by the method, so it is explained whether or not
  // the method is run in this comparison, and it can fall short of the success target.
  const variable = strategies.find((s) => s.key === "variablePercentage");
  const variableShort =
    variable?.safeRateSuccess != null && variable.safeRateSuccess < result.successRate / 100
      ? variable.safeRateSuccess
      : null;
  const ranVariable = ran.find((s) => s.key === "variablePercentage");
  const noRate = strategies.some((s) => s.safeRate == null || s.incomeSafeRate == null);

  // One decimal, so a stock share like 70.7 does not print 29.299999999999997.
  const bondPct = +(100 - result.equityPct).toFixed(1);
  const comparedAt =
    result.rateMode === "same"
      ? `Every method starting at ${ran.length > 0 ? formatRate(ran[0].rate) : "one rate"}`
      : result.rateMode === "incomeSafe"
        ? "Each method at its cut-limited safe rate"
        : "Each method at its own safe rate";

  return (
    <Stack gap="lg">
      <JumpToResult targetId="result">
        Safe rates: {strategies.map((s) => formatSafeRate(s.safeRate).toLowerCase()).join(" · ")}
      </JumpToResult>

      <Stack gap="xs">
        <Eyebrow>{`Safe first-year withdrawal rate · ${result.equityPct}/${bondPct} · ${years} years · ${result.successRate}% success${result.returnModel === "historical" ? " · historical sequences" : ""}`}</Eyebrow>
        <FigureStrip>
          {strategies.map((s) => (
            <Figure
              key={s.key}
              label={STRATEGY_LABELS[s.key]}
              value={formatSafeRate(s.safeRate)}
              note={
                s.safeRate == null
                  ? undefined
                  : s.incomeSafeRate == null
                    ? `No rate keeps cuts within ${maxCutPct}%`
                    : `${formatSafeRate(s.incomeSafeRate)} with cuts within ${maxCutPct}%`
              }
              tone={
                s.key === "constant"
                  ? undefined
                  : s === variable && variableShort != null
                    ? "warn"
                    : "accent"
              }
            />
          ))}
        </FigureStrip>
        <Text size="xs" c="dimmed">
          The large figure is the highest first-year rate at which the money lasts in{" "}
          {result.successRate}% of markets. The smaller one is the cut-limited safe rate: income
          must also never fall more than {maxCutPct}% below the first year.
          {noRate && (
            <>
              {" "}
              Where no rate is shown, even a {formatRate(SAFE_RATE_MIN)} start misses that target.
            </>
          )}
          {variable?.safeRateSetByMethod && (
            <>
              {" "}
              Variable percentage takes a share of what is left, so it has no safe rate to search
              for: its large figure is the rate the method gives for {years} years at the median
              market&apos;s return, {formatSigned(result.medianReturn)} a year after inflation.
              {variableShort != null &&
                ` At that rate the money lasts in ${formatShortShare(variableShort)} of markets, short of the ${result.successRate}% target.`}
              {variable.incomeSafeRate != null &&
                variable.safeRate != null &&
                formatRate(variable.incomeSafeRate) !== formatRate(variable.safeRate) &&
                variable.incomeSafeRate > variable.safeRate &&
                " With a cut this wide, a higher start than that still holds its income within the cut, so its smaller figure is the higher one."}
            </>
          )}
        </Text>
      </Stack>

      {deepCutters.length > 0 && (
        <Notice
          tone="warn"
          icon={<IconAlertTriangle size={16} />}
          // At a rate the reader picked, the money may last without any cut (constant dollar
          // shows whether it does), so only the safe-rate comparison says the cuts are why.
          title={
            result.rateMode === "safe"
              ? `${deepCutNames} ${deepCutters.length === 1 ? "keeps" : "keep"} the money going by cutting income`
              : `${deepCutNames} can cut income a long way`
          }
        >
          {deepCutters.map((s) => {
            const median = formatShare(-lowestChange(s, s.metrics.lowestIncomeMedian));
            const poor = formatShare(-lowestChange(s, s.metrics.lowestIncomePoor));
            return (
              <Fragment key={s.key}>
                {STRATEGY_LABELS[s.key]}, starting at {formatRate(s.rate)},{" "}
                {median === "0%"
                  ? `holds its first-year income in the median market, but falls ${poor} below it at some point in a poor one.`
                  : `falls ${median} below its first-year income at some point in the median market, and ${poor} in a poor one.`}{" "}
              </Fragment>
            );
          })}
          {deepCutters.length === 1 ? "Its" : "Their"} cuts can add up without limit
          {deepCutTail}
          {deepCutters.some((s) => s.key === "guardrails") &&
            " A largest total cut gives guardrails a floor."}
        </Notice>
      )}

      {ran.length === 0 && (
        <Notice
          tone="warn"
          icon={<IconAlertTriangle size={16} />}
          title={`No method has a ${result.rateMode === "incomeSafe" ? "cut-limited safe rate" : "safe rate"} at these settings`}
        >
          There is nothing to compare: even a {formatRate(SAFE_RATE_MIN)} start misses the target in
          these markets. A lower success rate may give one.
        </Notice>
      )}

      {ran.length > 0 && (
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
                          {hasRun(s) ? row.value(s) : NOT_RUN}
                        </Table.Td>
                      ))}
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              ))}
            </Table>
          </Table.ScrollContainer>
          <Text size="xs" c="dimmed">
            Median market: half of the markets turn out better, half worse. Poor market: 1 in 10
            turns out worse. Strong market: 1 in 10 turns out better. Cuts and lows count only the
            years paid in full; markets in which the money runs out are counted in the first group.
            {ran.length < strategies.length && (
              <>
                {" "}
                A dash means the method has no{" "}
                {result.rateMode === "incomeSafe" ? "cut-limited safe rate" : "safe rate"} at these
                settings, so there is nothing to run it at.
              </>
            )}
            {result.guardrailsSkipsRaises && ran.some((s) => s.key === "guardrails") && (
              <>
                {" "}
                Guardrails&apos; cuts include skipped inflation raises: in today&apos;s dollars each
                is a cut of about the inflation rate, on its own or on top of a step.
              </>
            )}
            {ranVariable?.assumedReturn != null && (
              <>
                {" "}
                Variable percentage plans to use up the portfolio by the last year; starting at{" "}
                {formatRate(ranVariable.rate)}, it plans on a return of{" "}
                {formatSigned(ranVariable.assumedReturn)} a year after inflation.
              </>
            )}
          </Text>
        </Stack>
      )}

      {ran.length > 0 && <IncomeChart result={result} portfolio={portfolio} />}

      {result.correlationClamped && (
        <Notice tone="warn" icon={<IconAlertTriangle size={16} />} title="Correlation adjusted">
          With these variance ratios the stock-bond correlation can&apos;t be matched exactly, so
          the model caps the yearly shock correlation at ±0.99. Treat the results as approximate.
        </Notice>
      )}

      {result.flooredYears > 0 && (
        <Notice tone="warn" icon={<IconAlertTriangle size={16} />} title="Returns floored at −100%">
          At this volatility, {result.flooredYears} historical stock or bond{" "}
          {result.flooredYears === 1 ? "year" : "years"} would lose more than everything once
          rescaled, so {result.flooredYears === 1 ? "it is" : "they are"} capped at a total loss.
          Realized volatility is a little below your input.
        </Notice>
      )}

      <Text size="xs" c="dimmed">
        Income here is the withdrawal from the portfolio only, before tax, in today&apos;s dollars.
        It excludes CPP, OAS and pensions, and fees are not deducted. Rates are the first-year
        withdrawal as a % of the starting portfolio.
      </Text>
    </Stack>
  );
}
