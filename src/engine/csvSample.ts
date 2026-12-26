// Reading the start of a file: which delimiter, is there a header, what are the columns called. Pure, so it is tested
// without an engine.
import type { Delimiter } from "./QueryEngine.ts";

const DELIMITERS: readonly Delimiter[] = [",", "\t", "|", ";"];

/** Records of the sample as fields, quotes resolved. The last record is dropped when the sample was cut short. */
export function parseSample(text: string, delimiter: string, complete: boolean, max = 200): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const endRecord = () => {
    record.push(field);
    field = "";
    if (record.length > 1 || record[0] !== "") records.push(record);
    record = [];
  };
  for (; i < text.length && records.length < max; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      record.push(field);
      field = "";
    } else if (c === "\n") endRecord();
    else if (c === "\r") {
      if (text[i + 1] === "\n") i++;
      endRecord();
    } else field += c;
  }
  if (complete && records.length < max && (field !== "" || record.length > 0)) endRecord();
  return records;
}

/** The delimiter that splits most records into the same number of fields, more than one. Comma when none does. */
export function detectDelimiter(text: string, complete: boolean): Delimiter {
  let best: Delimiter = ",";
  let bestScore = 0;
  for (const d of DELIMITERS) {
    const records = parseSample(text, d, complete);
    if (!records.length) continue;
    const counts = new Map<number, number>();
    for (const r of records) counts.set(r.length, (counts.get(r.length) ?? 0) + 1);
    const [width, times] = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a));
    if (width < 2) continue;
    // Agreement matters first: a comma inside addresses splits some rows, a real delimiter splits all of them.
    const score = (times / records.length) * 100 + Math.min(width, 50) / 100;
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

const VALUE = /^[-+]?[$€£]?\d[\d,]*(\.\d+)?%?$|^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}([ T].*)?$/;

/**
 * Whether the first record names the columns. It does not when a value of it (a number or a date) sits on top of a
 * column of the same kind of value: headers are words, even above numbers.
 */
export function detectHeader(records: readonly (readonly string[])[]): boolean {
  const first = records[0];
  if (!first) return true;
  return !first.some((cell, i) => {
    if (!VALUE.test(cell.trim())) return false;
    const below = records
      .slice(1)
      .map((r) => (r[i] ?? "").trim())
      .filter(Boolean);
    return below.length === 0 || below.every((v) => VALUE.test(v));
  });
}

/** Usable column names: trimmed, blanks named by position, repeats numbered. Names compare without case, as in SQL. */
export function columnNames(header: readonly string[] | null, width: number): string[] {
  const used = new Set<string>();
  // Names the file does give are kept as they are where possible, so claim them before numbering repeats.
  const given = new Set((header ?? []).map((h) => h.trim().toLowerCase()));
  return Array.from({ length: width }, (_, i) => {
    const base = (header?.[i] ?? "").trim() || `column_${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()) || (name !== base && given.has(name.toLowerCase())); n++)
      name = `${base}_${n}`;
    used.add(name.toLowerCase());
    return name;
  });
}

/** A table name from a file name, unused by `taken`: "2024 claims.csv" is _2024_claims. */
export function tableNameFor(fileName: string, taken: readonly string[]): string {
  let base = fileName.replace(/\.[^.]*$/, "").replace(/[^A-Za-z0-9_]/g, "_");
  if (!base) base = "table";
  if (/^\d/.test(base)) base = `_${base}`;
  const used = new Set(taken.map((t) => t.replace(/^#+/, "").toLowerCase()));
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}_${n}`;
  return name;
}
