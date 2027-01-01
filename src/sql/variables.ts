// DECLARE and SET. A variable is a value: it is worked out once, where it is assigned, and written into every later
// statement as a literal of its declared type, so the engine never sees a variable and the translator's rules know its type.
import { quoteText } from "../engine/QueryEngine.ts";
import { isObject, kindOf, literalOf, nameOf, numLit, become, spanOf, type Fields, type Json } from "./ast.ts";
import { SqlError } from "./errors.ts";
import type { Polyglot } from "./polyglot.ts";
import { blankComments, skipQuoted } from "./splitBatches.ts";

export interface Variable {
  /** As declared, with its @. */
  readonly name: string;
  /** "varchar(10)" */
  readonly type: string;
  /** The value as the engine writes it. */
  readonly value: string | null;
}
/** Keyed by lower-case name with its @. */
export type Variables = ReadonlyMap<string, Variable>;
const key = (name: string) => name.toLowerCase();

export interface Assignment {
  readonly name: string;
  /** For DECLARE. null: SET, whose type is the one declared. */
  readonly type: string | null;
  /** The expression, or null for a DECLARE without a value. */
  readonly expression: string | null;
  /** Where the expression starts in the statement. */
  readonly at: number;
  /** "+" for SET @n += 1. */
  readonly operator: string;
  readonly start: number;
  readonly end: number;
}

const TYPES =
  /^(big|small|tiny)?int$|^bit$|^(decimal|numeric|float|real|money|smallmoney)$|^n?(var)?char$|^(date|datetime|datetime2|smalldatetime|time|uniqueidentifier)$/i;
