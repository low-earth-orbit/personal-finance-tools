import { Text } from "@mantine/core";

export type AppStatus = "coming-soon" | "preview" | "new" | "updated";

const STATUS_STYLES: Record<AppStatus, { label: string; color: string }> = {
  "coming-soon": { label: "Coming soon", color: "dimmed" },
  preview: { label: "Preview", color: "var(--pf-warn)" },
  new: { label: "New", color: "var(--pf-accent)" },
  updated: { label: "Updated", color: "var(--pf-ink)" },
};

/** A tool's status as a plain coloured word. */
export default function StatusBadge({ status }: { status: AppStatus }) {
  const { label, color } = STATUS_STYLES[status];

  return (
    <Text span fz="0.9375rem" c={color}>
      {label}
    </Text>
  );
}
