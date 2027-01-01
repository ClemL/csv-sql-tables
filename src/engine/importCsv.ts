// A CSV file into a table. The engine first loads every column as text into a staging table, refusing no row silently;
// then each column is promoted if all of it qualifies (inferTypes.ts). Runs against any DuckDB behind the Db interface,
// so the tests import with the same code as the browser.
import { columnNames, detectDelimiter, detectHeader, parseSample } from "./csvSample.ts";
import { bestDateFormat, convertSql, inferTypes, type Inferred } from "./inferTypes.ts";
import {
  engineName,
  ImportProblem,
  quoteId,
  quoteText,
  type ColumnInfo,
  type ColumnType,
  type ImportOptions,
  type TableInfo,
  type TypeCheck,
} from "./QueryEngine.ts";
import { linesAt, scanRecords, toUtf8 } from "./scanCsv.ts";

export interface Db {
  rows(sql: string): Promise<Record<string, unknown>[]>;
  registerFile(name: string, data: Blob): Promise<void>;
  dropFile(name: string): Promise<void>;
}

const SAMPLE_BYTES = 256 * 1024;
const LINES_SHOWN = 20;
const SQL_TYPES: Record<ColumnType, string> = {
  text: "VARCHAR",
  bigint: "BIGINT",
  decimal: "DECIMAL(18,4)",
  date: "DATE",
  timestamp: "TIMESTAMP",
};

interface Staged {
  readonly table: string;
  readonly names: readonly string[];
  readonly rowCount: number;
  readonly options: ImportOptions;
}

let serial = 0;

/** Loads the file as text, or throws the ImportProblem the user has to decide on. */
async function stage(db: Db, file: Blob, options: ImportOptions): Promise<Staged> {
  if (file.size === 0) throw new ImportProblem("empty", "The file is empty.");
  const utf8 = await toUtf8(file, options.encoding ?? "utf-8");
  const complete = utf8.size <= SAMPLE_BYTES;
  const sample = new TextDecoder().decode(await utf8.slice(0, SAMPLE_BYTES).arrayBuffer());
  const delimiter = options.delimiter ?? detectDelimiter(sample, complete);
  const records = parseSample(sample, delimiter, complete);
  // A first record longer than the sample: read it as far as it goes.
  const first = records[0] ?? parseSample(sample, delimiter, true)[0];
  if (!first) throw new ImportProblem("empty", "The file has no rows.");
  const hasHeader = options.hasHeader ?? detectHeader(records);
  const width = first.length;
  const names = columnNames(hasHeader ? first : null, width);

  const scan = await scanRecords(utf8, delimiter);
  const id = ++serial;
  const fileName = `import_${id}.csv`;
  const [table, rejects, scans] = [`__stage_${id}`, `__rejects_${id}`, `__scans_${id}`];
  await db.registerFile(fileName, scan.data);
  try {
    const cols = names.map((_, i) => `c${i}`);
    const value = (c: string) => (options.trimText ? `nullif(trim(${c}), '') AS ${c}` : c);
    await db.rows(
      `CREATE TABLE ${table} AS SELECT ${cols.map(value).join(", ")} FROM read_csv(${quoteText(fileName)},
        auto_detect=false, header=${hasHeader}, delim=${quoteText(delimiter)}, quote='"', escape='"', nullstr='',
        columns={${cols.map((c) => `'${c}': 'VARCHAR'`).join(", ")}}, strict_mode=true, null_padding=false,
        store_rejects=true, rejects_limit=0, rejects_table='${rejects}', rejects_scan='${scans}')`,
    );
    // One row can fail in several ways; it is still one row.
    const bad = await db.rows(
      `SELECT CAST(line_byte_position AS VARCHAR) AS at FROM ${rejects} GROUP BY line, line_byte_position ORDER BY min(line_byte_position)`,
    );
    const rowCount = Number((await db.rows(`SELECT CAST(count(*) AS VARCHAR) AS n FROM ${table}`))[0]?.n);
    await db.rows(`DROP TABLE ${rejects}`);
    await db.rows(`DROP TABLE ${scans}`);

    // A file with one column has rows that are blank on purpose, which only the engine counts.
    const expected = scan.records - (hasHeader ? 1 : 0);
    const lost = width > 1 ? expected - rowCount - bad.length : 0;
    if ((bad.length > 0 || lost > 0) && !options.skipBadRows) {
      const lines = await linesAt(
        scan.data,
        bad.slice(0, LINES_SHOWN).map((b) => Number(b.at)),
      );
      await db.rows(`DROP TABLE ${table}`);
      const n = bad.length + Math.max(0, lost);
      throw new ImportProblem(
        "bad-rows",
        `${n.toLocaleString("en-US")} ${n === 1 ? "row does" : "rows do"} not fit the ${width} columns of this file.`,
        { count: n, lines, goodRows: rowCount },
      );
    }
    return { table, names, rowCount, options: { ...options, delimiter, hasHeader } };
  } catch (e) {
    if (!(e instanceof ImportProblem)) await db.rows(`DROP TABLE IF EXISTS ${table}`).catch(() => undefined);
    throw e;
  } finally {
    await db.dropFile(fileName);
  }
}