const DECLARATION =
  /^@([\w@#$]+)\s+(?:AS\s+)?([A-Za-z_]\w*)\s*(\(\s*(?:\d+|max)\s*(?:,\s*\d+\s*)?\))?\s*(?:=([\s\S]*))?$/i;

/** SET options that change nothing here, which scripts from SQL Server often start with. */
const HARMLESS =
  /^SET\s+(NOCOUNT\s+(ON|OFF)|XACT_ABORT\s+(ON|OFF)|(ANSI_NULLS|ANSI_PADDING|ANSI_WARNINGS|QUOTED_IDENTIFIER|ARITHABORT|CONCAT_NULL_YIELDS_NULL)\s+ON|TRANSACTION\s+ISOLATION\s+LEVEL\s+[A-Z ]+)\s*$/i;

/** The assignments of a DECLARE or SET statement; none for a SET option that can be ignored; null for anything else. */
export function readAssignments(sql: string): Assignment[] | null {
  const text = blankComments(sql);
  const word = /^\s*(DECLARE|SET)\b/i.exec(text);
  if (!word) return null;
  const end = text.trimEnd().length;
  if (word[1]!.toUpperCase() === "SET") {
    if (HARMLESS.test(text.trim())) return [];
    const m = /^\s*SET\s+(@[\w@#$]+)\s*([-+*/%]?)=/i.exec(text);
    if (!m)
      throw new SqlError(
        "This SET is not supported. SET @name = value works, and so do common options such as SET NOCOUNT ON.",
        { start: 0, end },
      );
    const expression = text.slice(m[0].length, end);
    if (!expression.trim()) throw new SqlError(`SET ${m[1]} needs a value after =.`, { start: 0, end });
    return [{ name: m[1]!, type: null, expression, at: m[0].length, operator: m[2]!, start: 0, end }];
  }
  return parts(text, word[0].length, end).map(({ start, end: stop }): Assignment => {
    const part = text.slice(start, stop);
    const at = { start, end: stop };
    if (/^@[\w@#$]+\s+(AS\s+)?TABLE\b/i.test(part))
      throw new SqlError("Table variables are not supported. Use SELECT ... INTO #name instead.", at);
    const m = DECLARATION.exec(part);
    if (!m)
      throw new SqlError("Write DECLARE as DECLARE @name type = value, such as DECLARE @from date = '2026-01-01'.", at);
    const [, name, type, size = "", expression] = m;
    if (!TYPES.test(type!)) throw new SqlError(`Variables of type ${type} are not supported.`, at);
    if (expression !== undefined && !expression.trim()) throw new SqlError(`@${name} needs a value after =.`, at);
    // Without a length SQL Server declares one character.
    const length = !size && /char$/i.test(type!) ? "(1)" : size.replace(/\s+/g, "");
    return {
      name: `@${name}`,
      type: type! + length,
      expression: expression ?? null,
      at: stop - (expression?.length ?? 0),
      operator: "",
      ...at,
    };
  });
}

/** The comma-separated parts from `from`, outside quotes and parentheses, without the space around them. */
function parts(text: string, from: number, end: number): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let depth = 0;
  let start = from;
  const cut = (to: number) => {
    const raw = text.slice(start, to);
    const lead = raw.length - raw.trimStart().length;
    out.push({ start: start + lead, end: start + Math.max(lead, raw.trimEnd().length) });
    start = to + 1;
  };
  for (let i = from; i < end;) {
    const next = skipQuoted(text, i);
    if (next > i) {
      i = next;
      continue;
    }
    if (text[i] === "(") depth++;
    else if (text[i] === ")") depth--;
    else if (text[i] === "," && depth === 0) cut(i);
    i++;
  }
  cut(end);
  return out;
}

const PREFIX = "SELECT CAST((";

/** The query that works an assignment out, and where a position in it is in the statement. */
export function assignmentQuery(a: Assignment, type: string): { sql: string; place: (at: number) => number } {
  const expression = /^(date|(small)?datetime2?)/i.test(type) ? isoDate(a.expression!) : a.expression!;
  const before = PREFIX + (a.operator ? `${a.name} ${a.operator} (` : "");
  const sql = `${before}${expression}${a.operator ? ")" : ""}) AS ${type}) AS value`;
  return { sql, place: (at) => Math.min(a.end, Math.max(a.start, at - before.length + a.at)) };
}

/** '20260131' and '1/31/2026' are dates to SQL Server; the engine reads only 2026-01-31. */
function isoDate(expression: string): string {
  const m = /^(\s*)N?'(?:(\d{4})(\d\d)(\d\d)|(\d{1,2})\/(\d{1,2})\/(\d{4}))( [\d:.]+)?'\s*$/i.exec(expression);
  if (!m) return expression;
  const p = (s: string) => s.padStart(2, "0");
  const day = m[2] ? `${m[2]}-${m[3]}-${m[4]}` : `${m[7]}-${p(m[5]!)}-${p(m[6]!)}`;
  return `${m[1]}'${day}${m[8] ?? ""}'`;
}

/** Puts each variable's value where its name stands. */
export function fillVariables(ast: Json, variables: Variables, polyglot: Polyglot): void {
  const nodes = new Map<string, Fields>();
  const valueOf = (v: Variable): Fields => {
    const text = v.value !== null && /char/i.test(v.type);
    const value = v.value === null ? "NULL" : /^-?\d+(\.\d+)?$/.test(v.value) && !text ? v.value : quoteText(v.value);
    const parsed = polyglot.parse(`SELECT ${text ? value : `CAST(${value} AS ${v.type})`}`, "tsql").ast as Fields[];
    return (kindOf(parsed[0])!.body.expressions as Fields[])[0]!;
  };
  const visit = (v: Json): void => {
    if (Array.isArray(v)) return v.forEach(visit);
    if (!isObject(v)) return;
    const n = kindOf(v);
    if (n?.kind === "select") refuseAssignment(n.body);
    const name = n?.kind === "column" ? nameOf(n.body.name) : null;
    if (name?.startsWith("@")) {
      const hit = variables.get(key(name));
      if (!hit)
        throw new SqlError(
          `${name} is not declared. Add DECLARE ${name} type = value above, and run it together with this statement. GO ends a variable.`,
          spanOf(n!.body.name),
        );
      if (!nodes.has(key(name))) nodes.set(key(name), valueOf(hit));
      become(v, structuredClone(nodes.get(key(name))!));
      return;
    }
    for (const child of Object.values(v)) if (typeof child === "object") visit(child);
    // FETCH NEXT takes a plain number only.
    const fetch = n?.kind === "select" && isObject(n.body.fetch) ? n.body.fetch : null;
    const count = kindOf(fetch?.count);
    if (fetch && (count?.kind === "cast" || count?.kind === "literal"))
      fetch.count = numLit(Number(literalOf(count.kind === "cast" ? count.body.this : fetch.count)?.value ?? 0));
  };
  visit(ast);
}

/** SELECT @n = COUNT(*) would otherwise be read as a comparison. */
function refuseAssignment(select: Fields): void {
  for (const e of (select.expressions as Json[]) ?? []) {
    const n = kindOf(e);
    const left = n?.kind === "eq" ? kindOf(n.body.left) : null;
    const name = left?.kind === "column" ? nameOf(left.body.name) : null;
    if (name?.startsWith("@"))
      throw new SqlError(
        `SELECT cannot assign to ${name} here. Use SET ${name} = (SELECT ...) instead.`,
        spanOf(left!.body.name),
      );
  }
}
