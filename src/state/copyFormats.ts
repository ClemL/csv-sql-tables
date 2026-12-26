// Grid cells as text for the clipboard, and exact statistics over them. Values stay text throughout; sums use BigInt.

export type Cells = readonly (readonly (string | null)[])[];

/** Tab-separated, as Excel pastes it: a value with a tab, quote or line break is quoted. */
export function toTsv(headers: readonly string[] | null, rows: Cells): string {
  const cell = (v: string | null) => (v === null ? "" : /[\t\n\r"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [...(headers ? [headers] : []), ...rows].map((r) => r.map(cell).join("\t")).join("\n");
}

export function toMarkdown(headers: readonly string[], rows: Cells, numeric: readonly boolean[]): string {
  const cell = (v: string | null) => (v ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
  const line = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
  return [
    line(headers.map(cell)),
    line(headers.map((_, i) => (numeric[i] ? "---:" : "---"))),
    ...rows.map((r) => line(r.map(cell))),
  ].join("\n");
}

/** The distinct values as an IN list. Text is quoted; numbers are not. */
export function toInList(rows: Cells, numeric: boolean): string {
  const values = [...new Set(rows.flat().filter((v) => v !== null))];
  return `(${values.map((v) => (numeric ? v : `'${v.replace(/'/g, "''")}'`)).join(", ")})`;
}

const DECIMAL = /^(-?)(\d*)(?:\.(\d*))?$/;

export interface Stats {
  readonly count: number;
  readonly nonNull: number;
  readonly distinct: number;
  /** Only when every non-null value is a plain number. */
  readonly sum?: string;
  readonly average?: string;
  readonly min?: string;
  readonly max?: string;
}

const show = (scaled: bigint, places: number): string => {
  const negative = scaled < 0n;
  const digits = (negative ? -scaled : scaled).toString().padStart(places + 1, "0");
  const whole = digits.slice(0, digits.length - places);
  const fraction = places ? digits.slice(-places).replace(/0+$/, "") : "";
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
};

export function statsOf(cells: Cells, numeric: boolean): Stats {
  const all = cells.flat();
  const values = all.filter((v) => v !== null);
  const base = { count: all.length, nonNull: values.length, distinct: new Set(values).size };
  if (!numeric || !values.length) return base;
  const parts = values.map((v) => DECIMAL.exec(v));
  if (parts.some((p) => !p || (!p[2] && !p[3]))) return base;
  const places = Math.max(...parts.map((p) => p![3]?.length ?? 0));
  const scaled = parts.map((p) => {
    const n = BigInt((p![2] || "0") + (p![3] ?? "").padEnd(places, "0"));
    return p![1] ? -n : n;
  });
  const sum = scaled.reduce((a, b) => a + b, 0n);
  return {
    ...base,
    sum: show(sum, places),
    // Two more decimals than the data has is enough for a glance.
    average: show((sum * 100n) / BigInt(scaled.length), places + 2),
    min: show(
      scaled.reduce((a, b) => (b < a ? b : a)),
      places,
    ),
    max: show(
      scaled.reduce((a, b) => (b > a ? b : a)),
      places,
    ),
  };
}