/** Imports the file, replacing the table if it exists (a file read again with other options). */
export async function importCsv(db: Db, file: Blob, options: ImportOptions): Promise<TableInfo> {
  const s = await stage(db, file, options);
  try {
    const inferred = await inferTypes(db, s.table, s.names.length, options.sheet !== undefined);
    const columns: ColumnInfo[] = [];
    const list: string[] = [];
    for (const [i, name] of s.names.entries()) {
      const chosen = options.typeOverrides?.[name];
      let how: Inferred = inferred[i]!;
      if (chosen && chosen !== how.type) {
        const dated = chosen === "date" || chosen === "timestamp";
        const format = dated ? (how.format ?? (await bestDateFormat(db, s.table, `c${i}`)).format) : undefined;
        how = { type: chosen, ...(format ? { format } : {}), note: "Type set by you." };
      }
      const value = how.float ? `TRY_CAST(c${i} AS DOUBLE)` : convertSql(`c${i}`, how.type, how.format);
      list.push(`${value} AS ${quoteId(name)}`);
      const sqlType = how.float ? "DOUBLE" : SQL_TYPES[how.type];
      columns.push({ name, type: how.type, sqlType, ...(how.note ? { note: how.note } : {}) });
    }
    await db.rows(
      `CREATE OR REPLACE TABLE ${quoteId(engineName(options.tableName))} AS SELECT ${list.join(", ")} FROM ${s.table}`,
    );
    return {
      name: options.tableName,
      origin: "file",
      rowCount: s.rowCount,
      columns,
      saved: true,
      imported: s.options,
    };
  } finally {
    await db.rows(`DROP TABLE IF EXISTS ${s.table}`);
  }
}

/** How many of a column's values a type would turn into NULL. */
export async function checkType(
  db: Db,
  file: Blob,
  options: ImportOptions,
  column: string,
  type: ColumnType,
): Promise<TypeCheck> {
  const s = await stage(db, file, { ...options, skipBadRows: true });
  try {
    const i = s.names.indexOf(column);
    if (i < 0) throw new Error(`The file has no column named ${column}.`);
    const c = `c${i}`;
    const dated = type === "date" || type === "timestamp";
    const format = dated ? (await bestDateFormat(db, s.table, c)).format : undefined;
    const fails = `${c} IS NOT NULL AND (${convertSql(c, type, format)}) IS NULL`;
    const [counts] = await db.rows(
      `SELECT CAST(count(${c}) AS VARCHAR) AS n, CAST(count(*) FILTER (WHERE ${fails}) AS VARCHAR) AS bad FROM ${s.table}`,
    );
    const examples = await db.rows(`SELECT DISTINCT ${c} AS v FROM ${s.table} WHERE ${fails} LIMIT 3`);
    return {
      nonEmpty: Number(counts?.n),
      failures: Number(counts?.bad),
      examples: examples.map((e) => String(e.v)),
    };
  } finally {
    await db.rows(`DROP TABLE IF EXISTS ${s.table}`);
  }
}
