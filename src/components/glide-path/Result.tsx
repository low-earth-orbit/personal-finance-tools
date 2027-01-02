"use client";

import { Alert, Badge, Button, Card, Group, Loader, Stack, Text, Title } from "@mantine/core";
import {
  IconInfoCircle,
  IconTrendingDown,
  IconTrendingUp,
  IconMinus,
  IconAlertTriangle,
  IconCheck,
  IconArrowsShuffle,
  IconRefresh,
} from "@tabler/icons-react";
import GlidePathChart from "./GlidePathChart";
import { Eyebrow, Figure, FigureStrip, Notice } from "@/components/shared/Figures";
import FieldLabel from "@/components/shared/FieldLabel";
import { formatCAD } from "@/utils/format";
import {
  ALLOCATION_KINDS,
  outcomesByKind,
  pickRecommendation,
  SHORTFALL_HIGHLIGHT_THRESHOLD,
  SIMPLICITY_CE_THRESHOLD,
  SIMPLICITY_SHORTFALL_THRESHOLD,
} from "@/utils/glide-path/recommendation";
import { MIN_GUARANTEED_INCOME } from "@/utils/glide-path/presets";
import type {
  AllocationKind,
  AllocationOutcomes,
  GlidePathInput,
  GlidePathResult,
  SlopeDir,
} from "@/utils/glide-path/types";

interface ResultProps {
  input: GlidePathInput;
  result: GlidePathResult | null;
  computing: boolean;
  updating?: boolean;
  /** Inputs changed since this result was generated. */
  stale?: boolean;
  /** A re-roll is in flight: keep the current result visible, just spin the re-roll button. */
  rerolling?: boolean;
  error?: boolean;
  hasErrors: boolean;
  /** Re-roll nonce currently shown (0 = canonical/default draw). */
  seed?: number;
  /** Opt-in: recompute with a fresh Monte Carlo seed, inputs unchanged. */
  onReroll?: () => void;
}

const METRIC_HELP = {
  ce: "Certainty-equivalent income — the steady, guaranteed yearly income that would feel as good as this uncertain plan once the bad years are penalised. It usually sits below the simple average because shortfalls hurt more than surpluses help.",
  median:
    "Average yearly retirement income, guaranteed income included, in the middle simulation: half average more, half less.",
  badCase: "The same yearly average in a bad case: 1 simulation in 20 averages less than this.",
  shortfall:
    "Share of simulated retirements with at least one year the portfolio can't pay the planned withdrawal, after any cut you allow. The amount you save doesn't change it, because the withdrawal is a share of your balance.",
  bequest:
    "Median real balance left at the end of the plan, in today's dollars. The optimizer gives this money no value.",
} as const;

/** Added to the CE help when guaranteed income starts after retirement. */
const CE_BEFORE_GUARANTEED_HELP = ` Each year before your guaranteed income starts counts for at least ${formatCAD(MIN_GUARANTEED_INCOME)}, so this figure is too high if your withdrawals are smaller than that.`;

/** CE income below this share of the median income gets a note on what pulls it down. */
const CE_PULLED_DOWN = 0.6;

/** Each allocation as the subject of a sentence. */
const KIND_NAME: Record<AllocationKind, string> = {
  constant: "the best constant allocation",
  twoNumber: "the best two-number allocation",
  glide: "the optimized glide path",
};

/** The simplicity rule's two thresholds, as they read in a sentence. */
const CE_LIMIT = `${SIMPLICITY_CE_THRESHOLD * 100}%`;
const SHORTFALL_LIMIT = `${SIMPLICITY_SHORTFALL_THRESHOLD * 100} points`;

/** Opacity of a result whose inputs have changed since it was generated. */
const STALE_OPACITY = 0.55;

const DIR_COLOR: Record<SlopeDir, string> = {
  Rising: "ledger",
  Falling: "ink",
  Flat: "gray",
  "n/a": "gray",
};

function slopeIcon(dir: SlopeDir) {
  switch (dir) {
    case "Rising":
      return <IconTrendingUp size={12} />;
    case "Falling":
      return <IconTrendingDown size={12} />;
    case "Flat":
      return <IconMinus size={12} />;
    case "n/a":
      return undefined;
  }
}

