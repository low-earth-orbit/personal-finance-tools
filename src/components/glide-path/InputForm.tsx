"use client";

import { Accordion, Button, Popover, SegmentedControl, Stack, Text } from "@mantine/core";
import { IconChartLine } from "@tabler/icons-react";
import SectionSummary, { summaryValue } from "@/components/shared/SectionSummary";
import { formatCADCompact } from "@/utils/format";
import UserInputFormItem from "@/components/shared/UserInputFormItem";
import FieldHeader from "@/components/shared/FieldHeader";
import { fieldRowClasses } from "@/components/shared/fieldRow";
import { GAMMA_PRESETS, INTERVAL_OPTIONS } from "@/utils/glide-path/presets";
import { FIELD_CONSTRAINTS } from "@/utils/glide-path/validation";
import { HISTORY_DYNAMICS } from "@/utils/swr/presets";
import type {
  GlidePathErrors,
  GlidePathInput,
  GlidePathInputKey,
  GlidePathReturnMode,
} from "@/utils/glide-path/types";
import type { FieldValue } from "@/types";
import FormResetButton from "../shared/FormResetButton";

interface InputFormProps {
  input: GlidePathInput;
  errors: GlidePathErrors;
  returnMode: GlidePathReturnMode;
  onChange: (key: GlidePathInputKey, value: FieldValue) => void;
  onReturnModeChange: (mode: GlidePathReturnMode) => void;
  onReset: () => void;
  onGenerate: () => void;
  generating: boolean;
}

