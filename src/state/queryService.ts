// Runs a script: split, translate, execute in order, stop at the first error. Knows the engine only by its interface.
import {
  engineName,
  QueryCancelled,
  sameTable,
  type QueryEngine,
  type ResultSet,
  type TableInfo,
} from "../engine/QueryEngine.ts";
import { explain, SqlError } from "../sql/errors.ts";
import type { Polyglot } from "../sql/polyglot.ts";
import { splitBatches } from "../sql/splitBatches.ts";
import { translate, type TranslateContext } from "../sql/translate.ts";

export const MAX_ROWS = 10_000;

export interface QueryResult {
  readonly sql: string;
  readonly duckSql: string;
  readonly set: ResultSet;
}
export interface Message {
  readonly kind: "info" | "error";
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

  for (const { sql, start } of splitBatches(script)) {
    let plusHint = false;
    try {
      if (signal.aborted) throw new QueryCancelled();
      const tables = await engine.listTables();
      const context: TranslateContext = {
        polyglot,
        lookup: (name) => tables.find((t) => sameTable(t.name, name))?.columns ?? null,
        tableNames: () => tables.map((t) => t.name),
        now: localTimestamp(now),
      };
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
        const made = await engine.createTable(t.into, t.duckSql, signal);
        messages.push({ kind: "info", sql, text: `${rowsText(made.rowCount)} into ${made.name}.` });
      } else {
        plusHint = t.plusHint;
        translated.push(t.duckSql);
        const set = await engine.run(t.duckSql, MAX_ROWS, signal);
        results.push({ sql, duckSql: t.duckSql, set });
        messages.push({
          kind: "info",
          sql,
          text: set.truncated
            ? `More than ${rowsText(MAX_ROWS)}; the grid shows the first ${MAX_ROWS.toLocaleString("en-US")}. Exports contain all of them.`
            : `${rowsText(set.rows.length)}.`,
        });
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
