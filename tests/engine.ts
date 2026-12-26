// DuckDB-Wasm's own Node build, so the tests run the engine the browser runs.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import * as polyglotSdk from "@polyglot-sql/sdk";
import type { Db } from "../src/engine/importCsv.ts";
import type { ColumnType } from "../src/engine/QueryEngine.ts";
import { columnTypeOf, quoteId } from "../src/engine/QueryEngine.ts";
import { STARTUP_SQL } from "../src/engine/startup.ts";
import type { Polyglot } from "../src/sql/polyglot.ts";
import { translate, type Translated } from "../src/sql/translate.ts";

export const polyglot = polyglotSdk as unknown as Polyglot;

export interface TestDb extends Db {
  copyOut(name: string): Buffer;
}

export async function openDb(): Promise<TestDb> {
  const require = createRequire(import.meta.url);
  const duckdb = require("@duckdb/duckdb-wasm/blocking");
  const dist = dirname(require.resolve("@duckdb/duckdb-wasm/dist/duckdb-eh.wasm"));
  const bundle = (kind: string) => ({ mainModule: join(dist, `duckdb-${kind}.wasm`), mainWorker: "" });
  const db = await duckdb.createDuckDB(
    { mvp: bundle("mvp"), eh: bundle("eh") },
    new duckdb.VoidLogger(),
    duckdb.NODE_RUNTIME,
  );
  await db.instantiate(() => undefined);
  const conn = db.connect();
  for (const sql of STARTUP_SQL) conn.query(sql);
  return {
    async rows(sql) {
      const table = conn.query(sql);
      return table.toArray().map((r: { toJSON(): Record<string, unknown> }) => r.toJSON());
    },
    async registerFile(name, data) {
      db.registerFileBuffer(name, new Uint8Array(await data.arrayBuffer()));
    },
    async dropFile(name) {
      db.dropFile(name);
    },
    copyOut: (name) => Buffer.from(db.copyFileToBuffer(name)),
  };
}

export const NOW = "2026-12-26 10:15:00.123";

/** The app's path from T-SQL to rows, without the UI: every value as text. */
export async function testSession() {
  const db = await openDb();
  const tables = new Map<string, { name: string; type: ColumnType }[]>();
  const learn = async (name: string) => {
    const cols = await db.rows(`DESCRIBE ${quoteId(name)}`);
    tables.set(
      name.toLowerCase(),
      cols.map((c) => ({ name: String(c.column_name), type: columnTypeOf(String(c.column_type)) })),
    );
  };
  const context = {
    polyglot,
    lookup: (name: string) => tables.get(name.toLowerCase()) ?? null,
    tableNames: () => [...tables.keys()],
    now: NOW,
  };
  return {
    db,
    learn,
    async create(name: string, duckSql: string) {
      await db.rows(`CREATE OR REPLACE TABLE ${quoteId(name)} AS ${duckSql}`);
      await learn(name);
    },
    translate: (sql: string): Translated => translate(sql, context),
    /** Runs one statement; rows come back as arrays of text. */
    async run(sql: string): Promise<(string | null)[][]> {
      const t = translate(sql, context);
      if (t.kind === "drop") {
        for (const one of t.duckSql.split(";\n")) await db.rows(one);
        for (const n of t.names) tables.delete(n.replace(/^#/, "").toLowerCase());
        return [];
      }
      if (t.kind === "into") {
        const name = t.into.replace(/^#/, "");
        await db.rows(`CREATE OR REPLACE TABLE ${quoteId(name)} AS ${t.duckSql}`);
        await learn(name);
        return [];
      }
      const cols = await db.rows(`DESCRIBE ${t.duckSql}`);
      const names = cols.map((_, i) => `c${i}`);
      const out = await db.rows(
        `SELECT ${names.map((n) => `CAST(${n} AS VARCHAR) AS ${n}`).join(", ")} FROM (${t.duckSql}) AS q(${names.join(", ")})`,
      );
      return out.map((r) => names.map((n) => r[n] as string | null));
    },
  };
}
