import type { ReactNode } from "react";
import classes from "./methodology.module.css";

/**
 * Building blocks of the public methodology pages. They are server components that render plain
 * HTML, so the text and every figure are in the page source and need no JavaScript to read.
 *
 * In page text, type typographic characters (’ “ ”) instead of HTML entities: an entity in a run
 * that follows an inline element drops the run's leading space in this toolchain.
 */

export interface SectionDef {
  id: string;
  title: string;
  body: ReactNode;
}

/** Formulas, one per line, shown as typed. */
export function Formula({ children }: { children: string }) {
  return <pre className={classes.formula}>{children}</pre>;
}

export function DataTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: readonly string[];
  rows: readonly (readonly ReactNode[])[];
}) {
  return (
    // Focusable so a keyboard user can scroll a wide table.
    <div className={classes.tableScroll} tabIndex={0} role="region" aria-label={caption}>
      <table className={classes.table}>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {head.map((cell) => (
              <th key={cell} scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) =>
                j === 0 ? (
                  <th key={j} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={j}>{cell}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export type Unit = "$" | "%" | "years" | "age" | "";

/** One documented input: on-screen label, unit and what the model does with it. */
export type InputDoc = readonly [label: string, unit: Unit, meaning: string];

interface Limits {
  min?: number;
  max?: number;
}

export function withUnit(value: number, unit: Unit): string {
  const text = Math.abs(value).toLocaleString("en-CA", { maximumFractionDigits: 4 });
  const sign = value < 0 ? "-" : "";
  if (unit === "$") return `${sign}$${text}`;
  if (unit === "%") return `${sign}${text}%`;
  if (unit === "years") return `${sign}${text} ${value === 1 ? "year" : "years"}`;
  return `${sign}${text}`;
}

function rangeText(limits: Limits | undefined, unit: Unit): string {
  if (!limits || (limits.min == null && limits.max == null)) return "–";
  if (limits.max == null) return `${withUnit(limits.min!, unit)} or more`;
  if (limits.min == null) return `up to ${withUnit(limits.max, unit)}`;
  // "1 to 30 years", but "5% to 10%".
  return `${withUnit(limits.min, unit === "years" ? "" : unit)} to ${withUnit(limits.max, unit)}`;
}

/** Input reference built from the tool's own defaults and limits, so it cannot drift from them. */
export function InputTable<K extends string>({
  docs,
  defaults,
  limits,
  caption = "Inputs, defaults and accepted ranges",
}: {
  docs: Record<K, InputDoc>;
  defaults: Record<K, number>;
  limits: Partial<Record<K, Limits>>;
  caption?: string;
}) {
  return (
    <DataTable
      caption={caption}
      head={["Input", "Default", "Range", "Meaning"]}
      rows={(Object.keys(docs) as K[]).map((key) => {
        const [label, unit, meaning] = docs[key];
        return [
          label,
          <span key="default" className={classes.nowrap}>
            {withUnit(defaults[key], unit)}
          </span>,
          rangeText(limits[key], unit),
          meaning,
        ];
      })}
    />
  );
}

/** A fraction as a percentage. */
export const pct = (fraction: number, decimals = 2) => `${(fraction * 100).toFixed(decimals)}%`;

/** Dollars and cents. */
export const cents = (amount: number) =>
  `$${amount.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Whole dollars. */
export const dollars = (amount: number) =>
  `${amount < 0 ? "-" : ""}$${Math.round(Math.abs(amount)).toLocaleString("en-CA")}`;
