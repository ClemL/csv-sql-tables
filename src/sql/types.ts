// What type an expression has, from the loaded tables' columns: enough to tell text from numbers from dates, which is
// what the rules need (is this + addition or concatenation?). Unknown is a real answer; a rule then leaves the
// expression alone.
import type { ColumnType } from "../engine/QueryEngine.ts";
import { isObject, kindOf, literalOf, nameOf, type Fields, type Json } from "./ast.ts";

export type SqlType = "text" | "number" | "date" | "timestamp" | "unknown";
export type Columns = Map<string, SqlType>;

export interface Source {
  readonly alias: string;
  /** null: a source whose columns are not known. */
  readonly columns: Columns | null;
}
export interface Scope {
  readonly sources: Source[];
  readonly ctes: Map<string, Columns | null>;
  readonly parent: Scope | null;
}
export type TableLookup = (name: string) => readonly { name: string; type: ColumnType }[] | null;

const key = (name: string) => name.toLowerCase();
export const fromColumnType = (t: ColumnType): SqlType => (t === "bigint" || t === "decimal" ? "number" : t);

const TEXT_FUNCTIONS = new Set(
  (
    "CONCAT CONCAT_WS LEFT RIGHT UPPER LOWER LTRIM RTRIM TRIM REPLACE SUBSTRING STUFF REPLICATE REVERSE FORMAT DATENAME " +
    "STRING_AGG CHAR NCHAR SPACE STR QUOTENAME TRANSLATE LISTAGG"
  ).split(" "),
);
const NUMBER_FUNCTIONS = new Set(
  (
    "LEN DATALENGTH CHARINDEX PATINDEX DATEDIFF DATEDIFF_BIG DATEPART DATE_PART YEAR MONTH DAY COUNT COUNT_BIG SUM AVG ABS " +
    "ROUND CEILING CEIL FLOOR POWER SQRT SQUARE SIGN ISNUMERIC ROW_NUMBER RANK DENSE_RANK NTILE EXP LOG LOG10 STDEV VAR " +
    "ASCII UNICODE RAND PI"
  ).split(" "),
);
const DATE_FUNCTIONS = new Set(["EOMONTH", "DATEFROMPARTS"]);
const TIMESTAMP_FUNCTIONS = new Set(["GETDATE", "SYSDATETIME", "GETUTCDATE", "SYSUTCDATETIME", "CURRENT_TIMESTAMP"]);
const TEXT_KINDS = new Set([
  "concat",
  "upper",
  "lower",
  "trim",
  "substring",
  "string_agg",
  "replace",
  "reverse",
  "left",
  "right",
  "list_agg",
]);
const NUMBER_KINDS = new Set(
  "count sum avg abs ceil floor round sub mul div mod neg row_number rank dense_rank n_tile length year month day extract sqrt power bitwise_and bitwise_or bitwise_xor".split(
    " ",
  ),
);

/** A cast target: VARCHAR(10), DATE, DATETIME2… */
export function dataType(to: Json): { type: SqlType; length: number | null } {
  if (!isObject(to)) return { type: "unknown", length: null };
  const raw = String(to.data_type === "custom" ? to.name : to.data_type).toUpperCase();
  const length = typeof to.length === "number" ? to.length : Number(/\((\d+)\)/.exec(raw)?.[1] ?? NaN);
  const size = Number.isFinite(length) ? length : null;
  if (/CHAR|TEXT|STRING|SYSNAME|UNIQUEIDENTIFIER/.test(raw)) return { type: "text", length: size };
  if (/^DATE$/.test(raw)) return { type: "date", length: null };
  if (/DATETIME|TIMESTAMP/.test(raw)) return { type: "timestamp", length: null };
  if (/INT|DECIMAL|NUMERIC|FLOAT|REAL|DOUBLE|MONEY|BIT/.test(raw)) return { type: "number", length: null };
  return { type: "unknown", length: null };
}

