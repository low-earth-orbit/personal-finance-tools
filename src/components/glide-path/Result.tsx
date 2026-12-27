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
  pickRecommendation,
  SHORTFALL_HIGHLIGHT_THRESHOLD,
  SIMPLICITY_CE_THRESHOLD,
  SIMPLICITY_SHORTFALL_THRESHOLD,
} from "@/utils/glide-path/recommendation";
import { MIN_GUARANTEED_INCOME } from "@/utils/glide-path/presets";
import type { GlidePathInput, GlidePathResult, SlopeDir } from "@/utils/glide-path/types";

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

const SAME_ALLOCATION_NOTE = "The optimized glide path is this same constant allocation.";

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

/** One-line description of an allocation's shape: glide-path badges or the flat-weight sentence. */
function ShapeSummary({
  kind,
  input,
  result,
  flatPct,
  compact = false,
}: {
  kind: "glide" | "constant";
  input: GlidePathInput;
  result: GlidePathResult;
  flatPct: number;
  compact?: boolean;
}) {
  if (kind === "glide") {
    return <GlideShape input={input} result={result} compact={compact} />;
  }
  const bonds = 100 - flatPct;
  const mix = bonds >= 0 ? `${flatPct}% stocks / ${bonds}% bonds` : `${flatPct}% equity`;
  return (
    <Text size="sm" c="dimmed">
      Hold {mix} at every age
      {compact ? "." : " — the simplest schedule to follow."}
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

interface OptionStats {
  /** Median balance at retirement, which the first-year withdrawal is a share of. */
  retirementBalance: number;
  ceIncome: number;
  ceDegenerate: boolean;
  /** Guaranteed income starts after retirement. */
  waitsForGuaranteed: boolean;
  /** It does, and it is more than the median first-year withdrawal. */
  lowIncomeAtFirst: boolean;
  /** CE including the bequest term; shown only when a bequest weight is set. */
  welfareCe: number | null;
  medianIncome: number;
  badCaseIncome: number;
  shortfall: number;
  medianBequest: number;
}

/** The balance one option reaches at retirement, and the first withdrawal it pays for. */
function FundingLine({ stats, withdrawalRate }: { stats: OptionStats; withdrawalRate: number }) {
  return (
    <Text size="sm" c="dimmed">
      Median balance at retirement ≈ {formatCAD(stats.retirementBalance)} · First-year withdrawal at{" "}
      {withdrawalRate}% ≈ {formatCAD((stats.retirementBalance * withdrawalRate) / 100)}
    </Text>
  );
}

/** Note under CE income: what sets the score. */
function ceNote(stats: OptionStats): string {
  if (stats.ceDegenerate) return "bad tails overwhelm the score";
  if (stats.welfareCe != null) return `${formatCAD(stats.welfareCe)}/yr including what you leave`;
  // The lowest-income years set the score: those after a portfolio runs out, even in few paths, or
  // those before guaranteed income starts. The second kind dominates when the median withdrawal is
  // below guaranteed income; above it either can, so the note names neither.
  const pulledDown = stats.ceIncome < CE_PULLED_DOWN * stats.medianIncome;
  if (pulledDown && stats.lowIncomeAtFirst) {
    return "pulled down by the years before guaranteed income starts";
  }
  if (pulledDown && stats.waitsForGuaranteed) return "pulled down by the lowest-income years";
  if (pulledDown && stats.shortfall > 0) {
    return stats.shortfall < SHORTFALL_HIGHLIGHT_THRESHOLD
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
  const shortfallValue = `${(stats.shortfall * 100).toFixed(1)}%`;
  const bequestValue = formatCAD(stats.medianBequest);
  const shortfallFlag = stats.shortfall >= SHORTFALL_HIGHLIGHT_THRESHOLD;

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

  const reco = pickRecommendation(input, result);
  const flatPct = Math.round(result.flatEquityPct);
  const incomeDegenerate = reco.glideBad;
  const flatDegenerate = reco.flatBad;
  const showWelfare = result.params.bequestWeight > 0;
  const { guaranteed, guaranteedDelay, withdrawalRate } = result.params;
  const waitsForGuaranteed = guaranteedDelay > 0;
  const lowIncomeAtFirst = (retirementBalance: number) =>
    waitsForGuaranteed && (retirementBalance * withdrawalRate) / 100 < guaranteed;

  const glide = {
    kind: "glide" as const,
    title: "Optimized glide path",
    stats: {
      retirementBalance: result.medianRetirementBalance,
      ceIncome: result.ceIncome,
      ceDegenerate: incomeDegenerate,
      waitsForGuaranteed,
      lowIncomeAtFirst: lowIncomeAtFirst(result.medianRetirementBalance),
      welfareCe: showWelfare ? result.welfareCe : null,
      medianIncome: result.medianIncome,
      badCaseIncome: result.badCaseIncome,
      shortfall: result.depletion,
      medianBequest: result.medianBequest,
    },
  };
  const constant = {
    kind: "constant" as const,
    title: `Constant ${flatPct}% equity`,
    stats: {
      retirementBalance: result.flatMedianRetirementBalance,
      ceIncome: result.flatCeIncome,
      ceDegenerate: flatDegenerate,
      waitsForGuaranteed,
      lowIncomeAtFirst: lowIncomeAtFirst(result.flatMedianRetirementBalance),
      welfareCe: showWelfare ? result.flatWelfareCe : null,
      medianIncome: result.flatMedianIncome,
      badCaseIncome: result.flatBadCaseIncome,
      shortfall: result.flatDepletion,
      medianBequest: result.flatMedianBequest,
    },
  };
  // The optimizer often settles on one weight for every step (flexible spending, high withdrawal
  // rates). The glide path and the constant allocation are then the same schedule with the same
  // outcomes, so it is shown once.
  const glideIsConstant = result.equityByYear.every(
    (w) => Math.abs(w * 100 - result.flatEquityPct) < 1e-6,
  );
  const primary = reco.preferConstant ? constant : glide;
  const secondary = reco.preferConstant ? glide : constant;
  const planNeedsAdjustment =
    !reco.inconclusive && primary.stats.shortfall >= SHORTFALL_HIGHLIGHT_THRESHOLD;
  const showNeutralOptions = reco.inconclusive || planNeedsAdjustment;

  const reasonText = glideIsConstant
    ? SAME_ALLOCATION_NOTE
    : reco.preferConstant
      ? reco.glideBad
        ? "The model prefers the constant allocation because the glide path's CE income is tail-dominated."
        : `The model prefers the constant allocation because the optimized glide path is not clearly better (within ${SIMPLICITY_CE_THRESHOLD * 100}% on CE income and ${SIMPLICITY_SHORTFALL_THRESHOLD * 100} point on shortfall).`
      : reco.flatBad
        ? "The model prefers the glide path because the constant allocation's CE income is tail-dominated."
        : "The model prefers the glide path because the constant allocation trails it.";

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

        {reco.inconclusive && (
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
          (glideIsConstant ? [constant] : [glide, constant]).map((option) => (
            <Card
              key={option.kind}
              withBorder
              radius="md"
              padding="lg"
              style={{ borderTop: "1px solid var(--pf-ink)" }}
            >
              <Stack gap="md">
                <Title order={3} fz={{ base: 22, sm: 26 }} style={{ letterSpacing: "-0.01em" }}>
                  {option.title}
                </Title>
                <ShapeSummary kind={option.kind} input={input} result={result} flatPct={flatPct} />
                <FundingLine stats={option.stats} withdrawalRate={result.params.withdrawalRate} />
                <OutcomeMetrics stats={option.stats} />
                {glideIsConstant && (
                  <Text size="xs" c="dimmed">
                    {SAME_ALLOCATION_NOTE}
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
                      {primary.title}
                    </Title>
                  </Group>
                </Stack>

                <ShapeSummary kind={primary.kind} input={input} result={result} flatPct={flatPct} />
                <FundingLine stats={primary.stats} withdrawalRate={result.params.withdrawalRate} />

                <OutcomeMetrics stats={primary.stats} />

                <Text size="sm" c="dimmed" maw="46rem">
                  {reasonText} Research output under this model&apos;s assumptions, not personal
                  advice.
                </Text>
              </Stack>
            </Card>

            {/* Secondary — the alternative, compact. */}
            {!glideIsConstant && (
              <Card
                withBorder
                radius="md"
                padding="md"
                style={{ borderTop: "1px solid var(--pf-hairline)" }}
              >
                <Stack gap="xs">
                  <Eyebrow>Alternative — {secondary.title}</Eyebrow>
                  <ShapeSummary
                    kind={secondary.kind}
                    input={input}
                    result={result}
                    flatPct={flatPct}
                    compact
                  />
                  <OutcomeMetrics stats={secondary.stats} compact />
                </Stack>
              </Card>
            )}
          </>
        )}

        <GlidePathChart
          input={input}
          result={result}
          showConstant={showNeutralOptions || !flatDegenerate}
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
