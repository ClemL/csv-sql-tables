// What may run. The app is a query tool over the loaded tables, so only SELECT and DROP TABLE pass; everything that
// writes, configures the engine or reads files is refused by name before anything is translated. The engine has no
// files or network to reach in the browser either (the Content-Security-Policy sees to that); this is the first lock.
import { isObject, kindOf, nameOf, spanOf, type Fields, type Json } from "./ast.ts";
import { SqlError } from "./errors.ts";
import { withoutComments } from "./splitBatches.ts";

const NO_WRITES = "Only SELECT, SELECT INTO and DROP TABLE run here; the loaded files are never changed.";
const NO_FILES = "Queries can only read the tables in the list. Add files with Add CSV.";

const REFUSED: Readonly<Record<string, string>> = {
  UPDATE: `UPDATE is not supported. ${NO_WRITES} To change values, SELECT the new values INTO another table.`,
  DELETE: `DELETE is not supported. ${NO_WRITES} To drop rows, SELECT the ones to keep INTO another table.`,
  INSERT: `INSERT is not supported. ${NO_WRITES} To combine rows, use UNION ALL with INTO.`,
  MERGE: `MERGE is not supported. ${NO_WRITES}`,
  TRUNCATE: `TRUNCATE is not supported. ${NO_WRITES}`,
  CREATE: `CREATE is not supported. Use SELECT ... INTO #name to make a table.`,
  ALTER: `ALTER is not supported. ${NO_WRITES}`,
  DECLARE: "Variables (DECLARE) are not supported. Write the value into the query.",
  SET: "SET is not supported. Write the value into the query.",
  EXEC: "Stored procedures (EXEC) are not supported.",
  EXECUTE: "Stored procedures (EXECUTE) are not supported.",
  IF: "IF is not supported. Use CASE inside a SELECT, or DROP TABLE IF EXISTS.",
  WHILE: "WHILE is not supported.",
  BEGIN: "BEGIN is not supported: there are no blocks or transactions here.",
  COMMIT: "Transactions are not supported.",
  ROLLBACK: "Transactions are not supported.",
  PRINT: "PRINT is not supported. SELECT the value instead.",
  USE: "USE is not supported: there is one set of tables, the list on the left.",
  GRANT: "Permissions are not supported.",
  COPY: `COPY is not supported. ${NO_FILES}`,
  ATTACH: `ATTACH is not supported. ${NO_FILES}`,
  DETACH: `DETACH is not supported. ${NO_FILES}`,
  INSTALL: "INSTALL is not supported: the engine never downloads anything.",
  LOAD: "LOAD is not supported: the engine never downloads anything.",
  PRAGMA: "PRAGMA is not supported: the app sets the engine's options itself.",
  RESET: "RESET is not supported: the app sets the engine's options itself.",
  CALL: "CALL is not supported.",
  EXPORT: `EXPORT is not supported. Use Save CSV on a table or result.`,
  IMPORT: `IMPORT is not supported. ${NO_FILES}`,
  EXPLAIN: "EXPLAIN is not supported.",
  DESCRIBE: "DESCRIBE is not supported. The table list shows each table's columns and types.",
  SHOW: "SHOW is not supported. The table list shows every table.",
  VACUUM: "VACUUM is not supported.",
  CHECKPOINT: "CHECKPOINT is not supported.",
};

