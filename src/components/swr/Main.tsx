"use client";

import { useEffect, useRef, useState } from "react";
import { Container, Grid } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import InputForm from "./InputForm";
import Result from "./Result";
import ColumnHeader from "@/components/shared/ColumnHeader";
import layout from "@/components/shared/TwoColumn.module.css";
import { DEFAULTS } from "@/utils/swr/presets";
import { computeSwrTable } from "@/utils/swr/engine";
import {
  DEFAULT_RETURN_MODEL,
  loadInput,
  loadReturnModel,
  saveInput,
  saveReturnModel,
} from "@/utils/swr/storage";
import { FIELD_CONSTRAINTS, validateSwrInput } from "@/utils/swr/validation";
import type {
  SwrInput,
  SwrInputKey,
  SwrResult,
  SwrReturnModel,
  SwrWorkerResponse,
} from "@/utils/swr/types";
import { fieldValue } from "@/utils/fieldValue";
import type { FieldValue } from "@/types";

// Without Worker support (e.g. the unit-test DOM), compute on the main thread instead.
const hasWorker = typeof Worker !== "undefined";

export default function Main() {
  const [input, setInput] = useState<SwrInput>(() => loadInput());
  const [returnModel, setReturnModel] = useState<SwrReturnModel>(() => loadReturnModel());
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const [workerResult, setWorkerResult] = useState<SwrResult | null>(null);
  const [workerFailed, setWorkerFailed] = useState(false);

  const errors = validateSwrInput(input, returnModel);

  // The simulation is heavier than a single keystroke, so debounce the inputs that drive it.
  // Field errors still track the live input for instant feedback.
  const [debouncedInput] = useDebouncedValue(input, 150);
  const debouncedValid = Object.keys(validateSwrInput(debouncedInput, returnModel)).length === 0;

  // Drop the last table when inputs turn invalid, so a later valid edit shows the loader
  // rather than a table computed for older inputs (render-time state adjustment).
  const [prevValid, setPrevValid] = useState(debouncedValid);
  if (prevValid !== debouncedValid) {
    setPrevValid(debouncedValid);
    if (!debouncedValid) setWorkerResult(null);
  }

  useEffect(() => {
    if (!hasWorker) return;
    const worker = new Worker(new URL("../../workers/swrWorker.ts", import.meta.url));
    worker.onmessage = (event: MessageEvent<SwrWorkerResponse>) => {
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
      returnModel,
    });
  }, [debouncedInput, debouncedValid, returnModel]);

  // While a newer request is in flight the previous table stays on screen.
  const onMainThread = !hasWorker || workerFailed;
  const result = !debouncedValid
    ? null
    : onMainThread
      ? computeSwrTable(debouncedInput, { returnModel })
      : workerResult;
  const loading = debouncedValid && result == null;

  function handleChange(key: SwrInputKey, value: FieldValue) {
    setInput((prev) => {
      // Keep "" and a half-typed negative number as text while editing; validation flags it.
      const next = { ...prev, [key]: fieldValue(value) } as SwrInput;
      saveInput(next);
      return next;
    });
  }

  function handleReturnModelChange(model: SwrReturnModel) {
    setReturnModel(model);
    saveReturnModel(model);
  }

  function handleReset() {
    const fresh: SwrInput = { ...DEFAULTS };
    setInput(fresh);
    saveInput(fresh);
    handleReturnModelChange(DEFAULT_RETURN_MODEL);
  }

  return (
    <Container size="xl" pb="xl">
      <Grid gap="xl">
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <div className={layout.inputs}>
            <ColumnHeader title="Inputs" />
            <InputForm
              input={input}
              returnModel={returnModel}
              errors={errors}
              onChange={handleChange}
              onReturnModelChange={handleReturnModelChange}
              onReset={handleReset}
            />
          </div>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 7 }} className={layout.result} id="result">
          <ColumnHeader title="Result" note="Updates as you change inputs" />
          <Result
            input={input}
            result={result}
            loading={loading}
            invalidLabels={(Object.keys(errors) as SwrInputKey[]).map(
              (key) => FIELD_CONSTRAINTS[key].label,
            )}
          />
        </Grid.Col>
      </Grid>
    </Container>
  );
}
