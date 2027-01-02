"use client";

import { Anchor, Container, Text } from "@mantine/core";
import Link from "next/link";
import type { MethodologyToolPath } from "@/utils/site";

/** Line under a tool's notes that leads to its public methodology page. */
export default function MethodologyLink({ tool }: { tool: MethodologyToolPath }) {
  return (
    <Container size="xl" mt="lg">
      <Text size="sm" c="dimmed">
        Want the details, or to reproduce the results yourself? Read the{" "}
        <Anchor component={Link} href={`/methodology${tool}`}>
          full methodology
        </Anchor>
        .
      </Text>
    </Container>
  );
}
