"use client";

import { Box, Group, Paper, Stack, Text } from "@mantine/core";
import {
  Area,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Eyebrow } from "@/components/shared/Figures";
import { CHART_AXIS, niceTicks } from "@/utils/charts";
import { formatCAD, formatCADCompact } from "@/utils/format";
import { STRATEGY_LABELS } from "@/utils/withdrawal-strategies/presets";
import { hasRun } from "@/utils/withdrawal-strategies/engine";
import type { RanStrategy, WithdrawalResult } from "@/utils/withdrawal-strategies/types";
import classes from "./Result.module.css";

const ACCENT = "var(--pf-accent)";

interface ChartPoint {
  year: number;
  median: number;
  p10: number;
  p90: number;
  /** Stacked-area band: a transparent base up to the 10th percentile, then the shaded width. */
  bandBase: number;
  bandWidth: number;
}

function ChartTooltip({ payload }: { payload?: { payload: ChartPoint }[] }) {
  if (!payload || payload.length === 0) return null;
  const p = payload[0].payload;
  return (
    <Paper px="md" py="sm" shadow="md" style={{ border: "1px solid var(--pf-border)" }}>
      <Text fw={600} mb={4}>
        Year {p.year}
      </Text>
      <Text size="sm">Median: {formatCAD(p.median)}</Text>
      <Text size="xs" c="dimmed">
        10–90%: {formatCADCompact(p.p10)} – {formatCADCompact(p.p90)}
      </Text>
    </Paper>
  );
}

function Panel({
  strategy,
  portfolio,
  years,
  yTicks,
}: {
  strategy: RanStrategy;
  portfolio: number;
  years: number;
  yTicks: number[];
}) {
  const label = STRATEGY_LABELS[strategy.key];
  const first = Math.round(strategy.rate * portfolio);
  const data: ChartPoint[] = strategy.income.p50.map((median, t) => {
    const p10 = Math.round(strategy.income.p10[t] * portfolio);
    const p90 = Math.round(strategy.income.p90[t] * portfolio);
    return {
      year: t + 1,
      median: Math.round(median * portfolio),
      p10,
      p90,
      bandBase: p10,
      bandWidth: Math.max(0, p90 - p10),
    };
  });
  const step = years > 40 ? 20 : 10;
  const xTicks = [1, ...Array.from({ length: Math.floor(years / step) }, (_, i) => (i + 1) * step)];

  return (
    <div>
      <div className={classes.panelTitle}>{label}</div>
      <div className={classes.panelNote}>{formatCAD(first)} in year 1</div>
      <div
        role="img"
        aria-label={`${label}: yearly income over ${years} years, median and 10th to 90th percentile range`}
        style={{ width: "100%", minWidth: 0, marginTop: 4 }}
      >
        <ResponsiveContainer width="100%" height={220}>
          <ComposedChart
            data={data}
            margin={{ top: 8, right: 12, bottom: 4, left: 0 }}
            accessibilityLayer={false}
          >
            <XAxis
              dataKey="year"
              type="number"
              domain={[1, years]}
              ticks={xTicks}
              tickMargin={6}
              {...CHART_AXIS}
              interval={0}
            />
            <YAxis
              width={46}
              domain={[yTicks[0], yTicks[yTicks.length - 1]]}
              ticks={yTicks}
              tickFormatter={(v) => formatCADCompact(Number(v))}
              {...CHART_AXIS}
            />
            <Tooltip content={<ChartTooltip />} />
            <Area
              type="monotone"
              dataKey="bandBase"
              stackId="band"
              stroke="none"
              fill="transparent"
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="bandWidth"
              stackId="band"
              stroke="none"
              fill={ACCENT}
              fillOpacity={0.18}
              isAnimationActive={false}
            />
            <ReferenceLine y={first} stroke="var(--pf-muted)" strokeDasharray="3 3" />
            <Line
              type="monotone"
              dataKey="median"
              stroke={ACCENT}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** Yearly income over the retirement for each method: small multiples on one income axis. */
export default function IncomeChart({
  result,
  portfolio,
}: {
  result: WithdrawalResult;
  portfolio: number;
}) {
  // A method with no rate for this comparison has nothing to draw.
  const strategies = result.strategies.filter(hasRun);
  // One income axis for every panel, so their levels and spreads compare by eye.
  const highest = Math.max(0, ...strategies.flatMap((s) => s.income.p90)) * portfolio;
  const yTicks = niceTicks(0, Math.max(highest, 1), 6);
  if (strategies.length === 0) return null;

  return (
    <Stack gap="sm">
      <Eyebrow>Yearly income by year of retirement · today&apos;s dollars</Eyebrow>
      <div className={classes.panels}>
        {strategies.map((strategy) => (
          <Panel
            key={strategy.key}
            strategy={strategy}
            portfolio={portfolio}
            years={result.years}
            yTicks={yTicks}
          />
        ))}
      </div>
      <Group gap="lg" wrap="wrap">
        <Group gap={6} wrap="nowrap">
          <Box w={18} h={2} style={{ backgroundColor: ACCENT }} aria-hidden />
          <Text size="xs" c="dimmed">
            Median market
          </Text>
        </Group>
        <Group gap={6} wrap="nowrap">
          <Box w={18} h={10} style={{ backgroundColor: ACCENT, opacity: 0.18 }} aria-hidden />
          <Text size="xs" c="dimmed">
            Poor to strong market
          </Text>
        </Group>
        <Group gap={6} wrap="nowrap">
          <Box w={18} h={0} style={{ borderTop: "2px dashed var(--pf-muted)" }} aria-hidden />
          <Text size="xs" c="dimmed">
            First-year income
          </Text>
        </Group>
      </Group>
    </Stack>
  );
}
