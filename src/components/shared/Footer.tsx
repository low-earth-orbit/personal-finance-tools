"use client";

import { Anchor, Container, Stack, Text } from "@mantine/core";
import Link from "next/link";

const Footer = () => {
  const currentYear = new Date().getFullYear();

  return (
    <Container component="footer" size="xl" mt={64}>
      <Stack gap="xs" pt="xl" pb={48} style={{ borderTop: "1px solid var(--pf-ink)" }}>
        <Text size="sm" c="dimmed">
          Not financial advice — general educational information, provided as-is.
        </Text>
        <Text size="sm" c="dimmed">
          © 2023–{currentYear}{" "}
          <Anchor href="https://leohong.dev" target="_blank" rel="noreferrer">
            Leo Hong
          </Anchor>{" "}
          ·{" "}
          <Anchor component={Link} href="/methodology">
            Methodology
          </Anchor>
        </Text>
      </Stack>
    </Container>
  );
};

export default Footer;
