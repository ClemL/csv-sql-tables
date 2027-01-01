// T-SQL in, DuckDB SQL out. Each statement goes: guard, parse, rewrite the T-SQL tree (rules/tsql.ts), translate with
// Polyglot, rewrite the DuckDB tree (rules/duckdb.ts), print. Rules change trees, never text, so nothing inside a
// string literal is ever touched.
import { engineName, quoteId } from "../engine/QueryEngine.ts";
import { isObject, kindOf, nameOf, spanOf, type Fields, type Json } from "./ast.ts";
import { SqlError } from "./errors.ts";
import { guardStart, guardTree } from "./guard.ts";
import type { Polyglot, SqlOutcome } from "./polyglot.ts";
import { checkDivisors, rewriteDuckdb } from "./rules/duckdb.ts";
import { rewriteTsql } from "./rules/tsql.ts";
import { findDifferences, type Differences } from "./rules/warnings.ts";
import type { TableLookup } from "./types.ts";
import { fillVariables, type Variables } from "./variables.ts";

export interface TranslateContext {
  readonly polyglot: Polyglot;
  /** A table's columns by its name without "#", or null when there is none. */
  readonly lookup: TableLookup;
  readonly tableNames: () => readonly string[];
  /** The start of the run in local time: "2026-12-26 10:15:00.123". GETDATE() is this everywhere in the script. */
  readonly now: string;
  readonly variables?: Variables;
}

interface Query {
  /** The SELECT for the engine. */
  readonly duckSql: string;
  /** The same SELECT, failing where something is divided by 0. Absent when nothing can be. */
  readonly checkedSql?: string;
  readonly plusHint: boolean;
  /** Where the result can differ from SQL Server's. */
  readonly differences: Differences;
}

export type Translated =
  | ({ readonly kind: "select" } & Query)
  /** `into` as written: "#totals" or "totals". */
  | ({ readonly kind: "into"; readonly into: string } & Query)
  | { readonly kind: "drop"; readonly names: readonly string[]; readonly ifExists: boolean; readonly duckSql: string };

const MISSING_SEMICOLON = /^(SELECT|DROP|WITH)$/i;

export function translate(sql: string, context: TranslateContext): Translated {
  const { polyglot } = context;
  guardStart(sql);
  const parsed = polyglot.parse(sql, "tsql");
  if (!parsed.success) throw parseError(sql, parsed.error ?? "", parsed.errorStart, parsed.errorEnd);
  const trees = parsed.ast as Json[];
  const ast = trees[0];
  if (trees.length !== 1 || !isObject(ast)) throw new SqlError("Separate statements with a semicolon (;) or GO.");
  guardTree(ast, sql);
  fillVariables(ast, context.variables ?? new Map(), polyglot);

  const top = kindOf(ast)!;
  if (top.kind === "drop_table") return drop(top.body);

  const into = takeInto(ast);
  const differences = findDifferences(ast, context.lookup);
  const rules = { ...context, plusHint: false };
  rewriteTsql(ast, rules);
  const tsql = one(polyglot.generate([ast], "tsql"));
  const duck = one(polyglot.transpile(tsql, "tsql", "duckdb"));
  const reparsed = polyglot.parse(duck, "duckdb");
  if (!reparsed.success) throw new SqlError("This statement uses syntax that is not supported here.");
  const duckAst = reparsed.ast as Json[];
  rewriteDuckdb(duckAst);
  const duckSql = one(polyglot.generate(duckAst, "duckdb"));
  const query: Query = {
    duckSql,
    ...(checkDivisors(duckAst) ? { checkedSql: one(polyglot.generate(duckAst, "duckdb")) } : {}),
    plusHint: rules.plusHint,
    differences,
  };
  return into === null ? { kind: "select", ...query } : { kind: "into", into, ...query };
}

function one(r: SqlOutcome): string {
  if (!r.success || r.sql?.length !== 1) throw new SqlError("This statement uses syntax that is not supported here.");
  return r.sql[0]!;
}

function dboOnly(body: Fields): void {
  const schema = nameOf(body.schema);
  if (body.catalog || (schema !== null && schema.toLowerCase() !== "dbo"))
    throw new SqlError(`Every table here is in dbo. Write ${nameOf(body.name)} on its own.`, spanOf(body.schema));
}

function drop(body: Fields): Translated {
  const names = ((body.names as Fields[]) ?? []).map((t) => {
    dboOnly(t);
    return nameOf(t.name) ?? "";
  });
  const ifExists = body.if_exists === true;
  // The engine drops one table at a time.
  const duckSql = names.map((n) => `DROP TABLE ${ifExists ? "IF EXISTS " : ""}${quoteId(engineName(n))}`).join(";\n");
  return { kind: "drop", names, ifExists, duckSql };
}

/** Removes INTO from the statement's first SELECT and returns the name it had, which must be a plain table name. */
function takeInto(ast: Fields): string | null {
  let node: Json = ast;
  for (;;) {
    const n = kindOf(node);
    if (!n) return null;
    if (n.kind === "select") {
      const target = isObject(n.body.into) ? kindOf(n.body.into.this) : null;
      n.body.into = null;
      if (!target) return null;
      dboOnly(target.body);
      const name = nameOf(target.body.name) ?? "";
      if (!/^#{0,2}[^#]/.test(name) || name.includes('"') || [...name].some((c) => c < " "))
        throw new SqlError(`${name} cannot be used as a table name.`, spanOf(target.body.name));
      return name.replace(/^##/, "#");
    }
    if (n.kind === "paren" || n.kind === "subquery") node = n.body.this;
    else if ("left" in n.body) node = n.body.left;
    else return null;
  }
}

function parseError(sql: string, raw: string, start?: number | null, end?: number | null): SqlError {
  const at = typeof start === "number" && typeof end === "number" ? { start, end } : undefined;
  const near = at ? sql.slice(at.start, at.end).trim() : "";
  const detail = /column \d+: (.*)$/s.exec(raw)?.[1] ?? raw;
  if (at && at.start > 0 && MISSING_SEMICOLON.test(near) && /unexpected token|invalid expression/i.test(raw))
    return new SqlError(
      `A second statement seems to start at ${near.toUpperCase()}. End the one before it with ;.`,
      at,
    );
  const expected = /^Expected (.+?),? (?:got|but|found)/i.exec(detail)?.[1];
  if (expected) return new SqlError(`Expected ${expected.toLowerCase()}${near ? ` after ${near}` : ""}.`, at);
  return new SqlError(near ? `The syntax is not valid near ${near}.` : "The syntax is not valid.", at);
}
