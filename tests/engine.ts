// DuckDB-Wasm's own Node build, so the tests run the engine the browser runs.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import * as polyglotSdk from "@polyglot-sql/sdk";
import type { Db } from "../src/engine/importCsv.ts";
import type { ColumnType } from "../src/engine/QueryEngine.ts";
import {
  columnTypeOf,
  engineName,
  quoteId,
  sameTable,
  type QueryEngine,
  type TableInfo,
} from "../src/engine/QueryEngine.ts";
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

/** The app's engine interface over the same Node build, for whole scripts. Keeps every statement it was asked to run. */
export async function testEngine() {
  const db = await openDb();
  let tables: TableInfo[] = [];
  const log: string[] = [];
  const describe = async (what: string) =>
    (await db.rows(`DESCRIBE ${what}`)).map((c) => ({
      name: String(c.column_name),
      type: columnTypeOf(String(c.column_type)),
    }));
  const put = async (name: string, duckSql: string, origin: TableInfo["origin"]) => {
    const id = quoteId(engineName(name));
    await db.rows(`CREATE OR REPLACE TABLE ${id} AS ${duckSql}`);
    const [n] = await db.rows(`SELECT CAST(count(*) AS VARCHAR) AS n FROM ${id}`);
    const made = { name, origin, rowCount: Number(n!.n), columns: await describe(id), saved: false };
    tables = [...tables.filter((t) => !sameTable(t.name, name)), made];
    return made;
  };
  const engine = {
    listTables: async () => tables,
    createTable: (name: string, sql: string) => {
      log.push(sql);
      return put(name, sql, "derived");
    },
    run: async (sql: string) => {
      log.push(sql);
      const columns = await describe(sql);
      const names = columns.map((_, i) => `c${i}`);
      const list = names.map((n) => `CAST(${n} AS VARCHAR) AS ${n}`).join(", ");
      const rows = await db.rows(`SELECT ${list} FROM (${sql}) AS q(${names.join(", ")})`);
      return {
        columns,
        rows: rows.map((r) => names.map((n) => r[n] as string | null)),
        truncated: false,
        elapsedMs: 1,
      };
    },
    dropTable: async (name: string) => {
      await db.rows(`DROP TABLE ${quoteId(engineName(name))}`);
      tables = tables.filter((t) => !sameTable(t.name, name));
    },
  } as unknown as QueryEngine;
  return { engine, log, load: (name: string, duckSql: string) => put(name, duckSql, "file") };
}
