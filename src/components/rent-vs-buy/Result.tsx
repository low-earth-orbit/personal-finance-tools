import { useState } from "react";
import { Alert, Stack } from "@mantine/core";
import NetWorthChart from "./NetWorthChart";
import type { FieldErrors, UserInput } from "@/types";

interface ResultProps {
  userInput: UserInput;
  errors: FieldErrors;
}

export default function Result({ userInput, errors }: ResultProps) {
  const valid = Object.keys(errors).length === 0;
  // Keep the last valid inputs, so clearing a field to retype it dims the result instead of
  // tearing down the chart (and its worker) and rebuilding it from nothing.
  const [lastValid, setLastValid] = useState<UserInput | null>(valid ? userInput : null);
  if (valid && lastValid !== userInput) setLastValid(userInput);

  return (
    <Stack gap="md">
      {!valid && (
        <Alert color="gray" title="Incomplete inputs">
          {lastValid
            ? "Fix the highlighted fields to update the comparison. The result below is for your last complete inputs."
            : "Fix the highlighted fields to see the rent-vs-buy comparison."}
        </Alert>
      )}
      {lastValid && <NetWorthChart userInput={lastValid} stale={!valid} />}
    </Stack>
  );
}
