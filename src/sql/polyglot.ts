// The parts of @polyglot-sql/sdk the translator uses. The browser build is started from a file of the app's own
// (src/state/translator.ts); the tests use the package's Node build.
import type { Json } from "./ast.ts";

export interface ParseOutcome {
  readonly success: boolean;
  readonly ast?: Json;
  readonly error?: string | null;
  readonly errorStart?: number | null;
  readonly errorEnd?: number | null;
}
export interface SqlOutcome {
  readonly success: boolean;
  readonly sql?: readonly string[] | null;
  readonly error?: string | null;
}
export interface Polyglot {
  parse(sql: string, dialect: "tsql" | "duckdb"): ParseOutcome;
  generate(ast: Json, dialect: "tsql" | "duckdb"): SqlOutcome;
  transpile(sql: string, read: "tsql", write: "duckdb"): SqlOutcome;
}