function columnType(name: string, table: string | null, scope: Scope): SqlType {
  for (let s: Scope | null = scope; s; s = s.parent) {
    let blind = false;
    for (const source of s.sources) {
      if (table !== null && key(source.alias) !== key(table)) continue;
      const hit = source.columns?.get(key(name));
      if (hit) return hit;
      if (!source.columns) blind = true;
    }
    // A source with unknown columns may own the name, so an outer match would be a guess.
    if (blind) return "unknown";
  }
  return "unknown";
}

const isDated = (t: SqlType) => t === "date" || t === "timestamp";

/** The type several branches share: text wins, as it does for CASE in SQL Server only when all are text. */
function common(types: SqlType[]): SqlType {
  const known = types.filter((t) => t !== "unknown");
  if (!known.length) return "unknown";
  return known.every((t) => t === known[0]) ? known[0]! : "unknown";
}

/** Whether a branch says nothing about the type: NULL. */
const isNull = (v: Json) => isObject(v) && "null" in v;

export function typeOf(v: Json, scope: Scope): SqlType {
  const n = kindOf(v);
  if (!n) return "unknown";
  const { kind, body } = n;
  const of = (x: Json) => typeOf(x, scope);
  switch (kind) {
    case "literal": {
      const t = literalOf(v)!.type;
      return t === "number"
        ? "number"
        : /string/.test(t)
          ? "text"
          : t === "timestamp"
            ? "timestamp"
            : t === "date"
              ? "date"
              : "unknown";
    }
    case "column":
      return columnType(nameOf(body.name) ?? "", nameOf(body.table), scope);
    case "cast":
    case "try_cast":
      return dataType(body.to).type;
    case "paren":
    case "alias":
    case "annotated":
    case "max":
    case "min":
    case "any_value":
    case "within_group":
    case "window_function":
      return of(body.this);
    case "add": {
      const [l, r] = [of(body.left), of(body.right)];
      if (l === "text" || r === "text") return "text";
      if (isDated(l) || isDated(r)) return isDated(l) ? l : r;
      return l === "number" && r === "number" ? "number" : "unknown";
    }
    case "case": {
      const branches = ((body.whens as Json[][] | undefined) ?? []).map((w) => w[1]);
      if (body.else_) branches.push(body.else_);
      return common(branches.filter((b) => !isNull(b)).map(of));
    }
    case "coalesce":
      return common(((body.expressions as Json[]) ?? []).map(of));
    case "subquery": {
      const cols = outputOf(body.this, scope);
      return cols?.length === 1 ? cols[0]!.type : "unknown";
    }
    case "function": {
      const name = String(body.name).toUpperCase();
      const args = (body.args as Json[]) ?? [];
      if (TEXT_FUNCTIONS.has(name)) return "text";
      if (NUMBER_FUNCTIONS.has(name)) return "number";
      if (DATE_FUNCTIONS.has(name)) return "date";
      if (TIMESTAMP_FUNCTIONS.has(name)) return "timestamp";
      if (name === "CONVERT" || name === "TRY_CONVERT") return dataType(kindOf(args[0])?.body ?? null).type;
      if (name === "ISNULL" || name === "NULLIF" || name === "LAG" || name === "LEAD" || name === "FIRST_VALUE")
        return of(args[0]);
      if (name === "IIF")
        return common(
          args
            .slice(1, 3)
            .filter((a) => !isNull(a))
            .map(of),
        );
      if (name === "DATEADD") return of(args[2]);
      return "unknown";
    }
    default:
      if (TEXT_KINDS.has(kind)) return "text";
      if (NUMBER_KINDS.has(kind)) return "number";
      return "unknown";
  }
}

export interface Output {
  readonly name: string | null;
  readonly type: SqlType;
}

