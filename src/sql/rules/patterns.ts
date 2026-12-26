// Date styles and patterns (R5, R6) and LIKE patterns, as pure text-to-text functions.
import { SqlError } from "../errors.ts";

/** CONVERT styles: with a time, and for a DATE, which has none. */
const STYLES: Readonly<Record<string, { readonly timestamp: string; readonly date: string }>> = {
  "23": { timestamp: "%Y-%m-%d", date: "%Y-%m-%d" },
  "101": { timestamp: "%m/%d/%Y", date: "%m/%d/%Y" },
  "112": { timestamp: "%Y%m%d", date: "%Y%m%d" },
  "120": { timestamp: "%Y-%m-%d %H:%M:%S", date: "%Y-%m-%d" },
  "121": { timestamp: "%Y-%m-%d %H:%M:%S.%g", date: "%Y-%m-%d" },
};

export function convertStyle(style: string, type: "date" | "timestamp"): string {
  const hit = STYLES[style];
  if (!hit)
    throw new SqlError(`CONVERT style ${style} is not supported. Supported: 23, 101, 112, 120 and 121, or use FORMAT.`);
  return hit[type];
}

/** The formats a CONVERT from text to a date tries, in order. */
export function parseStyles(style: string): string[] {
  const full = convertStyle(style, "timestamp").replace("%g", "%f");
  const short = convertStyle(style, "date");
  return full === short ? [short] : [full, short];
}

const TOKENS: Readonly<Record<string, string>> = {
  yyyy: "%Y",
  yy: "%y",
  MMMM: "%B",
  MMM: "%b",
  MM: "%m",
  M: "%-m",
  dddd: "%A",
  ddd: "%a",
  dd: "%d",
  d: "%-d",
  HH: "%H",
  H: "%-H",
  hh: "%I",
  h: "%-I",
  mm: "%M",
  m: "%-M",
  ss: "%S",
  s: "%-S",
  fff: "%g",
  tt: "%p",
};
/** .NET's one-letter formats that name a date pattern. */
const SINGLE: Readonly<Record<string, string>> = { d: "M/d/yyyy", D: "dddd, MMMM d, yyyy", s: "yyyy-MM-ddTHH:mm:ss" };

/** A .NET date pattern as a strftime format. Throws for numeric formats and letters it does not know. */
export function formatPattern(pattern: string): string {
  const refuse = (part: string) =>
    new SqlError(
      `FORMAT pattern '${pattern}' is not supported${part ? ` (${part})` : ""}. Date patterns made of yyyy, MM, dd, HH, mm and ss work; for numbers, use CAST or ROUND.`,
    );
  if (/[#0]|^[CNPFGXEcnpfgxe]\d*$/.test(pattern)) throw refuse("");
  const source = SINGLE[pattern] ?? pattern;
  let out = "";
  let i = 0;
  while (i < source.length) {
    const c = source[i]!;
    if (c === "'" || c === '"') {
      const end = source.indexOf(c, i + 1);
      if (end < 0) throw refuse("unclosed quote");
      out += source.slice(i + 1, end).replace(/%/g, "%%");
      i = end + 1;
    } else if (c === "\\" && i + 1 < source.length) {
      out += source[i + 1] === "%" ? "%%" : source[i + 1];
      i += 2;
    } else if (c === "T" && source === SINGLE.s) {
      out += c;
      i++;
    } else if (/[A-Za-z]/.test(c)) {
      const run = new RegExp(`^${c}+`).exec(source.slice(i))![0];
      const token = TOKENS[run];
      if (!token) throw refuse(run);
      out += token;
      i += run.length;
    } else {
      out += c === "%" ? "%%" : c;
      i++;
    }
  }
  return out;
}

/**
 * A LIKE pattern with [character classes], which the engine's LIKE would read as plain text, as a regular expression.
 * null when the pattern has none and LIKE itself will do.
 */
export function likeRegex(pattern: string, escape: string | null): string | null {
  if (!/\[/.test(pattern)) return null;
  const plain = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let out = "";
  let i = 0;
  while (i < pattern.length) {
    const c = pattern[i]!;
    if (escape && c === escape && i + 1 < pattern.length) {
      out += plain(pattern[i + 1]!);
      i += 2;
    } else if (c === "%") {
      out += ".*";
      i++;
    } else if (c === "_") {
      out += ".";
      i++;
    } else if (c === "[") {
      const end = pattern.indexOf("]", i + 2);
      if (end < 0) {
        out += "\\[";
        i++;
        continue;
      }
      const inside = pattern.slice(i + 1, end);
      const not = inside.startsWith("^") && inside.length > 1;
      out += `[${not ? "^" : ""}${(not ? inside.slice(1) : inside).replace(/[\\[\]^]/g, "\\$&")}]`;
      i = end + 1;
    } else {
      out += plain(c);
      i++;
    }
  }
  return out;
}
