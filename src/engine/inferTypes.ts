// Which type a text column may be promoted to (SPEC.md 4.1.4). A column is promoted only when every non-empty value
// qualifies, so identifiers with leading zeros survive. A first look at some rows only ever rules types out; the
// decision always reads every row.
import type { Db } from "./importCsv.ts";
import { quoteText, type ColumnType } from "./QueryEngine.ts";

const BIGINT = "0|-?[1-9][0-9]{0,14}";
// Up to 14 digits before the point and 4 after: what DECIMAL(18,4) holds. No leading zeros, as for whole numbers.
const DECIMAL = "-?(0|[1-9][0-9]{0,13})(\\.[0-9]{1,4})?|-?\\.[0-9]{1,4}";

// A number cell in Excel can have more decimals than that, and is a floating-point number already. Fifteen digits is
// what both hold exactly, so nothing is lost.
const FLOAT = "-?(0|[1-9][0-9]{0,14})(\\.[0-9]+)?";
const isFloat = (c: string) =>
  `(${matches(c, FLOAT)} AND length(ltrim(regexp_replace(${c}, '[^0-9]', '', 'g'), '0')) <= 15)`;

interface DateFormat {
  readonly format: string;
  readonly regex: string;
  readonly type: "date" | "timestamp";
  readonly label: string;
  /** The format with day and month exchanged. */
  readonly swapped?: string;
}

const DATES: readonly DateFormat[] = [
  { format: "%Y-%m-%d", regex: "\\d{4}-\\d{1,2}-\\d{1,2}", type: "date", label: "yyyy-MM-dd" },
  { format: "%m/%d/%Y", regex: "\\d{1,2}/\\d{1,2}/\\d{4}", type: "date", label: "M/d/yyyy", swapped: "d/M/yyyy" },
  { format: "%d/%m/%Y", regex: "\\d{1,2}/\\d{1,2}/\\d{4}", type: "date", label: "d/M/yyyy" },
  { format: "%Y/%m/%d", regex: "\\d{4}/\\d{1,2}/\\d{1,2}", type: "date", label: "yyyy/MM/dd" },
];
const TIMES = [
  { format: "%H:%M", regex: "\\d{1,2}:\\d{2}", label: "HH:mm" },
  { format: "%H:%M:%S", regex: "\\d{1,2}:\\d{2}:\\d{2}", label: "HH:mm:ss" },
  // The engine keeps six decimals of a second; seven would be cut, so such a column stays text.
  { format: "%H:%M:%S.%f", regex: "\\d{1,2}:\\d{2}:\\d{2}\\.\\d{1,6}", label: "HH:mm:ss.fff" },
  { format: "%I:%M %p", regex: "\\d{1,2}:\\d{2} [AaPp][Mm]", label: "h:mm tt" },
  { format: "%I:%M:%S %p", regex: "\\d{1,2}:\\d{2}:\\d{2} [AaPp][Mm]", label: "h:mm:ss tt" },
];
export const DATE_FORMATS: readonly DateFormat[] = [
  ...DATES,
  ...DATES.flatMap((d) =>
    [" ", "T"].flatMap((sep) =>
      TIMES.filter((t) => sep === " " || (d.format === "%Y-%m-%d" && !t.format.includes("%p"))).map((t) => ({
        format: `${d.format}${sep}${t.format}`,
        regex: `${d.regex}${sep}${t.regex}`,
        type: "timestamp" as const,
        label: `${d.label} ${t.label}`,
        ...(d.swapped ? { swapped: `${d.swapped} ${t.label}` } : {}),
      })),
    ),
  ),
];

export interface Inferred {
  readonly type: ColumnType;
  /** For dates: the strptime format every value follows. */
  readonly format?: string;
  readonly note?: string;
  /** A number with more than four decimals, from an Excel sheet. */
  readonly float?: boolean;
}

const matches = (col: string, regex: string) => `regexp_full_match(${col}, ${quoteText(regex)})`;
const parsed = (col: string, f: DateFormat) =>
  // CASE, because AND may evaluate both sides, and parsing a value that does not fit is slow.
  `CASE WHEN ${matches(col, f.regex)} THEN try_strptime(${col}, ${quoteText(f.format)}) IS NOT NULL ELSE false END`;
const EARLY_ROWS = 2000;
const count = (v: unknown) => Number(v ?? 0);

async function countAll(db: Db, table: string, tests: readonly (readonly [string, string])[], limit?: number) {
  if (!tests.length) return {};
  const list = tests.map(([name, sql]) => `CAST(count(*) FILTER (WHERE ${sql}) AS VARCHAR) AS ${name}`).join(", ");
  const from = limit ? `(SELECT * FROM ${table} LIMIT ${limit})` : table;
  return (await db.rows(`SELECT ${list} FROM ${from} AS s`))[0] ?? {};
}

