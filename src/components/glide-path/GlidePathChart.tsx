"use client";

import { Box, Card, Group, Paper, Text } from "@mantine/core";
import {
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { GlidePathInput, GlidePathResult } from "@/utils/glide-path/types";
import { CHART_AXIS, generateTicks } from "@/utils/charts";

const ACCENT = "var(--pf-accent)";
const INK = "var(--pf-ink)";
const MUTED = "var(--pf-muted)";

interface ChartPoint {
  age: number;
  equity: number;
  /** Equity of the best two-number allocation. */
  twoNumber: number;
  phase: "accum" | "retire";
}

export function buildEquityAxis(maxEquityPct: number) {
  const yMax = Math.max(100, Math.round(maxEquityPct * 10) / 10);
  const ticks = generateTicks(0, yMax, 20);

  if (!ticks.includes(yMax)) ticks.push(yMax);

  return { yMax, ticks };
}

export function buildGlidePathChartData(
  input: Pick<GlidePathInput, "startAge" | "planningAge">,
  result: Pick<GlidePathResult, "equityByYear"> & {
    twoNumber: Pick<GlidePathResult["twoNumber"], "workingPct" | "retirementPct">;
    params: Pick<GlidePathResult["params"], "accumYears">;
  },
): ChartPoint[] {
  const retireAge = input.startAge + result.params.accumYears;
  const data: ChartPoint[] = result.equityByYear.map((w, i) => {
    const age = input.startAge + i;
    const working = age < retireAge;
    return {
      age,
      equity: Math.round(w * 1000) / 10,
      twoNumber: working ? result.twoNumber.workingPct : result.twoNumber.retirementPct,
      phase: working ? "accum" : "retire",
    };
  });

  // Each weight applies to the year beginning at its age. Extend the final
  // holding period to the planning-age boundary without simulating another year.
  const finalPoint = data.at(-1);
  if (finalPoint && finalPoint.age < input.planningAge) {
    data.push({ ...finalPoint, age: input.planningAge });
  }

  return data;
}

export function ChartTooltip({
  payload,
  showTwoNumber,
}: {
  payload?: { payload: ChartPoint }[];
  showTwoNumber: boolean;
}) {
  if (!payload || payload.length === 0) return null;
  const p = payload[0].payload;
  return (
    <Paper px="md" py="sm" shadow="md" style={{ border: "1px solid var(--pf-border)" }}>
      <Text fw={600} mb={2}>
        Age {p.age}
      </Text>
      <Text size="sm" c="ledger">
        {showTwoNumber ? "Glide path" : "Equity"} {p.equity.toFixed(0)}%
      </Text>
      {showTwoNumber && <Text size="sm">Two-number {p.twoNumber.toFixed(0)}%</Text>}
      <Text size="xs" c="dimmed">
        {p.phase === "accum" ? "Accumulation" : "Retirement"}
      </Text>
    </Paper>
  );
}

export default function GlidePathChart({
  input,
  result,
  showConstant = true,
  showTwoNumber = true,
}: {
  input: GlidePathInput;
  result: GlidePathResult;
  /** Hide the constant-equity reference line when that constant is itself degenerate. */
  showConstant?: boolean;
  /** Hide the two-number line when it is degenerate or repeats the constant one. */
  showTwoNumber?: boolean;
}) {
  const retireAge = input.startAge + result.params.accumYears;
  const data = buildGlidePathChartData(input, result);
  const lastAge = data.length ? data[data.length - 1].age : retireAge;
  const levCap = result.params.maxLeverage * 100;
  const { yMax, ticks: equityTicks } = buildEquityAxis(levCap);

  // Footnote a sharp fall at retirement, which looks like an error without its reason.
  const firstRetirement = result.schedule.findIndex((block) => block.phase === "retire");
  const retirementDrop =
    firstRetirement > 0 &&
    result.schedule[firstRetirement - 1].equityPct - result.schedule[firstRetirement].equityPct >=
      15;

  // Detect a notable terminal change to footnote it: the end value is a genuine optimum of a
  // no-bequest horizon.
  const lastBlock = result.schedule.at(-1);
  const prevBlock = result.schedule.at(-2);
  const terminalDerisk =
    lastBlock != null &&
    prevBlock != null &&
    lastBlock.phase === "retire" &&
    prevBlock.equityPct - lastBlock.equityPct >= 15;

  const ageTicks = generateTicks(input.startAge, input.planningAge, 5);

  return (
    <Card withBorder radius="md" padding="md">
      <Text fw={600} mb="md">
        Model-optimized equity allocation by age
      </Text>
      <div
        role="img"
        aria-label="Model-optimized equity weight by age"
        style={{ width: "100%", minWidth: 0 }}
      >
        <ResponsiveContainer width="100%" height={340}>
          <ComposedChart
            data={data}
            margin={{ top: 16, right: 12, bottom: 28, left: 0 }}
            accessibilityLayer={false}
          >
            <ReferenceArea
              x1={retireAge}
              x2={lastAge}
              fill="var(--mantine-color-gray-5)"
              fillOpacity={0.1}
              ifOverflow="visible"
              label={{
                value: "Retirement",
                position: "insideBottomRight",
                fill: "var(--pf-muted)",
                fontSize: 12,
              }}
            />
            <XAxis
              dataKey="age"
              type="number"
              domain={["dataMin", "dataMax"]}
              ticks={ageTicks}
              tickMargin={8}
              label={{ value: "Age", position: "bottom", fontSize: 12, fill: "var(--pf-muted)" }}
              {...CHART_AXIS}
            />
            <YAxis
              width={44}
              domain={[0, yMax]}
              ticks={equityTicks}
              tickFormatter={(v) => `${v}%`}
              {...CHART_AXIS}
            />
            <Tooltip content={<ChartTooltip showTwoNumber={showTwoNumber} />} />
            <ReferenceLine x={retireAge} stroke={ACCENT} strokeDasharray="4 4" />
            {showConstant && (
              <ReferenceLine
                y={result.flatEquityPct}
                stroke={MUTED}
                strokeWidth={2}
                strokeDasharray="2 4"
                label={{
                  value: `Constant ${result.flatEquityPct.toFixed(0)}%`,
                  position: "insideTopLeft",
                  fill: MUTED,
                  fontSize: 11,
                }}
              />
            )}
            <Line
              type="stepAfter"
              dataKey="equity"
              stroke={ACCENT}
              strokeWidth={2.5}
              dot={false}
              isAnimationActive={false}
            />
            {showTwoNumber && (
              <Line
                type="stepAfter"
                dataKey="twoNumber"
                stroke={INK}
                strokeWidth={2}
                strokeDasharray="7 5"
                dot={false}
                isAnimationActive={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <Group gap="lg" mt="sm" wrap="wrap">
        <Group gap={6} wrap="nowrap">
          <Box w={18} h={2} style={{ backgroundColor: ACCENT }} aria-hidden />
          <Text size="xs" c="dimmed">
            Optimized glide path
          </Text>
        </Group>
        {showTwoNumber && (
          <Group gap={6} wrap="nowrap">
            <Box w={18} h={0} style={{ borderTop: `2px dashed ${INK}` }} aria-hidden />
            <Text size="xs" c="dimmed">
              Best two numbers: {result.twoNumber.workingPct}%, then{" "}
              {result.twoNumber.retirementPct}%
            </Text>
          </Group>
        )}
        {showConstant && (
          <Group gap={6} wrap="nowrap">
            <Box w={18} h={0} style={{ borderTop: `2px dotted ${MUTED}` }} aria-hidden />
            <Text size="xs" c="dimmed">
              Best constant {result.flatEquityPct.toFixed(0)}% equity
            </Text>
          </Group>
        )}
        <Text size="xs" c="dimmed">
          {`Vertical line marks retirement. Equity is held flat within each ${result.params.interval}-year step.`}
        </Text>
      </Group>
      <Text size="xs" c="dimmed" mt="xs">
        {result.params.returnMode === "forward-block"
          ? "Paths: stationary block bootstrap from JST Macrohistory (16 countries, 1871–2020), rescaled to forward-CMA marginals."
          : `Paths: simulated from forward-CMA returns and volatilities, with VR(10) of ${result.params.stockVr} for stocks and ${result.params.bondVr} for bonds.`}
      </Text>
      {retirementDrop && (
        <Text size="xs" c="dimmed" mt="xs">
          <Text span fw={600}>
            Why the drop at {retireAge}:
          </Text>{" "}
          your withdrawal is set by the balance on that day. Before it, a market fall lowers the
          withdrawal; after it, the withdrawal falls by no more than your maximum spending cut, so a
          market fall can empty the portfolio. In the default plan, spreading the change over the
          five years before retirement costs under 1% of CE income.
        </Text>
      )}
      {terminalDerisk && (
        <Text size="xs" c="dimmed" mt="xs">
          <Text span fw={600}>
            Note:
          </Text>{" "}
          the last step is a fixed-horizon effect. The model plans to a fixed age and puts no value
          on money left over, so late-retirement equity mostly changes what is left behind, not what
          you spend. Read the final step loosely.
        </Text>
      )}
    </Card>
  );
}
