"use client";

import { Accordion, Button, Group, SegmentedControl, Stack, Switch, Text } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import SectionSummary, { summaryValue } from "@/components/shared/SectionSummary";
import FieldHeader from "@/components/shared/FieldHeader";
import UserInputFormItem from "@/components/shared/UserInputFormItem";
import FormResetButton from "@/components/shared/FormResetButton";
import { fieldRowClasses } from "@/components/shared/fieldRow";
import { formatCAD } from "@/utils/format";
import { HISTORY_DYNAMICS } from "@/utils/swr/presets";
import type { SwrReturnModel } from "@/utils/swr/types";
import { SUCCESS_RATE_PRESETS } from "@/utils/withdrawal-strategies/presets";
import { FIELD_CONSTRAINTS } from "@/utils/withdrawal-strategies/validation";
import type {
  RateMode,
  WithdrawalErrors,
  WithdrawalInput,
  WithdrawalInputKey,
  WithdrawalOptions,
} from "@/utils/withdrawal-strategies/types";
import type { FieldValue } from "@/types";

interface InputFormProps {
  input: WithdrawalInput;
  options: WithdrawalOptions;
  errors: WithdrawalErrors;
  onChange: (key: WithdrawalInputKey, value: FieldValue) => void;
  onOptionsChange: (options: WithdrawalOptions) => void;
  onReset: () => void;
}

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <Group gap={6} wrap="nowrap" align="flex-start">
      <IconAlertTriangle
        size={14}
        color="var(--pf-warn)"
        style={{ marginTop: 2, flexShrink: 0 }}
        aria-hidden
      />
      <Text size="xs" c="rust">
        {children}
      </Text>
    </Group>
  );
}

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export default function InputForm({
  input,
  options,
  errors,
  onChange,
  onOptionsChange,
  onReset,
}: InputFormProps) {
  const sameRate = options.rateMode === "same";
  const rateSummary = sameRate
    ? `${summaryValue(input.startRate)}% for all`
    : options.rateMode === "incomeSafe"
      ? `safe rates, cuts within ${summaryValue(input.maxCutPct)}%`
      : "each method's safe rate";
  const historical = options.returnModel === "historical";
  const isSameRate = (value: FieldValue, presetValue: number) =>
    typeof value === "number" && Math.abs(value - presetValue) < 0.001;

  const num = (key: WithdrawalInputKey) => {
    const c = FIELD_CONSTRAINTS[key];
    return {
      id: key,
      min: c.min,
      max: c.max,
      step: c.step,
      allowDecimal: !c.integer,
      value: input[key] as FieldValue,
      onChange: (value: FieldValue) => onChange(key, value),
      error: errors[key],
    };
  };

  // Negative correlations are valid, so this field must accept a minus sign.
  const correlation = { ...num("correlation"), allowNegative: true };

  // One decimal, so a stock share like 70.7 does not print 29.299999999999997.
  const bondPct =
    isNumber(input.equityPct) && input.equityPct >= 0 && input.equityPct <= 100
      ? +(100 - input.equityPct).toFixed(1)
      : null;
  const mix = `${summaryValue(input.equityPct)}/${bondPct ?? "—"}`;
  const firstYear =
    isNumber(input.startRate) && isNumber(input.portfolio)
      ? `${formatCAD((input.startRate / 100) * input.portfolio)} in year 1`
      : undefined;
  // The guardrails as shares of the portfolio, for a 4% start: 20% wide is 3.2% and 4.8%.
  const guardExample =
    isNumber(input.guardBandPct) && input.guardBandPct > 0 && input.guardBandPct < 100
      ? `Around a 4% start: cut above ${(4 * (1 + input.guardBandPct / 100)).toFixed(1)}% of the portfolio, raise below ${(4 * (1 - input.guardBandPct / 100)).toFixed(1)}%.`
      : undefined;
  // The Guyton-Klinger rule as published: every guardrails setting at its default.
  const fullRule =
    options.skipInflationRaise &&
    input.guardBandPct === 20 &&
    input.guardStepPct === 10 &&
    input.guardNoCutYears === 15 &&
    input.guardCutLimitPct === 100;

  return (
    <>
      <Accordion
        multiple
        defaultValue={["plan", "rate", "floor-ceiling", "dynamic-spending", "guardrails"]}
        variant="contained"
      >
        <Accordion.Item value="plan">
          <Accordion.Control>
            Portfolio and plan
            <SectionSummary>{`${mix} · ${summaryValue(input.years)} years · ${summaryValue(input.successRate)}% success`}</SectionSummary>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={0}>
              <UserInputFormItem
                {...num("equityPct")}
                label="Stocks"
                labelHelperText="The stock share of the portfolio. The rest is bonds, and the mix is rebalanced every year."
                suffix="%"
                additionalText={bondPct != null ? `${bondPct}% bonds` : undefined}
              />
              <UserInputFormItem
                {...num("years")}
                label="Retirement length"
                labelHelperText="How many years the money has to last, for example 30 for age 65 to 95."
                suffix=" years"
              />
              <UserInputFormItem
                {...num("portfolio")}
                label="Starting portfolio"
                labelHelperText="Only scales the dollar figures. The rates do not depend on it."
                prefix="$"
                thousandSeparator
              />
              <Stack gap={4} className={`${fieldRowClasses.frame} ${fieldRowClasses.block}`}>
                <FieldHeader
                  label="Success rate"
                  description="The share of markets in which the money lasts the whole retirement. It sets each method's safe rate."
                />
                <Button.Group aria-label="Success rate" mt={6} style={{ flexWrap: "wrap" }}>
                  {SUCCESS_RATE_PRESETS.map((rate) => (
                    <Button
                      key={rate}
                      variant={isSameRate(input.successRate, rate) ? "filled" : "default"}
                      size="sm"
                      aria-pressed={isSameRate(input.successRate, rate)}
                      onClick={() => onChange("successRate", rate)}
                    >
                      {rate}%
                    </Button>
                  ))}
                </Button.Group>
                {errors.successRate && <Warning>{errors.successRate}</Warning>}
              </Stack>
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>

        <Accordion.Item value="rate">
          <Accordion.Control>
            Starting withdrawal rate
            <SectionSummary>{rateSummary}</SectionSummary>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={0}>
              <Stack gap={4} className={`${fieldRowClasses.frame} ${fieldRowClasses.block}`}>
                <FieldHeader
                  label="Compare the methods at"
                  description="Their own safe rates show how much more a flexible method lets you start with. The cut-limited safe rates also keep income within the acceptable cut. The same rate shows what flexibility does to one starting income."
                />
                <SegmentedControl
                  aria-label="Compare the methods at"
                  value={options.rateMode}
                  onChange={(value) => onOptionsChange({ ...options, rateMode: value as RateMode })}
                  data={[
                    { value: "safe", label: "Safe rate" },
                    { value: "incomeSafe", label: "Cut-limited safe rate" },
                    { value: "same", label: "The same rate" },
                  ]}
                  size="sm"
                  mt={6}
                />
              </Stack>
              {sameRate && (
                <UserInputFormItem
                  {...num("startRate")}
                  label="Starting rate"
                  labelHelperText="The first-year withdrawal as a % of the starting portfolio, used for every method."
                  suffix="%"
                  additionalText={firstYear}
                />
              )}
              <UserInputFormItem
                {...num("maxCutPct")}
                label="Acceptable cut"
                description="The furthest income may fall below the first-year amount. For the cut-limited safe rate, a market in which it falls further counts as failed."
                suffix="%"
              />
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>

        <Accordion.Item value="floor-ceiling">
          <Accordion.Control>
            Floor and ceiling
            <SectionSummary>{`−${summaryValue(input.floorPct)}% to +${summaryValue(input.ceilingPct)}%`}</SectionSummary>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={0}>
              <Text size="xs" c="dimmed" className={fieldRowClasses.frame}>
                Each year you take the starting rate times what the portfolio is worth now, kept
                between a floor and a ceiling set from the first-year amount.
              </Text>
              <UserInputFormItem
                {...num("floorPct")}
                label="Floor"
                description="The furthest income can fall below the first-year amount."
                suffix="%"
              />
              <UserInputFormItem
                {...num("ceilingPct")}
                label="Ceiling"
                description="The furthest income can rise above the first-year amount."
                suffix="%"
              />
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>

        <Accordion.Item value="dynamic-spending">
          <Accordion.Control>
            Dynamic spending
            <SectionSummary>{`+${summaryValue(input.dynamicRaisePct)}% / −${summaryValue(input.dynamicCutPct)}% a year`}</SectionSummary>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={0}>
              <Text size="xs" c="dimmed" className={fieldRowClasses.frame}>
                Each year you take the starting rate times what the portfolio is worth now, but the
                amount moves only so far from last year&apos;s. The defaults are Vanguard&apos;s
                dynamic spending rule.
              </Text>
              <UserInputFormItem
                {...num("dynamicRaisePct")}
                label="Largest raise in a year"
                description="The furthest income can rise above last year's amount."
                suffix="%"
              />
              <UserInputFormItem
                {...num("dynamicCutPct")}
                label="Largest cut in a year"
                description="The furthest income can fall below last year's amount. Cuts in later years add to it."
                suffix="%"
              />
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>

        <Accordion.Item value="guardrails">
          <Accordion.Control>
            Guardrails
            <SectionSummary>{`±${summaryValue(input.guardBandPct)}% · ${summaryValue(input.guardStepPct)}% steps${fullRule ? " · full rule" : ""}`}</SectionSummary>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={0}>
              <Text size="xs" c="dimmed" className={fieldRowClasses.frame}>
                Each year you take last year&apos;s amount, unless it has become too large or too
                small a share of the portfolio. The defaults are the Guyton-Klinger rule.
              </Text>
              <UserInputFormItem
                {...num("guardBandPct")}
                label="Guardrail width"
                description="How far the withdrawal's share of the portfolio may drift from the starting rate before a change."
                suffix="%"
                additionalText={guardExample}
              />
              <UserInputFormItem
                {...num("guardStepPct")}
                label="Cut or raise"
                description="The size of each change when a guardrail is crossed."
                suffix="%"
              />
              <div className={`${fieldRowClasses.frame} ${fieldRowClasses.block}`}>
                <Switch
                  id="skipInflationRaise"
                  checked={options.skipInflationRaise}
                  onChange={(event) =>
                    onOptionsChange({ ...options, skipInflationRaise: event.currentTarget.checked })
                  }
                  label="Skip the inflation raise after a losing year"
                  // Mantine's label wraps the description too; keep the name to the label alone.
                  aria-label="Skip the inflation raise after a losing year"
                  description="No raise for inflation after a year in which the portfolio lost money, while the withdrawal is a larger share of the portfolio than the starting rate. In today's dollars that is a cut of about the inflation rate."
                  labelPosition="left"
                  // The ink primary has no dark-scheme thumb contrast on a switch; the accent does.
                  color="ledger"
                  styles={{
                    body: { justifyContent: "space-between" },
                    labelWrapper: { flex: 1 },
                    label: { fontSize: "0.9375rem", paddingInlineStart: 0 },
                    description: { paddingInlineStart: 0 },
                  }}
                />
              </div>
              <UserInputFormItem
                {...num("guardNoCutYears")}
                label="No cuts in the last"
                description="Guardrail cuts stop this many years before the end, when less is left to protect. A skipped inflation raise still applies. 0 allows cuts throughout."
                suffix=" years"
                additionalText={
                  isNumber(input.guardNoCutYears) &&
                  isNumber(input.years) &&
                  // The first year is the starting rate, so a cut needs a later year outside
                  // the no-cut years.
                  input.guardNoCutYears >= input.years - 1
                    ? "This covers every year after the first, so no guardrail cut is ever made."
                    : undefined
                }
              />
              <UserInputFormItem
                {...num("guardCutLimitPct")}
                label="Largest total cut"
                description="Income never falls further than this below the first-year amount. 100 means no limit, as in the original rule."
                suffix="%"
              />
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>

        <Accordion.Item value="assumptions">
          <Accordion.Control>
            Capital market assumptions
            <SectionSummary>{`stocks ${summaryValue(input.stockReturn)}% · bonds ${summaryValue(input.bondReturn)}% · ${summaryValue(input.inflationRate)}% inflation`}</SectionSummary>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={0}>
              <UserInputFormItem
                {...num("stockReturn")}
                label="Stock return"
                labelHelperText="Expected nominal compound (geometric) annual return of stocks, before inflation."
                suffix="%"
              />
              <UserInputFormItem
                {...num("stockVol")}
                label="Stock volatility"
                labelHelperText="Annual standard deviation of stock returns."
                suffix="%"
              />
              <UserInputFormItem
                {...num("bondReturn")}
                label="Bond return"
                labelHelperText="Expected nominal compound (geometric) annual return of bonds, before inflation."
                suffix="%"
              />
              <UserInputFormItem
                {...num("bondVol")}
                label="Bond volatility"
                labelHelperText="Annual standard deviation of bond returns."
                suffix="%"
              />
              {!historical && (
                <UserInputFormItem
                  {...correlation}
                  label="Stock-bond correlation"
                  labelHelperText="Correlation between stock and bond returns in the same year."
                />
              )}
              <Stack gap={4}>
                <UserInputFormItem {...num("inflationRate")} label="Inflation" suffix="%" />
                {isNumber(input.inflationRate) &&
                  (input.inflationRate > 2.5 || input.inflationRate < 2) && (
                    <Warning>
                      Most planners use 2–2.5% inflation assumptions.
                      {input.inflationRate > 2.5
                        ? " Higher rates can make your plan look more conservative."
                        : " Lower rates can make your plan look more feasible."}
                    </Warning>
                  )}
              </Stack>
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>

        <Accordion.Item value="dynamics">
          <Accordion.Control>
            Return dynamics
            <SectionSummary>
              {historical
                ? "historical sequences"
                : `simulated · VR(10) ${summaryValue(input.stockVr)} stocks / ${summaryValue(input.bondVr)} bonds`}
            </SectionSummary>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={0}>
              <Stack gap={4} className={`${fieldRowClasses.frame} ${fieldRowClasses.block}`}>
                <FieldHeader
                  label="Return model"
                  description="Simulated draws each year from your inputs. Historical sequences replays runs of real years from 16 countries (1871–2020), rescaled to your returns and volatilities."
                />
                <SegmentedControl
                  aria-label="Return model"
                  value={options.returnModel}
                  onChange={(value) =>
                    onOptionsChange({ ...options, returnModel: value as SwrReturnModel })
                  }
                  data={[
                    { value: "simulated", label: "Simulated" },
                    { value: "historical", label: "Historical sequences" },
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
                    description="Variance ratio over 10 years. Below 1: a bad decade tends to be followed by recovery. 1 means independent years."
                  />
                  <UserInputFormItem
                    {...num("bondVr")}
                    label="Bond VR(10)"
                    description="Above 1: bond returns persist, so a bad decade tends to continue. 1 means independent years."
                  />
                </>
              )}
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>
      </Accordion>
      <FormResetButton onReset={onReset} mb={0} />
    </>
  );
}