/** Accumulation/retirement slope badges (+ tent sentence unless compact) for the glide path. */
function GlideShape({
  input,
  result,
  compact = false,
}: {
  input: GlidePathInput;
  result: GlidePathResult;
  compact?: boolean;
}) {
  const retireAge = input.startAge + result.params.accumYears;
  return (
    <Stack gap={compact ? 4 : "xs"}>
      <Group gap="xs" wrap="wrap">
        <Badge
          variant="outline"
          color={DIR_COLOR[result.accumDir]}
          leftSection={slopeIcon(result.accumDir)}
          size={compact ? "sm" : "lg"}
        >
          Accumulation: {result.accumDir}
        </Badge>
        <Badge
          variant="outline"
          color={DIR_COLOR[result.retireDir]}
          leftSection={slopeIcon(result.retireDir)}
          size={compact ? "sm" : "lg"}
        >
          Retirement: {result.retireDir}
        </Badge>
      </Group>
      {!compact && result.tentPct != null && result.tentAge != null && (
        <Text size="sm" c="dimmed">
          Within 15 years of retirement (age {retireAge}), the equity weight is lowest at{" "}
          <Text span fw={600} c="bright">
            {result.tentPct}%
          </Text>
          , around age {result.tentAge}.
        </Text>
      )}
    </Stack>
  );
}

/** An equity weight as a stock/bond mix; above 100% it is borrowed money, with no bonds. */
function mixLabel(equityPct: number): string {
  const bonds = 100 - equityPct;
  return bonds >= 0 ? `${equityPct}% stocks / ${bonds}% bonds` : `${equityPct}% equity`;
}

/** Description of an allocation's shape: glide-path badges, or a sentence for the simpler two. */
function ShapeSummary({
  kind,
  input,
  result,
  compact = false,
}: {
  kind: AllocationKind;
  input: GlidePathInput;
  result: GlidePathResult;
  compact?: boolean;
}) {
  if (kind === "glide") {
    return <GlideShape input={input} result={result} compact={compact} />;
  }
  const { workingPct, retirementPct } = result.twoNumber;
  return (
    <Text size="sm" c="dimmed">
      {kind === "constant"
        ? `Hold ${mixLabel(result.flatEquityPct)} at every age`
        : `Hold ${mixLabel(workingPct)} while working, then ${mixLabel(retirementPct)} from ${input.startAge + result.params.accumYears}`}
      {compact
        ? "."
        : kind === "constant"
          ? " — the simplest schedule to follow."
          : " — two numbers, with one change at retirement."}
    </Text>
  );
}

/** One full-size metric: label with an info popover, the value, an optional note, a risk flag. */
function MetricItem({
  label,
  help,
  value,
  note,
  flagged = false,
}: {
  label: string;
  help: string;
  value: string;
  note?: string;
  flagged?: boolean;
}) {
  return (
    <Figure
      size="sm"
      label={<FieldLabel label={label} helperText={help} />}
      value={value}
      note={note}
      tone={flagged ? "warn" : undefined}
      info={flagged ? <IconAlertTriangle size={14} color="var(--pf-warn)" /> : undefined}
    />
  );
}

/** One compact metric ("Label value") for the secondary option row. */
function CompactStat({
  label,
  value,
  flagged = false,
}: {
  label: string;
  value: string;
  flagged?: boolean;
}) {
  return (
    <Group gap={4} wrap="nowrap">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text size="sm" ff="var(--pf-font-figures)" fw={500}>
        {value}
      </Text>
      {flagged && <IconAlertTriangle size={13} color="var(--pf-warn)" />}
    </Group>
  );
}

/** One allocation's outcomes, and what its notes need to know about them. */
interface OptionStats extends AllocationOutcomes {
  ceDegenerate: boolean;
  /** Guaranteed income starts after retirement. */
  waitsForGuaranteed: boolean;
  /** It does, and it is more than the median first-year withdrawal. */
  lowIncomeAtFirst: boolean;
  /** Show CE including the bequest term: only when a bequest weight is set. */
  showWelfare: boolean;
}