/** The type of each column c0..cN of a table of text. */
export async function inferTypes(db: Db, table: string, width: number, fromExcel = false): Promise<Inferred[]> {
  const cols = Array.from({ length: width }, (_, i) => `c${i}`);
  const DATE_LIKE = "\\d{1,4}[-/]\\d{1,2}[-/]\\d{1,4}([ T].*)?";
  const basic = (c: string) =>
    [
      [`${c}_n`, `${c} IS NOT NULL`],
      [`${c}_i`, matches(c, BIGINT)],
      [`${c}_d`, matches(c, DECIMAL)],
      [`${c}_t`, matches(c, DATE_LIKE)],
      ...(fromExcel ? ([[`${c}_x`, isFloat(c)]] as const) : []),
    ] as const;
  const early = await countAll(db, table, cols.flatMap(basic), EARLY_ROWS);
  // A column whose first rows already break every rule cannot be promoted; skip its full check.
  const open = cols.filter((c) => {
    const n = count(early[`${c}_n`]);
    return [`${c}_i`, `${c}_d`, `${c}_t`, ...(fromExcel ? [`${c}_x`] : [])].some((k) => count(early[k]) === n);
  });
  const full = await countAll(db, table, open.flatMap(basic));
  const dated = open.filter((c) => count(full[`${c}_n`]) > 0 && count(full[`${c}_t`]) === count(full[`${c}_n`]));
  const formats = (c: string) => DATE_FORMATS.map((f, k) => [`${c}_f${k}`, parsed(c, f)] as const);
  // Testing every format on every row would take most of an import's time, so the first rows narrow them down.
  const earlyDates = await countAll(db, table, dated.flatMap(formats), EARLY_ROWS);
  const dates = await countAll(
    db,
    table,
    dated.flatMap((c) => formats(c).filter(([name]) => count(earlyDates[name]) === count(early[`${c}_n`]))),
  );
  return cols.map((c): Inferred => {
    const n = count(full[`${c}_n`]);
    if (!open.includes(c) || n === 0) return { type: "text" };
    if (count(full[`${c}_i`]) === n) return { type: "bigint" };
    if (count(full[`${c}_d`]) === n) return { type: "decimal" };
    if (fromExcel && count(full[`${c}_x`]) === n)
      return { type: "decimal", float: true, note: "Has more than four decimals, so it is kept as Excel stores it." };
    if (!dated.includes(c)) return { type: "text" };
    const fits = DATE_FORMATS.filter((_, k) => count(dates[`${c}_f${k}`]) === n);
    const best = fits[0];
    if (!best) return { type: "text" };
    const ambiguous = best.swapped !== undefined && fits.some((f) => f.label === best.swapped);
    return {
      type: best.type,
      format: best.format,
      ...(ambiguous
        ? { note: `Read as ${best.label}. Every value would also fit ${best.swapped}.` }
        : best.format.startsWith("%d/")
          ? { note: `Read as ${best.label}.` }
          : {}),
    };
  });
}

/** The format most of a column's values follow, for a type the user chose. */
export async function bestDateFormat(db: Db, table: string, col: string): Promise<DateFormat> {
  const hits = await countAll(
    db,
    table,
    DATE_FORMATS.map((f, k) => [`f${k}`, parsed(col, f)] as const),
  );
  let best = 0;
  DATE_FORMATS.forEach((_, k) => {
    if (count(hits[`f${k}`]) > count(hits[`f${best}`])) best = k;
  });
  return DATE_FORMATS[best]!;
}

/** SQL turning a text column into a type. A value that does not qualify becomes NULL. */
export function convertSql(col: string, type: ColumnType, format?: string): string {
  switch (type) {
    case "text":
      return col;
    case "bigint":
      // Not TRY_CAST alone: that would round 12.7 to 13.
      return `CASE WHEN ${matches(col, "\\s*[-+]?[0-9]{1,18}\\s*")} THEN TRY_CAST(${col} AS BIGINT) END`;
    case "decimal":
      return `CASE WHEN ${matches(col, "\\s*[-+]?[0-9]*(\\.[0-9]{0,4})?\\s*")} THEN TRY_CAST(${col} AS DECIMAL(18,4)) END`;
    case "date":
    case "timestamp": {
      const f = DATE_FORMATS.find((d) => d.format === format) ?? DATE_FORMATS[0]!;
      const value = `CASE WHEN ${matches(col, f.regex)} THEN try_strptime(${col}, ${quoteText(f.format)}) END`;
      return `CAST(${value} AS ${type === "date" ? "DATE" : "TIMESTAMP"})`;
    }
  }
}