/** Refuses a statement by its first word, before parsing: many of these the parser reads in its own way. */
export function guardStart(sql: string): void {
  const word = /^[\s(]*([A-Za-z_]+)/.exec(withoutComments(sql))?.[1]?.toUpperCase();
  const why = word ? REFUSED[word] : undefined;
  if (why) {
    const start = sql.toUpperCase().indexOf(word!);
    throw new SqlError(why, { start, end: start + word!.length });
  }
}

/** Functions that read files, run other SQL or report on the engine. */
const FILE_FUNCTION =
  /^(read_|scan_|sniff_|glob$|parquet_|st_read|query$|query_table$|duckdb_|pragma_|getenv$|which_secret$|getvariable$|current_setting$|openrowset$|openquery$|opendatasource$|bulk$|sqlite_|postgres_|mysql_|iceberg_|delta_|ducklake_|test_all_types$|repeat_row$|copy_|from_substrait|set_config$|load_|install_|nextval$|currval$|write_|csv_|json_execute|enable_|disable_)/i;
/** Functions that may stand where a table does. */
const TABLE_FUNCTIONS = new Set(["STRING_SPLIT", "GENERATE_SERIES", "RANGE", "UNNEST"]);

const UNSUPPORTED_KINDS: Readonly<Record<string, string>> = {
  pivot: "PIVOT is not supported. Use SUM(CASE WHEN ... THEN ... END) for each column.",
  unpivot: "UNPIVOT is not supported. Use CROSS APPLY (VALUES (...), (...)) v(name, value).",
  parameter: "Variables (@name) are not supported. Write the value into the query.",
  command: "This statement is not supported. " + NO_WRITES,
};

const STATEMENTS = new Set(["select", "union", "except", "intersect", "drop_table", "subquery", "paren"]);

export function guardTree(ast: Json, sql: string): void {
  const top = kindOf(ast);
  if (!top || !STATEMENTS.has(top.kind)) {
    const word = (top?.kind ?? "This statement").replace(/_.*/, "").toUpperCase();
    throw new SqlError(REFUSED[word] ?? `This statement is not supported. ${NO_WRITES}`, { start: 0, end: sql.length });
  }
  visit(ast);
}

function visit(v: Json): void {
  if (Array.isArray(v)) {
    for (const item of v) visit(item);
    return;
  }
  if (!isObject(v)) return;
  const n = kindOf(v);
  if (n) check(n.kind, n.body);
  if (isObject(v.top)) {
    if (v.top.percent) throw new SqlError("TOP ... PERCENT is not supported. Use TOP with a number of rows.");
    if (v.top.with_ties)
      throw new SqlError("TOP ... WITH TIES is not supported. Use RANK() OVER (ORDER BY ...) in a subquery.");
  }
  if (Array.isArray(v.for_xml) && v.for_xml.length)
    throw new SqlError("FOR XML is not supported. To join values into one text, use STRING_AGG(column, ',').");
  if (Array.isArray(v.for_json) && v.for_json.length) throw new SqlError("FOR JSON is not supported.");
  if (isObject(v.from)) for (const s of (v.from.expressions as Json[]) ?? []) checkSource(s);
  if (Array.isArray(v.joins)) for (const j of v.joins as Fields[]) checkSource(j.this);
  for (const child of Object.values(v)) if (typeof child === "object") visit(child);
}

function check(kind: string, body: Fields): void {
  const why = UNSUPPORTED_KINDS[kind];
  if (why) throw new SqlError(why);
  if (kind === "function") {
    const name = String(body.name);
    if (FILE_FUNCTION.test(name)) throw new SqlError(`${name.toUpperCase()} is not allowed. ${NO_FILES}`);
  } else if (/^read_|_scan$/.test(kind)) throw new SqlError(`${kind.toUpperCase()} is not allowed. ${NO_FILES}`);
  if (kind === "column" && nameOf(body.name)?.startsWith("@"))
    throw new SqlError("Variables (@name) are not supported. Write the value into the query.", spanOf(body.name));
}

function checkSource(v: Json): void {
  let n = kindOf(v);
  if (n?.kind === "alias") n = kindOf(n.body.this);
  if (!n) return;
  if (n.kind === "function" && !TABLE_FUNCTIONS.has(String(n.body.name).toUpperCase()))
    throw new SqlError(`${String(n.body.name).toUpperCase()} cannot be used as a table. ${NO_FILES}`);
  if (n.kind === "literal") throw new SqlError(`A file name cannot be used as a table. ${NO_FILES}`);
}