/** The balance one option reaches at retirement, and the first withdrawal it pays for. */
function FundingLine({ stats, withdrawalRate }: { stats: OptionStats; withdrawalRate: number }) {
  return (
    <Text size="sm" c="dimmed">
      Median balance at retirement ≈ {formatCAD(stats.medianRetirementBalance)} · First-year
      withdrawal at {withdrawalRate}% ≈{" "}
      {formatCAD((stats.medianRetirementBalance * withdrawalRate) / 100)}
    </Text>
  );
}

/** Note under CE income: what sets the score. */
function ceNote(stats: OptionStats): string {
  if (stats.ceDegenerate) return "bad tails overwhelm the score";
  if (stats.showWelfare && stats.welfareCe != null)
    return `${formatCAD(stats.welfareCe)}/yr including what you leave`;
  // The lowest-income years set the score: those after a portfolio runs out, even in few paths, or
  // those before guaranteed income starts. The second kind dominates when the median withdrawal is
  // below guaranteed income; above it either can, so the note names neither.
  const pulledDown = stats.ceIncome < CE_PULLED_DOWN * stats.medianIncome;
  if (pulledDown && stats.lowIncomeAtFirst) {
    return "pulled down by the years before guaranteed income starts";
  }
  if (pulledDown && stats.waitsForGuaranteed) return "pulled down by the lowest-income years";
  if (pulledDown && stats.depletion > 0) {
    return stats.depletion < SHORTFALL_HIGHLIGHT_THRESHOLD
      ? "pulled down by the few simulations that run out"
      : "pulled down by the simulations that run out";
  }
  return "risk-adjusted lifetime income";
}

/** The outcome metrics for one option, as a full grid or a compact inline row. */
function OutcomeMetrics({ stats, compact = false }: { stats: OptionStats; compact?: boolean }) {
  const ceValue = stats.ceDegenerate ? "Tail-dominated" : `${formatCAD(stats.ceIncome)}/yr`;
  const medianValue = `${formatCAD(stats.medianIncome)}/yr`;
  const badCaseValue = `${formatCAD(stats.badCaseIncome)}/yr`;
  const shortfallValue = `${(stats.depletion * 100).toFixed(1)}%`;
  const bequestValue = formatCAD(stats.medianBequest);
  const shortfallFlag = stats.depletion >= SHORTFALL_HIGHLIGHT_THRESHOLD;

  if (compact) {
    return (
      <Group gap="lg" wrap="wrap">
        <CompactStat label="CE income" value={ceValue} flagged={stats.ceDegenerate} />
        <CompactStat label="Median" value={medianValue} />
        <CompactStat label="Bad case" value={badCaseValue} />
        <CompactStat label="Shortfall" value={shortfallValue} flagged={shortfallFlag} />
        <CompactStat label="Left at end" value={bequestValue} />
      </Group>
    );
  }

  return (
    <FigureStrip>
      <MetricItem
        label="CE income"
        help={METRIC_HELP.ce + (stats.waitsForGuaranteed ? CE_BEFORE_GUARANTEED_HELP : "")}
        value={ceValue}
        note={ceNote(stats)}
        flagged={stats.ceDegenerate}
      />
      <MetricItem
        label="Median income"
        help={METRIC_HELP.median}
        value={medianValue}
        note="yearly average, middle simulation"
      />
      <MetricItem
        label="Bad-case income"
        help={METRIC_HELP.badCase}
        value={badCaseValue}
        note="1 in 20 averages less"
      />
      <MetricItem
        label="Shortfall"
        help={METRIC_HELP.shortfall}
        value={shortfallValue}
        note="a year the portfolio can't pay"
        flagged={shortfallFlag}
      />
      <MetricItem
        label="Money left at end"
        help={METRIC_HELP.bequest}
        value={bequestValue}
        note="median, today's dollars"
      />
    </FigureStrip>
  );
}