export default function InputForm({
  input,
  errors,
  returnMode,
  onChange,
  onReturnModeChange,
  onReset,
  onGenerate,
  generating,
}: InputFormProps) {
  const bind = (key: GlidePathInputKey) => (value: FieldValue) => onChange(key, value);

  const isSame = (value: FieldValue, target: number) =>
    typeof value === "number" && Math.abs(value - target) < 1e-6;

  const num = (key: GlidePathInputKey) => {
    const c = FIELD_CONSTRAINTS[key];
    return {
      id: key,
      min: c.min,
      max: c.max,
      step: c.step,
      value: input[key] as FieldValue,
      onChange: bind(key),
      error: errors[key],
    };
  };

  const constantDollar = input.floorPct === 0 && input.ceilingPct === 0;
  const limitsSummary = constantDollar
    ? "fixed withdrawals"
    : `−${summaryValue(input.floorPct)}% to +${summaryValue(input.ceilingPct)}%`;
  const historical = returnMode === "forward-block";
  const modelSummary = historical
    ? "historical sequences"
    : `simulated · VR(10) ${summaryValue(input.stockVr)} stocks / ${summaryValue(input.bondVr)} bonds`;
  const isCustomGamma = !GAMMA_PRESETS.some((gamma) => isSame(input.gamma, gamma));
  const leveraged = typeof input.maxEquityPct === "number" && input.maxEquityPct > 100;
  const gammaDescription =
    "How much you dislike uncertain retirement spending. 1 to 2 = very aggressive, 3 to 5 = moderate, 6 to 10 = very cautious." +
    (constantDollar
      ? " With no spending cuts or raises, γ mostly changes the working years: in retirement the allocation is driven by avoiding years the portfolio cannot pay."
      : "");

  return (
    <>
      <Accordion multiple defaultValue={["you", "retirement"]} variant="contained">
        <Accordion.Item value="you">
          <Accordion.Control>
            About you
            <SectionSummary>{`age ${summaryValue(input.startAge)} → ${summaryValue(input.retirementAge)} · ${summaryValue(input.startSavings, formatCADCompact)} saved`}</SectionSummary>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={0}>
              <UserInputFormItem
                {...num("startAge")}
                label="Current age"
                suffix=" yrs"
                allowDecimal={false}
              />
              <UserInputFormItem
                {...num("retirementAge")}
                label="Retirement age"
                suffix=" yrs"
                allowDecimal={false}
              />
              <UserInputFormItem
                {...num("startSavings")}
                label="Current savings"
                prefix="$"
                thousandSeparator
              />
              <UserInputFormItem
                {...num("annualContribution")}
                label="Annual savings"
                labelHelperText="Real $ added to the portfolio each year while working."
                prefix="$"
                thousandSeparator
              />
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>

        <Accordion.Item value="retirement">
          <Accordion.Control>
            Retirement income
            <SectionSummary>{`${summaryValue(input.withdrawalRate)}% withdrawal · to age ${summaryValue(input.planningAge)}`}</SectionSummary>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={0}>
              <UserInputFormItem
                {...num("withdrawalRate")}
                label="Withdrawal rate"
                labelHelperText="The share of your balance at retirement that you withdraw in the first year. Later years take the same amount in today's dollars, unless you allow spending cuts or raises under Spending & risk. Guaranteed income is paid on top."
                suffix="%"
              />
              <UserInputFormItem
                {...num("planningAge")}
                label="Plan until"
                allowDecimal={false}
                labelHelperText="The age your money should last to (life expectancy). 95 is a common horizon."
                suffix=" yrs"
              />
              <UserInputFormItem
                {...num("guaranteedIncome")}
                label="Guaranteed income"
                labelHelperText="Annual CPP, OAS, DB pension, and other lifetime income once it starts, in today's dollars."
                prefix="$"
                thousandSeparator
              />
              <UserInputFormItem
                {...num("guaranteedStartAge")}
                label="Guaranteed income starts at"
                allowDecimal={false}
                labelHelperText="If this is after your retirement age, you live on the withdrawals alone until then, so income is lower in those years. At or before retirement means it is paid from retirement."
                suffix=" yrs"
              />
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>

        <Accordion.Item value="prefs">
          <Accordion.Control>
            Spending &amp; risk
            <SectionSummary>{`${limitsSummary} · γ ${summaryValue(input.gamma)} · β ${summaryValue(input.beta)}`}</SectionSummary>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={0}>
              <Text size="xs" c="dimmed" className={fieldRowClasses.frame}>
                Each year you withdraw your rate times what the portfolio is worth now, kept between
                a floor and a ceiling set from the first-year amount. With both at 0%, you withdraw
                the first-year amount every year. This is the floor and ceiling method of the
                Withdrawal Strategies tool.
              </Text>
              <UserInputFormItem
                {...num("floorPct")}
                label="Maximum spending cut"
                description="The furthest withdrawals can fall below the first-year amount."
                suffix="%"
              />
              <UserInputFormItem
                {...num("ceilingPct")}
                label="Maximum spending raise"
                description="The furthest withdrawals can rise above the first-year amount."
                suffix="%"
              />

              <Stack gap={4} className={`${fieldRowClasses.frame} ${fieldRowClasses.block}`}>
                <FieldHeader label="Risk aversion (γ)" description={gammaDescription} />
                <Button.Group mt={6} aria-label="Risk aversion" style={{ flexWrap: "wrap" }}>
                  {GAMMA_PRESETS.map((g) => (
                    <Button
                      key={g}
                      variant={isSame(input.gamma, g) ? "filled" : "default"}
                      size="sm"
                      aria-pressed={isSame(input.gamma, g)}
                      onClick={() => onChange("gamma", g)}
                    >
                      {g}
                    </Button>
                  ))}
                  <Popover width={220} position="bottom-start" withArrow shadow="md">
                    <Popover.Target>
                      <Button
                        variant={isCustomGamma ? "filled" : "default"}
                        size="sm"
                        aria-pressed={isCustomGamma}
                      >
                        Custom
                      </Button>
                    </Popover.Target>
                    <Popover.Dropdown>
                      <UserInputFormItem
                        {...num("gamma")}
                        label="Custom risk aversion"
                        layout="stacked"
                      />
                    </Popover.Dropdown>
                  </Popover>
                </Button.Group>
              </Stack>
              <UserInputFormItem
                {...num("beta")}
                label="Time preference (β)"
                description="How much you value spending later in retirement compared with earlier years. 1.0 = value every year equally, 0.98 = balanced, 0.95 = strongly favour earlier years."
                step={0.005}
              />
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>

        <Accordion.Item value="engine">
          <Accordion.Control>
            Simulation
            <SectionSummary>{`${modelSummary} · ${summaryValue(input.interval)}-year steps · ${summaryValue(input.numPaths, (n) => n.toLocaleString())} paths · max ${summaryValue(input.maxEquityPct)}%`}</SectionSummary>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={0}>
              <Stack gap={4} className={`${fieldRowClasses.frame} ${fieldRowClasses.block}`}>
                <FieldHeader
                  label="Return model"
                  description="Simulated (the default) draws yearly returns from our forward capital-market assumptions, with the memory you set below. Historical sequences replays real multi-year return sequences rescaled to the same assumptions, which keeps patterns such as recoveries after crashes and inflation decades. The two can disagree on the equity level, so compare both."
                />
                <SegmentedControl
                  value={returnMode}
                  onChange={(v) => onReturnModeChange(v as GlidePathReturnMode)}
                  data={[
                    { value: "simulated", label: "Simulated" },
                    { value: "forward-block", label: "Historical sequences" },
                  ]}
                  size="sm"
                  mt={6}
                />
              </Stack>
              {historical ? (
                <Text size="xs" c="dimmed" className={fieldRowClasses.frame}>
                  History sets the stock-bond correlation ({HISTORY_DYNAMICS.correlation}) and the
                  memory, VR(10): {HISTORY_DYNAMICS.stockVr} stocks, {HISTORY_DYNAMICS.bondVr}{" "}
                  bonds.
                </Text>
              ) : (
                <>
                  <UserInputFormItem
                    {...num("stockVr")}
                    label="Stock VR(10)"
                    description="Variance ratio over 10 years. Below 1: bad years tend to be partly made up later. 1 means independent years."
                  />
                  <UserInputFormItem
                    {...num("bondVr")}
                    label="Bond VR(10)"
                    description="Above 1: bond returns persist, so bad years tend to come in runs. 1 means independent years."
                  />
                </>
              )}
              <Stack gap={4} className={`${fieldRowClasses.frame} ${fieldRowClasses.block}`}>
                <FieldHeader
                  label="Glide step"
                  description="How many years the glide path holds each equity weight before it can change. Shorter steps give a finer path, but take longer to run and follow simulation noise more."
                />
                <SegmentedControl
                  aria-label="Glide step"
                  value={String(input.interval)}
                  onChange={(v) => onChange("interval", Number(v))}
                  data={INTERVAL_OPTIONS.map((years) => ({
                    value: String(years),
                    label: years === 1 ? "1 year" : `${years} years`,
                  }))}
                  size="sm"
                  mt={6}
                />
              </Stack>
              <Stack gap={0}>
                <UserInputFormItem
                  {...num("maxEquityPct")}
                  label="Max equity"
                  labelHelperText="The most equity the optimizer may use, before and during retirement. Above 100% means borrowing to invest."
                  suffix="%"
                />
                <UserInputFormItem
                  {...num("numPaths")}
                  label="Monte Carlo paths"
                  labelHelperText="The number of simulated market histories. More paths give steadier results but take longer."
                  thousandSeparator
                />
                {leveraged && (
                  <UserInputFormItem
                    {...num("borrowCost")}
                    label="Real cost of borrowing"
                    labelHelperText="Your real (after-inflation) borrowing rate."
                    suffix="%"
                  />
                )}
              </Stack>
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>
      </Accordion>

      <Button
        fullWidth
        size="md"
        leftSection={<IconChartLine size={18} />}
        onClick={onGenerate}
        loading={generating}
        disabled={generating || Object.keys(errors).length > 0}
        mt="sm"
      >
        Generate allocation paths
      </Button>
      <FormResetButton onReset={onReset} mb={0} />
    </>
  );
}
