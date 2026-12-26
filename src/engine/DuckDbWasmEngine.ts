// DuckDB-Wasm in a Web Worker. Both the worker and the Wasm file are served from the app's own origin.
import { AsyncDuckDB, DuckDBDataProtocol, VoidLogger, type AsyncDuckDBConnection } from "@duckdb/duckdb-wasm";
import wasmUrl from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import workerUrl from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import { checkType, importCsv, type Db } from "./importCsv.ts";
import {
  columnTypeOf,
  engineName,
  QueryCancelled,
  quoteId,
  sameTable,
  type ColumnInfo,
  type ColumnType,
  type ImportOptions,
  type QueryEngine,
  type ResultSet,
  type SortBy,
  type TableInfo,
  type TypeCheck,
} from "./QueryEngine.ts";
import { STARTUP_SQL } from "./startup.ts";

interface Session {
  readonly worker: Worker;
  readonly db: AsyncDuckDB;
  readonly conn: AsyncDuckDBConnection;
}

async function start(): Promise<Session> {
  const worker = new Worker(workerUrl);
  // A worker that cannot even load reports it here only; without this the first query would wait for ever.
  const failed = new Promise<never>((_, reject) => {
    worker.addEventListener("error", (e) => reject(new Error(e.message || "The engine's worker could not start.")));
  });
  const db = new AsyncDuckDB(new VoidLogger(), worker);
  const ready = async () => {
    await db.instantiate(new URL(wasmUrl, location.href).href);
    const conn = await db.connect();
    for (const sql of STARTUP_SQL) await conn.query(sql);
    return { worker, db, conn };
  };
  return Promise.race([ready(), failed]);
}

export class DuckDbWasmEngine implements QueryEngine {
  private session: Promise<Session>;
  private tables: TableInfo[] = [];
  /** One thing at a time: the connection has a single active query, and an import is several. */
  private queue: Promise<unknown> = Promise.resolve();
  private exportSerial = 0;
  /** Rejects whatever is running when the engine is replaced under it. */
  private abandon: (() => void) | null = null;

  constructor() {
    this.session = start();
  }

  /** Resolves once queries can run. */
  async ready(): Promise<void> {
    await this.session;
  }

