// Runs a script: split, translate, execute in order, stop at the first error. Knows the engine only by its interface.
import {
  engineName,
  QueryCancelled,
  quoteId,
  sameTable,
  type QueryEngine,
  type ResultSet,
  type TableInfo,
} from "../engine/QueryEngine.ts";
import { explain, SqlError } from "../sql/errors.ts";
import type { Polyglot } from "../sql/polyglot.ts";
import { splitBatches } from "../sql/splitBatches.ts";
import { DIVIDED_BY_ZERO, trailingSpaces, type Compared } from "../sql/rules/warnings.ts";
import { translate, type TranslateContext, type Translated } from "../sql/translate.ts";
import { assignmentQuery, readAssignments, type Variable } from "../sql/variables.ts";

export const MAX_ROWS = 10_000;

export interface QueryResult {
  readonly sql: string;
  readonly duckSql: string;
  readonly set: ResultSet;
}
export interface Message {
  /** A warning: the statement worked, but SQL Server can give another result. */
  readonly kind: "info" | "warning" | "error";
  readonly text: string;
  /** The statement as written. */
  readonly sql: string;
}
export interface Outcome {
  readonly results: readonly QueryResult[];
  readonly messages: readonly Message[];
  /** Every statement as the engine got it, for "Show translated SQL". */
  readonly translated: readonly string[];
  readonly status: "ok" | "error" | "cancelled";
  /** Where the error is, as offsets in the script. */
  readonly errorAt?: { readonly start: number; readonly end: number };
  readonly elapsedMs: number;
}