export default function Result({
  input,
  result,
  computing,
  updating = false,
  stale = false,
  rerolling = false,
  error = false,
  hasErrors,
  seed = 0,
  onReroll,
}: ResultProps) {
  if (hasErrors && !result) {
    return (
      <Alert variant="light" color="gray" icon={<IconInfoCircle />} title="Incomplete inputs">
        Fix the highlighted fields to compare allocations.
      </Alert>
    );
  }

  if (error && !result) {
    return (
      <Alert variant="light" color="red" icon={<IconAlertTriangle />} title="Couldn't compute">
        Something went wrong while running the model. Adjust an input and generate again.
      </Alert>
    );
  }

  if (computing && !result) {
    return (
      <Stack gap="sm" pt="md" style={{ borderTop: "1px solid var(--pf-ink)" }} aria-live="polite">
        <Eyebrow>Model&apos;s preferred allocation</Eyebrow>
        <Group gap="sm" wrap="nowrap" align="center">
          <Loader size="sm" color="ink" />
          <Text fz={{ base: 22, sm: 26 }} fw={600} lh={1.2} style={{ letterSpacing: "-0.01em" }}>
            Running the optimizer…
          </Text>
        </Group>
        <Text c="dimmed" maw="36rem">
          This may take a few moments.
        </Text>
      </Stack>
    );
  }

  if (!result) {
    // Below lg the result sits above the form; an empty placeholder there only pushes the form
    // down, so it is shown beside the form on wide screens only.
    return (
      <Stack gap="xs" pt="md" style={{ borderTop: "1px solid var(--pf-ink)" }} visibleFrom="lg">
        <Eyebrow>Model&apos;s preferred allocation</Eyebrow>
        <Text fz={{ base: 22, sm: 26 }} fw={600} lh={1.2} style={{ letterSpacing: "-0.01em" }}>
          Ready to optimize
        </Text>
        <Text c="dimmed" maw="36rem">
          Fill in your details, then click{" "}
          <Text span fw={600} c="var(--pf-ink)">
            Generate allocation paths
          </Text>{" "}
          to run the model on these inputs.
        </Text>
      </Stack>
    );
  }

  const { pick: rulePick, tailDominated } = pickRecommendation(input, result);
  const outcomes = outcomesByKind(result);
  const { accumYears, guaranteed, guaranteedDelay, withdrawalRate, bequestWeight } = result.params;
  const { workingPct, retirementPct } = result.twoNumber;
  const waitsForGuaranteed = guaranteedDelay > 0;

  const titles: Record<AllocationKind, string> = {
    constant: `Constant ${result.flatEquityPct}% equity`,
    twoNumber: `${workingPct}% equity until ${input.startAge + accumYears}, then ${retirementPct}%`,
    glide: "Optimized glide path",
  };
  const statsFor = (kind: AllocationKind): OptionStats => {
    const firstWithdrawal = (outcomes[kind].medianRetirementBalance * withdrawalRate) / 100;
    return {
      ...outcomes[kind],
      ceDegenerate: tailDominated[kind],
      waitsForGuaranteed,
      lowIncomeAtFirst: waitsForGuaranteed && firstWithdrawal < guaranteed,
      showWelfare: bequestWeight > 0,
    };
  };

  // The searches often settle on the same schedule (flexible spending, high withdrawal rates). It
  // then has one set of outcomes, so it is shown once, under its simplest name.
  const weightAt: Record<AllocationKind, (year: number) => number> = {
    constant: () => result.flatEquityPct,
    twoNumber: (year) => (year < accumYears ? workingPct : retirementPct),
    glide: (year) => result.equityByYear[year] * 100,
  };
  const sameSchedule = (a: AllocationKind, b: AllocationKind) =>
    result.equityByYear.every((_, year) => Math.abs(weightAt[a](year) - weightAt[b](year)) < 1e-6);
  const simplestName = (kind: AllocationKind) =>
    ALLOCATION_KINDS.find((simpler) => sameSchedule(simpler, kind)) ?? kind;
  const shown = ALLOCATION_KINDS.filter((kind) => simplestName(kind) === kind).reverse();
  const pick = rulePick && simplestName(rulePick);
  /** Says which other searches ended on this schedule, or null when none did. */
  const sameNote = (kind: AllocationKind): string | null => {
    const others = ALLOCATION_KINDS.filter((k) => k !== kind && simplestName(k) === kind);
    if (others.length === 0) return null;
    const names = others.map((k) => KIND_NAME[k]).join(" and ");
    return `${names[0].toUpperCase()}${names.slice(1)} ${others.length > 1 ? "are" : "is"} this same allocation.`;
  };

  const planNeedsAdjustment =
    pick != null && outcomes[pick].depletion >= SHORTFALL_HIGHLIGHT_THRESHOLD;
  const showNeutralOptions = pick == null || planNeedsAdjustment;

  /** Why the simplicity rule picked `kind`. */
  const reasonFor = (kind: AllocationKind): string => {
    const worse = `more than ${CE_LIMIT} less CE income or ${SHORTFALL_LIMIT} more shortfall`;
    const reasons: Record<AllocationKind, string | null> = {
      constant:
        shown.length > 1 && rulePick === "constant"
          ? `The model prefers the constant allocation because nothing more detailed is clearly better (within ${CE_LIMIT} on CE income and ${SHORTFALL_LIMIT} on shortfall).`
          : null,
      twoNumber: `The model prefers the two-number allocation: one weight for life is clearly worse than the best alternative (${worse}), and a more detailed path is not clearly better.`,
      glide: `The model prefers the glide path because each simpler allocation is clearly worse than a more detailed one (${worse}).`,
    };
    const leftOut = shown
      .filter((k) => tailDominated[k])
      .map((k) => `CE income is tail-dominated for ${KIND_NAME[k]}, so it is left out.`);
    return [reasons[kind], sameNote(kind), ...leftOut].filter(Boolean).join(" ");
  };

  return (
    <Stack gap="lg" pos="relative">
      {updating && (
        <Group gap="xs" aria-live="polite">
          <Loader size="xs" />
          <Text size="xs" c="dimmed">
            Updating allocation paths...
          </Text>
        </Group>
      )}
      {stale && (
        <Group gap="xs" wrap="nowrap" aria-live="polite">
          <IconRefresh size={16} color="var(--pf-warn)" style={{ flexShrink: 0 }} />
          <Text size="sm" c="rust" fw={600}>
            {hasErrors
              ? "Inputs changed: fix the highlighted fields, then generate again."
              : "Inputs changed. Generate allocation paths to refresh this result."}
          </Text>
        </Group>
      )}
      {error && (
        <Text size="xs" c="red" fw={600} aria-live="polite">
          Generation failed. Try again.
        </Text>
      )}
      {/* A result for earlier inputs stays readable but is dimmed so it does not pass as current. */}
      <Stack
        gap="lg"
        style={{ opacity: stale ? STALE_OPACITY : 1 }}
        data-stale={stale || undefined}
      >
        {planNeedsAdjustment && (
          <Notice
            tone="warn"
            icon={<IconAlertTriangle size={18} />}
            title="High shortfall in this scenario"
          >
            In {SHORTFALL_HIGHLIGHT_THRESHOLD * 100}% or more of simulated retirements, the
            portfolio cannot pay the planned withdrawal in some year. In the model, a lower
            withdrawal rate, a larger maximum spending cut or a later retirement reduces this.
            Saving more does not, because the withdrawal grows with your balance.
          </Notice>
        )}

        {pick == null && (
          <Stack gap="xs" pt="md" style={{ borderTop: "1px solid var(--pf-warn)" }}>
            <Eyebrow>Comparison inconclusive</Eyebrow>
            <Group gap="sm" wrap="nowrap" align="center">
              <IconAlertTriangle size={24} color="var(--pf-warn)" style={{ flexShrink: 0 }} />
              <Title order={3} fz={{ base: 22, sm: 26 }} style={{ letterSpacing: "-0.01em" }}>
                CE income is tail-dominated
              </Title>
            </Group>
            <Text size="sm" c="dimmed" maw="46rem">
              Near-zero income in bad-luck paths overwhelms CE income, so it cannot reliably
              distinguish these allocations. Compare their shortfall rates below.
            </Text>
          </Stack>
        )}

        {showNeutralOptions ? (
          shown.map((kind) => (
            <Card
              key={kind}
              withBorder
              radius="md"
              padding="lg"
              style={{ borderTop: "1px solid var(--pf-ink)" }}
            >
              <Stack gap="md">
                <Title order={3} fz={{ base: 22, sm: 26 }} style={{ letterSpacing: "-0.01em" }}>
                  {titles[kind]}
                </Title>
                <ShapeSummary kind={kind} input={input} result={result} />
                <FundingLine stats={statsFor(kind)} withdrawalRate={withdrawalRate} />
                <OutcomeMetrics stats={statsFor(kind)} />
                {sameNote(kind) && (
                  <Text size="xs" c="dimmed">
                    {sameNote(kind)}
                  </Text>
                )}
              </Stack>
            </Card>
          ))
        ) : (
          <>
            {/* Primary — the model's preferred allocation, with its own outcomes inline. */}
            <Card
              withBorder
              radius="md"
              padding="md"
              style={{ borderTop: "1px solid var(--pf-ink)" }}
            >
              <Stack gap="md">
                <Stack gap="xs">
                  <Eyebrow>Model&apos;s preferred allocation</Eyebrow>
                  <Group gap="sm" wrap="nowrap" align="center">
                    <IconCheck size={28} color="var(--pf-accent)" style={{ flexShrink: 0 }} />
                    <Title
                      order={3}
                      fz={{ base: 26, sm: 34 }}
                      lh={1.1}
                      style={{ letterSpacing: "-0.02em" }}
                    >
                      {titles[pick]}
                    </Title>
                  </Group>
                </Stack>

                <ShapeSummary kind={pick} input={input} result={result} />
                <FundingLine stats={statsFor(pick)} withdrawalRate={withdrawalRate} />

                <OutcomeMetrics stats={statsFor(pick)} />

                <Text size="sm" c="dimmed" maw="46rem">
                  {reasonFor(pick)} Research output under this model&apos;s assumptions, not
                  personal advice.
                </Text>
              </Stack>
            </Card>

            {/* The alternatives, compact. */}
            {shown
              .filter((kind) => kind !== pick)
              .map((kind) => (
                <Card
                  key={kind}
                  withBorder
                  radius="md"
                  padding="md"
                  style={{ borderTop: "1px solid var(--pf-hairline)" }}
                >
                  <Stack gap="xs">
                    <Eyebrow>Alternative — {titles[kind]}</Eyebrow>
                    <ShapeSummary kind={kind} input={input} result={result} compact />
                    <OutcomeMetrics stats={statsFor(kind)} compact />
                    {sameNote(kind) && (
                      <Text size="xs" c="dimmed">
                        {sameNote(kind)}
                      </Text>
                    )}
                  </Stack>
                </Card>
              ))}
          </>
        )}

        <GlidePathChart
          input={input}
          result={result}
          showConstant={showNeutralOptions || !tailDominated.constant}
          showTwoNumber={
            shown.includes("twoNumber") && (showNeutralOptions || !tailDominated.twoNumber)
          }
        />
      </Stack>

      {onReroll && (
        <Group
          justify="space-between"
          align="center"
          gap="md"
          py="md"
          style={{ borderTop: "1px solid var(--pf-hairline)" }}
        >
          <Text size="sm" c="dimmed" style={{ flex: "1 1 16rem" }}>
            {seed > 0
              ? `Showing simulation sample #${seed + 1}. Compare it with the prior result to gauge stability.`
              : "Optional stability check: rerun the same plan with a different simulation sample."}
          </Text>
          <Button
            variant="default"
            size="sm"
            leftSection={<IconArrowsShuffle size={14} />}
            onClick={onReroll}
            loading={rerolling}
            disabled={updating || stale}
          >
            Test another simulation sample
          </Button>
        </Group>
      )}
    </Stack>
  );
}
