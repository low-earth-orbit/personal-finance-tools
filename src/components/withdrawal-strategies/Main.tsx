"use client";

import { useEffect, useRef, useState } from "react";
import { Container, Grid } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import InputForm from "./InputForm";
import Result from "./Result";
import ColumnHeader from "@/components/shared/ColumnHeader";
import layout from "@/components/shared/TwoColumn.module.css";
import { computeWithdrawalComparison } from "@/utils/withdrawal-strategies/engine";
import { DEFAULT_OPTIONS, DEFAULTS } from "@/utils/withdrawal-strategies/presets";
import {
  loadInput,
  loadOptions,
  saveInput,
  saveOptions,
} from "@/utils/withdrawal-strategies/storage";
import {
  FIELD_CONSTRAINTS,
  validateWithdrawalInput,
} from "@/utils/withdrawal-strategies/validation";
import type {
  WithdrawalInput,
  WithdrawalInputKey,
  WithdrawalOptions,
  WithdrawalResult,
  WithdrawalWorkerResponse,
} from "@/utils/withdrawal-strategies/types";
import type { FieldValue } from "@/types";

// Without Worker support (e.g. the unit-test DOM), compute on the main thread instead.
const hasWorker = typeof Worker !== "undefined";

export default function Main() {
  const [input, setInput] = useState<WithdrawalInput>(() => loadInput());
  const [options, setOptions] = useState<WithdrawalOptions>(() => loadOptions());
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const [workerResult, setWorkerResult] = useState<WithdrawalResult | null>(null);
  const [workerFailed, setWorkerFailed] = useState(false);

  const errors = validateWithdrawalInput(input, options.rateMode, options.returnModel);

  // The simulation is heavier than a single keystroke, so debounce the inputs that drive it.
  // Field errors still track the live input for instant feedback.
  const [debouncedInput] = useDebouncedValue(input, 150);
  const debouncedValid =
    Object.keys(validateWithdrawalInput(debouncedInput, options.rateMode, options.returnModel))
      .length === 0;

  // Drop the last result when inputs turn invalid, so a later valid edit shows the loader
  // rather than a result computed for older inputs (render-time state adjustment).
  const [prevValid, setPrevValid] = useState(debouncedValid);
  if (prevValid !== debouncedValid) {
    setPrevValid(debouncedValid);
    if (!debouncedValid) setWorkerResult(null);
  }

  useEffect(() => {
    if (!hasWorker) return;
    const worker = new Worker(new URL("../../workers/withdrawalWorker.ts", import.meta.url));
    worker.onmessage = (event: MessageEvent<WithdrawalWorkerResponse>) => {
      const { requestId, result } = event.data;
      if (requestId === requestIdRef.current) setWorkerResult(result);
    };
    // A worker that fails to load or throws falls back to the main thread.
    worker.onerror = () => setWorkerFailed(true);
    workerRef.current = worker;
    return () => worker.terminate();
  }, []);

  useEffect(() => {
    // Bumping the id on invalid input also drops any reply still in flight.
    requestIdRef.current += 1;
    if (!workerRef.current || !debouncedValid) return;
    workerRef.current.postMessage({
      requestId: requestIdRef.current,
      input: debouncedInput,
      options,
    });
  }, [debouncedInput, debouncedValid, options]);

  // While a newer request is in flight the previous result stays on screen.
  const onMainThread = !hasWorker || workerFailed;
  const result = !debouncedValid
    ? null
    : onMainThread
      ? computeWithdrawalComparison(debouncedInput, options)
      : workerResult;
  const loading = debouncedValid && result == null;

  function handleChange(key: WithdrawalInputKey, value: FieldValue) {
    setInput((prev) => {
      // Keep "" while editing (mirrors the other tools); validation flags it.
      const next = { ...prev, [key]: value === "" ? value : +value } as WithdrawalInput;
      saveInput(next);
      return next;
    });
  }

  function handleOptionsChange(next: WithdrawalOptions) {
    setOptions(next);
    saveOptions(next);
  }

  function handleReset() {
    const fresh: WithdrawalInput = { ...DEFAULTS };
    setInput(fresh);
    saveInput(fresh);
    handleOptionsChange({ ...DEFAULT_OPTIONS });
  }

  return (
    <Container size="xl" pb="xl">
      <Grid gap="xl">
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <ColumnHeader title="Inputs" />
          <InputForm
            input={input}
            options={options}
            errors={errors}
            onChange={handleChange}
            onOptionsChange={handleOptionsChange}
            onReset={handleReset}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 7 }} className={layout.result} id="result">
          <ColumnHeader title="Result" note="Updates as you change inputs" />
          <Result
            portfolio={typeof input.portfolio === "number" ? input.portfolio : 0}
            result={result}
            loading={loading}
            invalidLabels={(Object.keys(errors) as WithdrawalInputKey[]).map(
              (key) => FIELD_CONSTRAINTS[key].label,
            )}
          />
        </Grid.Col>
      </Grid>
    </Container>
  );
}