/** "2026-12-26 10:15:00.123", local time. */
export function localTimestamp(d: Date): string {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

/**
 * Why INTO may not write a name, or null when it may (SPEC.md 4.3). #name replaces an earlier #name, because running a
 * script again is the normal way of working; an imported file is never replaced.
 */
export function whyNotInto(name: string, tables: readonly TableInfo[]): string | null {
  const old = tables.find((t) => sameTable(t.name, name));
  if (!old) return null;
  if (old.origin === "file") return `${old.name} is a loaded file, so INTO cannot replace it. Choose another name.`;
  const temp = name.startsWith("#");
  if (temp !== old.name.startsWith("#"))
    return `${old.name} already exists, and ${name} would be the same table. Choose another name, or drop ${old.name} first.`;
  return temp
    ? null
    : `${old.name} already exists. Drop it first, or use #${engineName(name)}, which is replaced on every run.`;
}

const rowsText = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "row" : "rows"}`;

/** Remembers for each table which columns have values ending in spaces; a changed table is a new object. */
const spaced = new WeakMap<TableInfo, Map<string, boolean>>();

/** Of the compared columns, those where trailing spaces make a difference, as table.column. */
async function endingInSpaces(
  compared: readonly Compared[],
  tables: readonly TableInfo[],
  engine: QueryEngine,
  signal: AbortSignal,
): Promise<string[]> {
  const found: string[] = [];
  for (const t of tables) {
    const columns = compared.filter((c) => sameTable(c.table, t.name)).map((c) => c.column);
    const known = spaced.get(t) ?? new Map<string, boolean>();
    spaced.set(t, known);
    const ask = columns.filter((c) => !known.has(c));
    if (ask.length) {
      const from = quoteId(engineName(t.name));
      const tests = ask.map(
        (c) => `CASE WHEN EXISTS (SELECT 1 FROM ${from} WHERE suffix(${quoteId(c)}, ' ')) THEN 1 ELSE 0 END`,
      );
      const { rows } = await engine.run(`SELECT ${tests.join(", ")}`, 1, signal);
      ask.forEach((c, i) => known.set(c, rows[0]?.[i] === "1"));
    }
    found.push(...columns.filter((c) => known.get(c)).map((c) => `${t.name}.${c}`));
  }
  return found;
}

/**
 * Runs a translated query and says where its result may differ from SQL Server's. The version that fails on a division
 * by 0 goes first; the plain one, which gives NULL there, only if it did.
 */
async function runNoting<T>(
  q: Extract<Translated, { duckSql: string; differences: unknown }>,
  tables: readonly TableInfo[],
  engine: QueryEngine,
  signal: AbortSignal,
  job: (sql: string) => Promise<T>,
): Promise<{ made: T; warnings: string[] }> {
  const spaces = await endingInSpaces(q.differences.compared, tables, engine, signal);
  const warnings = [...q.differences.warnings, ...(spaces.length ? [trailingSpaces(spaces)] : [])];
  if (q.checkedSql)
    try {
      return { made: await job(q.checkedSql), warnings };
    } catch (e) {
      if (e instanceof QueryCancelled) throw e;
      // Any other failure is reported from the plain query, whose text the error should be about.
      if (e instanceof Error && e.message.includes("SI_DIVIDED_BY_ZERO")) warnings.push(DIVIDED_BY_ZERO);
    }
  return { made: await job(q.duckSql), warnings };
}

export async function runScript(
  script: string,
  {
    engine,
    polyglot,
    signal,
    now = new Date(),
  }: { engine: QueryEngine; polyglot: Polyglot; signal: AbortSignal; now?: Date },
): Promise<Outcome> {
  const from = performance.now();
  const results: QueryResult[] = [];
  const messages: Message[] = [];
  const translated: string[] = [];
  const end = (status: Outcome["status"], errorAt?: Outcome["errorAt"]): Outcome => ({
    results,
    messages,
    translated,
    status,
    elapsedMs: performance.now() - from,
    ...(errorAt ? { errorAt } : {}),
  });

  const warn = (sql: string, texts: readonly string[]) => {
    for (const text of texts)
      if (!messages.some((m) => m.kind === "warning" && m.text === text)) messages.push({ kind: "warning", sql, text });
  };
  const variables = new Map<string, Variable>();
  let inBatch = 0;

  for (const { sql, start, batch } of splitBatches(script)) {
    if (batch !== inBatch) variables.clear();
    inBatch = batch;
    let plusHint = false;
    try {
      if (signal.aborted) throw new QueryCancelled();
      const tables = await engine.listTables();
      const context: TranslateContext = {
        polyglot,
        lookup: (name) => tables.find((t) => sameTable(t.name, name))?.columns ?? null,
        tableNames: () => tables.map((t) => t.name),
        now: localTimestamp(now),
        variables,
      };
      const assignments = readAssignments(sql);
      if (assignments) {
        for (const a of assignments) {
          const old = variables.get(a.name.toLowerCase());
          const at = { start: a.start, end: a.end };
          if (a.type && old) throw new SqlError(`${a.name} is already declared. Use SET to change it.`, at);
          if (!a.type && !old)
            throw new SqlError(`${a.name} is not declared. Add DECLARE ${a.name} type above this line.`, at);
          const type = a.type ?? old!.type;
          let value: string | null = null;
          if (a.expression !== null) {
            const q = assignmentQuery(a, type);
            try {
              const t = translate(q.sql, context);
              if (t.kind !== "select") throw new SqlError("A variable needs a value, not a statement.");
              const { made, warnings } = await runNoting(t, tables, engine, signal, (duck) =>
                engine.run(duck, 1, signal),
              );
              value = made.rows[0]?.[0] ?? null;
              warn(sql, warnings);
            } catch (e) {
              if (e instanceof QueryCancelled) throw e;
              const error = e instanceof SqlError ? e : explain(e instanceof Error ? e.message : String(e), q.sql);
              throw new SqlError(
                error.message,
                error.start === undefined ? at : { start: q.place(error.start), end: q.place(error.end!) },
              );
            }
            messages.push({ kind: "info", sql, text: `${a.name} is ${value === null ? "NULL" : value}.` });
          }
          variables.set(a.name.toLowerCase(), { name: a.name, type, value });
        }
        continue;
      }
      const t = translate(sql, context);
      if (t.kind === "drop") {
        translated.push(t.duckSql);
        for (const name of t.names) {
          const hit = tables.find((x) => sameTable(x.name, name));
          if (!hit && !t.ifExists) throw new SqlError(`There is no table named ${name}.`);
          if (!hit) continue;
          await engine.dropTable(name);
          messages.push({
            kind: "info",
            sql,
            text:
              hit.origin === "file"
                ? `${hit.name} removed from the app. The file on disk is unchanged.`
                : `${hit.name} dropped.`,
          });
        }
      } else if (t.kind === "into") {
        plusHint = t.plusHint;
        const why = whyNotInto(t.into, tables);
        if (why) throw new SqlError(why);
        translated.push(`CREATE OR REPLACE TABLE "${engineName(t.into)}" AS\n${t.duckSql}`);
        const { made, warnings } = await runNoting(t, tables, engine, signal, (duck) =>
          engine.createTable(t.into, duck, signal),
        );
        messages.push({ kind: "info", sql, text: `${rowsText(made.rowCount)} into ${made.name}.` });
        warn(sql, warnings);
      } else {
        plusHint = t.plusHint;
        translated.push(t.duckSql);
        const { made: set, warnings } = await runNoting(t, tables, engine, signal, (duck) =>
          engine.run(duck, MAX_ROWS, signal),
        );
        results.push({ sql, duckSql: t.duckSql, set });
        messages.push({
          kind: "info",
          sql,
          text: set.truncated
            ? `More than ${rowsText(MAX_ROWS)}; the grid shows the first ${MAX_ROWS.toLocaleString("en-US")}. Exports contain all of them.`
            : `${rowsText(set.rows.length)}.`,
        });
        warn(sql, warnings);
      }
    } catch (e) {
      if (e instanceof QueryCancelled) {
        messages.push({ kind: "info", sql, text: "Cancelled." });
        return end("cancelled");
      }
      const error = e instanceof SqlError ? e : explain(e instanceof Error ? e.message : String(e), sql, plusHint);
      messages.push({ kind: "error", sql, text: error.message });
      return end("error", { start: start + (error.start ?? 0), end: start + (error.end ?? sql.length) });
    }
  }
  return end("ok");
}
