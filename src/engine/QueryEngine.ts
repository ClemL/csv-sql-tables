// The boundary between the app and whatever runs the SQL. Everything above it knows tables, columns and results as
// text, so a native DuckDB (Tauri) could replace DuckDB-Wasm without touching the UI or the translator.

export type ColumnType = "text" | "bigint" | "decimal" | "date" | "timestamp";

export interface ColumnInfo {
  readonly name: string;
  readonly type: ColumnType;
  /** The engine's own type name, for display: "VARCHAR", "HUGEINT", "DECIMAL(18,4)". */
  readonly sqlType?: string;
  /** Shown on the column: how an ambiguous date was read, for example. */
  readonly note?: string;
}

export interface TableInfo {
  /** As the user writes it: "claims" or "#totals". */
  readonly name: string;
  readonly origin: "file" | "derived";
  readonly rowCount: number;
  readonly columns: readonly ColumnInfo[];
  /** Whether the table's contents exist in a file on disk. */
  readonly saved: boolean;
  /** For a file: how it was read, so the options dialog opens on the choices in force. */
  readonly imported?: ImportOptions;
}

export type Delimiter = "," | "\t" | "|" | ";";
export type Encoding = "utf-8" | "windows-1252";

export interface ImportOptions {
  /** "claims" */
  readonly tableName: string;
  /** Omitted: detected. */
  readonly delimiter?: Delimiter;
  /** Omitted: detected. */
  readonly hasHeader?: boolean;
  /** Default "utf-8". */
  readonly encoding?: Encoding;
  /** Default false. */
  readonly trimText?: boolean;
  /** By column name: { NDC: "text" }. */
  readonly typeOverrides?: Readonly<Record<string, ColumnType>>;
  /** For an Excel workbook: the sheet, which reaches the engine as a CSV. */
  readonly sheet?: string;
  /** The Excel row the table starts at, when there are titles above it. Omitted: the first row with a value. */
  readonly firstRow?: number;
  /** Load the file without its malformed rows. Default false: they stop the import with an ImportProblem. */
  readonly skipBadRows?: boolean;
}

/** An import that needs the user's decision before anything is loaded. */
export class ImportProblem extends Error {
  readonly kind: "bad-rows" | "encoding" | "empty";
  readonly count: number;
  /** The first 20 line numbers in the file, counting from 1. */
  readonly lines: readonly number[];
  readonly goodRows: number;
  constructor(
    kind: ImportProblem["kind"],
    message: string,
    detail: { count?: number; lines?: readonly number[]; goodRows?: number } = {},
  ) {
    super(message);
    this.name = "ImportProblem";
    this.kind = kind;
    this.count = detail.count ?? 0;
    this.lines = detail.lines ?? [];
    this.goodRows = detail.goodRows ?? 0;
  }
}

export interface SortBy {
  /** Zero-based position of the column in the result. */
  readonly column: number;
  readonly descending: boolean;
}

export interface ResultSet {
  readonly columns: readonly ColumnInfo[];
  /** Every value as text exactly as the engine writes it; null for NULL. Never a JavaScript number. */
  readonly rows: readonly (readonly (string | null)[])[];
  readonly truncated: boolean;
  readonly elapsedMs: number;
}

export interface TypeCheck {
  readonly nonEmpty: number;
  /** How many non-empty values would become NULL as this type. */
  readonly failures: number;
  readonly examples: readonly string[];
}

export interface QueryEngine {
  importCsv(file: File, options: ImportOptions): Promise<TableInfo>;
  /** What converting one column of the file to a type would lose. Loads nothing. */
  checkType(file: File, options: ImportOptions, column: string, type: ColumnType): Promise<TypeCheck>;
  run(duckSql: string, maxRows: number, signal: AbortSignal, sort?: SortBy): Promise<ResultSet>;
  /** Creates or replaces a derived table from a SELECT. The caller has checked that the name may be used. */
  createTable(name: string, duckSql: string, signal: AbortSignal): Promise<TableInfo>;
  exportCsv(duckSql: string, options: { bom: boolean }): Promise<Blob>;
  listTables(): Promise<TableInfo[]>;
  dropTable(name: string): Promise<void>;
  markSaved(name: string): void;
  /** Discards the engine and every table in it, then starts a new one. */
  restart(): Promise<void>;
}

export class QueryCancelled extends Error {
  constructor() {
    super("The query was cancelled.");
    this.name = "QueryCancelled";
  }
}

/** The name inside the engine: "#totals" and "totals" are one table. */
export const engineName = (name: string): string => name.replace(/^#+/, "");
export const sameTable = (a: string, b: string): boolean => engineName(a).toLowerCase() === engineName(b).toLowerCase();
/** A quoted DuckDB identifier. */
export const quoteId = (name: string): string => `"${name.replace(/"/g, '""')}"`;
/** A DuckDB string literal. */
export const quoteText = (text: string): string => `'${text.replace(/'/g, "''")}'`;

/** The app's five column types from the engine's many. */
export function columnTypeOf(sqlType: string): ColumnType {
  const t = sqlType.toUpperCase();
  if (/^(U?(TINY|SMALL|BIG|HUGE)INT|U?INTEGER)$/.test(t)) return "bigint";
  if (/^(DECIMAL|DOUBLE|FLOAT)/.test(t)) return "decimal";
  if (t === "DATE") return "date";
  if (t.startsWith("TIMESTAMP")) return "timestamp";
  return "text";
}