/** The columns a query returns, or null when a * covers a source whose columns are not known. */
export function outputOf(query: Json, parent: Scope | null, lookup?: TableLookup): Output[] | null {
  const n = kindOf(query);
  if (!n) return null;
  if (n.kind === "union" || n.kind === "except" || n.kind === "intersect") {
    const l = outputOf(n.body.left, parent, lookup);
    const r = outputOf(n.body.right, parent, lookup);
    if (!l || !r) return l;
    return l.map((c, i) => ({ name: c.name, type: common([c.type, r[i]?.type ?? "unknown"]) }));
  }
  if (n.kind === "subquery" || n.kind === "paren") return outputOf(n.body.this, parent, lookup);
  if (n.kind !== "select") return null;
  const scope = scopeOf(n.body, parent, lookup ?? lookupOf(parent));
  const out: Output[] = [];
  for (const e of (n.body.expressions as Json[]) ?? []) {
    const x = kindOf(e);
    if (x?.kind === "star") {
      const only = nameOf(x.body.table);
      for (const s of scope.sources) {
        if (only !== null && key(s.alias) !== key(only)) continue;
        if (!s.columns) return null;
        for (const [name, type] of s.columns) out.push({ name, type });
      }
    } else if (x?.kind === "alias") out.push({ name: nameOf(x.body.alias), type: typeOf(x.body.this, scope) });
    else if (x?.kind === "column") out.push({ name: nameOf(x.body.name), type: typeOf(e, scope) });
    else out.push({ name: null, type: typeOf(e, scope) });
  }
  return out;
}

const lookups = new WeakMap<Scope, TableLookup>();
const lookupOf = (scope: Scope | null): TableLookup => {
  for (let s = scope; s; s = s.parent) {
    const hit = lookups.get(s);
    if (hit) return hit;
  }
  return () => null;
};

function toColumns(cols: Output[] | null, rename: Json): Columns | null {
  if (!cols) return null;
  const names = Array.isArray(rename) ? rename.map(nameOf) : [];
  const map: Columns = new Map();
  cols.forEach((c, i) => {
    const name = names[i] ?? c.name;
    if (name) map.set(key(name), c.type);
  });
  return map;
}

function sourceOf(v: Json, scope: Scope, lookup: TableLookup): Source | null {
  const n = kindOf(v);
  if (!n) return null;
  if (n.kind === "table") {
    const name = nameOf(n.body.name) ?? "";
    const alias = nameOf(n.body.alias) ?? name;
    for (let s: Scope | null = scope; s; s = s.parent) {
      const cte = s.ctes.get(key(name));
      if (cte !== undefined) return { alias, columns: cte };
    }
    const cols = lookup(name);
    return { alias, columns: cols && new Map(cols.map((c) => [key(c.name), fromColumnType(c.type)])) };
  }
  if (n.kind === "subquery") {
    const alias = nameOf(n.body.alias) ?? "";
    return { alias, columns: toColumns(outputOf(n.body.this, scope, lookup), n.body.column_aliases) };
  }
  if (n.kind === "alias") return { alias: nameOf(n.body.alias) ?? "", columns: null };
  return { alias: "", columns: null };
}

/** The tables a SELECT can name, with their columns' types. */
export function scopeOf(select: Fields, parent: Scope | null, lookup: TableLookup): Scope {
  const scope: Scope = { sources: [], ctes: new Map(), parent };
  lookups.set(scope, lookup);
  addCtes(select.with, scope, lookup);
  const from = isObject(select.from) ? ((select.from.expressions as Json[]) ?? []) : [];
  const joins = ((select.joins as Fields[]) ?? []).map((j) => j.this);
  for (const s of [...from, ...joins]) {
    const source = sourceOf(s, scope, lookup);
    if (source) scope.sources.push(source);
  }
  return scope;
}

function addCtes(withClause: Json, scope: Scope, lookup: TableLookup): void {
  if (!isObject(withClause)) return;
  for (const cte of (withClause.ctes as Fields[]) ?? []) {
    const name = nameOf(cte.alias);
    if (!name) continue;
    // A recursive CTE names itself; its columns are unknown until it has been read once.
    scope.ctes.set(key(name), null);
    scope.ctes.set(key(name), toColumns(outputOf(cte.this, scope, lookup), cte.columns));
  }
}

/** A scope for a union's own WITH clause, which its branches can use. */
export function withScope(body: Fields, parent: Scope | null, lookup: TableLookup): Scope | null {
  if (!isObject(body.with)) return parent;
  const scope: Scope = { sources: [], ctes: new Map(), parent };
  lookups.set(scope, lookup);
  addCtes(body.with, scope, lookup);
  return scope;
}