  private enqueue<T>(job: (s: Session) => Promise<T>): Promise<T> {
    const result = this.queue.then(async () => {
      const session = await this.session;
      const gone = new Promise<never>((_, reject) => (this.abandon = () => reject(new QueryCancelled())));
      return Promise.race([job(session), gone]);
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  private dbOf(s: Session): Db {
    return {
      rows: async (sql) =>
        (await s.conn.query(sql)).toArray().map((r: { toJSON(): Record<string, unknown> }) => r.toJSON()),
      // The worker reads the File in pieces, so a large one is never copied into memory whole.
      registerFile: (name, data) => s.db.registerFileHandle(name, data, DuckDBDataProtocol.BROWSER_FILEREADER, true),
      dropFile: async (name) => {
        await s.db.dropFile(name);
      },
    };
  }

  private put(table: TableInfo): TableInfo {
    const at = this.tables.findIndex((t) => sameTable(t.name, table.name));
    this.tables = at < 0 ? [...this.tables, table] : this.tables.with(at, table);
    return table;
  }

  importCsv(file: File, options: ImportOptions): Promise<TableInfo> {
    return this.enqueue(async (s) => this.put(await importCsv(this.dbOf(s), file, options)));
  }

  checkType(file: File, options: ImportOptions, column: string, type: ColumnType): Promise<TypeCheck> {
    return this.enqueue((s) => checkType(this.dbOf(s), file, options, column, type));
  }

  private async describe(s: Session, what: string): Promise<ColumnInfo[]> {
    return (await this.dbOf(s).rows(`DESCRIBE ${what}`)).map((c) => {
      const sqlType = String(c.column_type);
      return { name: String(c.column_name), type: columnTypeOf(sqlType), sqlType };
    });
  }

  /** Runs one statement so that it can be cancelled, and hands over its rows in batches. */
  private async stream(
    s: Session,
    sql: string,
    signal: AbortSignal,
    onRow: (row: (string | null)[]) => void,
    width: number,
  ): Promise<void> {
    if (signal.aborted) throw new QueryCancelled();
    const cancel = () => void s.conn.cancelSent().catch(() => undefined);
    signal.addEventListener("abort", cancel);
    try {
      const reader = await s.conn.send(sql, true);
      for await (const batch of reader) {
        if (signal.aborted) throw new QueryCancelled();
        const columns = Array.from({ length: width }, (_, i) => batch.getChildAt(i));
        for (let r = 0; r < batch.numRows; r++) onRow(columns.map((c) => (c?.get(r) as string | null) ?? null));
      }
      if (signal.aborted) throw new QueryCancelled();
    } catch (e) {
      throw signal.aborted ? new QueryCancelled() : e;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }

  run(duckSql: string, maxRows: number, signal: AbortSignal, sort?: SortBy): Promise<ResultSet> {
    return this.enqueue(async (s) => {
      const from = performance.now();
      const columns = await this.describe(s, duckSql);
      // Names can repeat in a result, so columns are addressed by position. The engine writes every value as text: a
      // 128-bit SUM or a DECIMAL would lose digits on its way through a JavaScript number.
      const names = columns.map((_, i) => `c${i}`);
      const list = names.map((n) => `CAST(${n} AS VARCHAR)`).join(", ");
      const order = sort ? ` ORDER BY c${sort.column} ${sort.descending ? "DESC NULLS LAST" : "ASC NULLS FIRST"}` : "";
      const rows: (string | null)[][] = [];
      await this.stream(
        s,
        `SELECT ${list} FROM (${duckSql}) AS q(${names.join(", ")})${order} LIMIT ${maxRows + 1}`,
        signal,
        (row) => rows.push(row),
        columns.length,
      );
      const truncated = rows.length > maxRows;
      if (truncated) rows.length = maxRows;
      return { columns, rows, truncated, elapsedMs: performance.now() - from };
    });
  }

  createTable(name: string, duckSql: string, signal: AbortSignal): Promise<TableInfo> {
    return this.enqueue(async (s) => {
      const id = quoteId(engineName(name));
      await this.stream(s, `CREATE OR REPLACE TABLE ${id} AS ${duckSql}`, signal, () => undefined, 0);
      const columns = await this.describe(s, id);
      const [n] = await this.dbOf(s).rows(`SELECT CAST(count(*) AS VARCHAR) AS n FROM ${id}`);
      return this.put({ name, origin: "derived", rowCount: Number(n?.n), columns, saved: false });
    });
  }

  exportCsv(duckSql: string, { bom }: { bom: boolean }): Promise<Blob> {
    return this.enqueue(async (s) => {
      const name = `export_${++this.exportSerial}.csv`;
      await s.conn.query(`COPY (${duckSql}) TO '${name}' (FORMAT csv, HEADER true, DELIMITER ',')`);
      try {
        const bytes = await s.db.copyFileToBuffer(name);
        return new Blob([...(bom ? ["\ufeff"] : []), bytes as Uint8Array<ArrayBuffer>], {
          type: "text/csv;charset=utf-8",
        });
      } finally {
        await s.db.dropFile(name).catch(() => undefined);
      }
    });
  }

  listTables(): Promise<TableInfo[]> {
    return Promise.resolve([...this.tables]);
  }

  dropTable(name: string): Promise<void> {
    return this.enqueue(async (s) => {
      await s.conn.query(`DROP TABLE IF EXISTS ${quoteId(engineName(name))}`);
      this.tables = this.tables.filter((t) => !sameTable(t.name, name));
    });
  }

  markSaved(name: string): void {
    this.tables = this.tables.map((t) => (sameTable(t.name, name) ? { ...t, saved: true } : t));
  }

  async restart(): Promise<void> {
    const old = this.session;
    this.session = start();
    this.tables = [];
    this.abandon?.();
    this.queue = Promise.resolve();
    void old.then((s) => s.worker.terminate()).catch(() => undefined);
    await this.session;
  }
}
