// Rewrites on the T-SQL tree, before translation. Where the engine needs something the T-SQL printer cannot write (||,
// strftime), a rule leaves a call to an SI_ function, which rules/duckdb.ts turns into the real thing afterwards.
//
// R1  + joins text                         R5  CONVERT date styles
// R2  dbo. removed, other schemas refused  R6  FORMAT date patterns
// R3  GETDATE() is fixed for the run       (R4, APPLY, is in rules/duckdb.ts)
// Beyond the spec, because the engine's own answer would be silently different from SQL Server's:
// R7  comparisons NOCASE does not reach: COUNT(DISTINCT), PARTITION BY, CHARINDEX (LIKE and UNION: rules/duckdb.ts)
// R8  varchar(n) cuts text to n; BIT is 0 or 1; int cuts decimals off; LEN ignores trailing spaces; DATEADD keeps a date a date;
//     DATEPART(weekday) counts from 1; STRING_SPLIT is a table
import {
  become,
  call,
  cast,
  ident,
  isObject,
  kindOf,
  literalOf,
  nameOf,
  numLit,
  spanOf,
  textLit,
  walkUp,
  type Fields,
  type Json,
  type Node,
} from "../ast.ts";
import { SqlError } from "../errors.ts";
import { dataType, scopeOf, typeOf, withScope, type Scope, type TableLookup } from "../types.ts";
import { RESERVED } from "./reserved.ts";
import { convertStyle, formatPattern, parseStyles } from "./patterns.ts";

export interface TsqlContext {
  readonly lookup: TableLookup;
  /** The names in the table list, for "there is no table named". */
  readonly tableNames: () => readonly string[];
  /** "2026-12-26 10:15:00.123", in local time. */
  readonly now: string;
  /** Set when a + was left alone because an operand's type is unknown. */
  plusHint: boolean;
}

const TEXT: Fields = { data_type: "var_char", length: null, parenthesized_length: false };
const custom = (name: string): Fields => ({ data_type: "custom", name });
const NOW = new Set(["GETDATE", "SYSDATETIME", "CURRENT_TIMESTAMP", "GETUTCDATE", "SYSUTCDATETIME"]);

export function rewriteTsql(ast: Json, context: TsqlContext): void {
  const done = new WeakSet<Fields>();
  const once = <T extends Node>(n: T): T => {
    done.add(n);
    return n;
  };
  const strip = (id: Json) => {
    if (isObject(id) && typeof id.name === "string") id.name = id.name.replace(/^#+/, "");
  };

  const visit = (v: Json, scope: Scope | null): void => {
    if (Array.isArray(v)) {
      for (const item of v) visit(item, scope);
      return;
    }
    if (!isObject(v)) return;
    const n = kindOf(v);
    if (!n) {
      for (const child of Object.values(v)) if (typeof child === "object") visit(child, scope);
      return;
    }
    let inner = scope;
    if (n.kind === "select") {
      sources(n.body);
      inner = scopeOf(n.body, scope, context.lookup);
    } else if (n.kind === "union" || n.kind === "except" || n.kind === "intersect")
      inner = withScope(n.body, scope, context.lookup);
    else if (n.kind === "table") table(n.body, scope);
    else if (scope && !done.has(v)) expression(v, n.kind, n.body, scope);
    // The rule may have replaced the node, so walk what is there now.
    for (const child of Object.values(kindOf(v)?.body ?? v)) if (typeof child === "object") visit(child, inner);
  };

  /** R2, and names: "#totals" is the engine's "totals". */
  const table = (body: Fields, scope: Scope | null) => {
    const schema = nameOf(body.schema);
    const catalog = nameOf(body.catalog);
    const written = nameOf(body.name) ?? "";
    if (catalog !== null || (schema !== null && schema.toLowerCase() !== "dbo"))
      throw new SqlError(
        `${[catalog, schema, written].filter((x) => x !== null).join(".")} names another ${catalog !== null ? "database" : "schema"}. Every table here is in dbo, so write ${written} on its own.`,
        spanOf(body.catalog) ?? spanOf(body.schema),
      );
    body.schema = null;
    strip(body.name);
    strip(body.alias);
    const name = nameOf(body.name) ?? "";
    for (let s = scope; s; s = s.parent) if (s.ctes.has(name.toLowerCase())) return;
    if (context.lookup(name)) return;
    const names = context.tableNames();
    throw new SqlError(
      `There is no table named ${written}. ${names.length ? `Tables: ${names.slice(0, 8).join(", ")}${names.length > 8 ? ", …" : ""}.` : "Add a CSV file first."}`,
      spanOf(body.name),
    );
  };

  /** FROM STRING_SPLIT(x, ',') s, which the engine has as a list function rather than a table. */
  const sources = (select: Fields) => {
    const fix = (holder: Fields | Json[], key: string | number) => {
      const at = (holder as Record<string | number, Json>)[key];
      let n = kindOf(at);
      let alias: Json = ident("string_split");
      if (n?.kind === "alias") {
        alias = n.body.alias;
        n = kindOf(n.body.this);
      }
      if (n?.kind !== "function" || String(n.body.name).toUpperCase() !== "STRING_SPLIT") return;
      const args = n.body.args as Json[];
      if (args.length !== 2) throw new SqlError("STRING_SPLIT takes two arguments here: the text and the separator.");
      (holder as Record<string | number, Json>)[key] = {
        subquery: {
          this: {
            select: {
              ...emptySelect(),
              expressions: [
                {
                  alias: {
                    this: call("SI_SPLIT", ...args),
                    alias: ident("value"),
                    column_aliases: [],
                    alias_explicit_as: true,
                    pre_alias_comments: [],
                    trailing_comments: [],
                  },
                },
              ],
            },
          },
          alias,
          column_aliases: [],
          alias_explicit_as: true,
          order_by: null,
          limit: null,
          offset: null,
          lateral: false,
          modifiers_inside: false,
          trailing_comments: [],
        },
      };
    };
    const from = isObject(select.from) ? (select.from.expressions as Json[]) : [];
    from.forEach((_, i) => fix(from, i));
    for (const j of (select.joins as Fields[]) ?? []) fix(j, "this");
  };

  const expression = (v: Fields, kind: string, body: Fields, scope: Scope): void => {
    const type = (x: Json) => typeOf(x, scope);
    switch (kind) {
      case "column":
        strip(body.table);
        return;
      case "star":
        strip(body.table);
        return;
      case "dot": {
        // dbo.claims.NDC reads as column "claims" of table "dbo", then field NDC.
        const c = kindOf(body.this);
        if (c?.kind === "column" && nameOf(c.body.table)?.toLowerCase() === "dbo") {
          const column = { ...c.body, name: body.field, table: c.body.name };
          become(v, { column });
          strip(column.table);
        }
        return;
      }
      case "add": {
        const l = type(body.left);
        const r = type(body.right);
        if (l === "text" || r === "text") become(v, call("SI_CONCAT", body.left, body.right));
        else if (l === "unknown" || r === "unknown") context.plusHint = true;
        return;
      }
      case "count":
        if (body.distinct && type(body.this) === "text") body.this = call("LOWER", body.this);
        return;
      case "cast":
      case "try_cast": {
        const to = dataType(body.to);
        if (to.type === "text") {
          const plain = { ...body, to: TEXT };
          if (to.length === null) become(v, once({ [kind]: plain }));
          else become(v, call("LEFT", once({ [kind]: plain }), numLit(to.length)));
        } else if (/^BIT$/i.test(String((body.to as Fields).name ?? (body.to as Fields).data_type)))
          become(v, call(kind === "cast" ? "SI_BIT" : "SI_TRY_BIT", body.this));
        else if (
          /^(BIG|SMALL|TINY|BIG_|SMALL_|TINY_)?INT(EGER)?$/i.test(
            String((body.to as Fields).name ?? (body.to as Fields).data_type),
          )
        ) {
          // SQL Server cuts 2.7 to 2 and refuses the text '2.7'; the engine rounds both to 3.
          const from = type(body.this);
          const rule = from === "number" ? "SI_WHOLE" : from === "text" ? "SI_WHOLE_TEXT" : null;
          if (rule) body.this = call(rule, body.this);
          else if (from === "unknown")
            body.this = call(kind === "cast" ? "SI_WHOLE_ANY" : "SI_TRY_WHOLE_ANY", body.this);
        }
        return;
      }
      case "length": {
        const arg = type(body.this) === "text" ? body.this : once(cast(body.this, TEXT));
        become(v, once({ length: { ...body, this: call("RTRIM", arg) } }));
        return;
      }
      case "replace":
        replace(v, [body.this, body.old ?? body.from ?? body.search, body.new ?? body.to ?? body.replacement]);
        return;
      case "function":
        func(v, body, scope);
        return;
      default:
        if (isObject(body.over)) partition(body.over, scope);
    }
  };

  /** REPLACE follows the collation in SQL Server; the engine's does not, so a search text with letters is a regex. */
  const replace = (v: Fields, args: Json[]) => {
    const [search, by] = [literalOf(args[1]), literalOf(args[2])];
    if (!search || !by || !/string/.test(search.type) || !/\p{L}/u.test(search.value)) return;
    become(
      v,
      call(
        "SI_REPLACE",
        args[0],
        textLit(search.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
        textLit(by.value.replace(/\\/g, "\\\\")),
      ),
    );
  };

  /** PARTITION BY compares exactly in the engine, so text is lowered first. */
  const partition = (over: Fields, scope: Scope) => {
    if (Array.isArray(over.partition_by))
      over.partition_by = over.partition_by.map((p) => (typeOf(p, scope) === "text" ? call("LOWER", p) : p));
  };

  const func = (v: Fields, body: Fields, scope: Scope): void => {
    const name = String(body.name).toUpperCase();
    const args = (body.args as Json[]) ?? [];
    if (NOW.has(name)) {
      // UTC needs no time zone data either: the caller gives local time, and UTC is refused rather than guessed.
      if (name.includes("UTC"))
        throw new SqlError(`${name} is not supported. GETDATE() gives this device's local time.`);
      become(v, once(cast(textLit(context.now), custom("DATETIME2"))));
      return;
    }
    if (name === "CONVERT" || name === "TRY_CONVERT") return convert(v, name === "TRY_CONVERT", args, scope);
    if (name === "FORMAT") {
      const pattern = literalOf(args[1]);
      if (!pattern || !/string/.test(pattern.type))
        throw new SqlError("FORMAT needs its pattern written in quotes, such as FORMAT(d, 'yyyy-MM').");
      if (typeOf(args[0], scope) === "number")
        throw new SqlError("FORMAT works on dates only. For numbers, use CAST(x AS decimal(18, 2)) or ROUND.");
      become(v, call("SI_STRFTIME", timestamp(args[0]), textLit(formatPattern(pattern.value))));
      return;
    }
    if (name === "DATENAME" || name === "DATE_NAME") {
      const part = String(
        (kindOf(args[0])?.body.this as Json) ?? nameOf(kindOf(args[0])?.body.name) ?? "",
      ).toLowerCase();
      const format = /^(month|mm|m)$/.test(part) ? "%B" : /^(weekday|dw|dayofweek)$/.test(part) ? "%A" : null;
      if (format) become(v, call("SI_STRFTIME", timestamp(args[1]), textLit(format)));
      else become(v, cast(call("DATEPART", args[0], args[1]), TEXT));
      return;
    }
    if (name === "DATE_PART" || name === "DATEPART") {
      const part = String(kindOf(args[0])?.body.this ?? "").toUpperCase();
      if (/^(DAYOFWEEK|WEEKDAY|DW)$/.test(part)) {
        const inner = once({ function: { ...body } });
        // SQL Server counts Sunday as 1, the engine as 0.
        become(v, {
          paren: {
            this: once({
              add: { left: inner, right: numLit(1), left_comments: [], operator_comments: [], trailing_comments: [] },
            }),
            trailing_comments: [],
          },
        });
      }
      return;
    }
    if (name === "REPLACE" && args.length === 3) {
      replace(v, args);
      return;
    }
    if (name === "CHARINDEX" && args.length >= 2) {
      become(v, call("SI_CHARINDEX", ...args));
      return;
    }
    if (name === "DATEADD" && typeOf(args[2], scope) === "date") {
      const part = String(kindOf(args[0])?.body.this ?? "").toLowerCase();
      if (!/hour|minute|second|^(hh|mi|n|ss|s|ms)$/.test(part))
        become(v, cast(once({ function: { ...body } }), { data_type: "date" }));
      return;
    }
    if (name === "NEWID") become(v, call("SI_UUID"));
  };

  const timestamp = (x: Json) => once(cast(x, custom("DATETIME2")));

  /** R5. CONVERT(varchar(10), d, 120) writes a date as text; CONVERT(date, s, 101) reads one. */
  const convert = (v: Fields, tryIt: boolean, args: Json[], scope: Scope): void => {
    const target = kindOf(args[0])?.body;
    if (!target || args.length < 2) return;
    const to = dataType(target);
    const from = typeOf(args[1], scope);
    const style = literalOf(args[2])?.value;
    if (args[2] && style === undefined) throw new SqlError("CONVERT needs its style as a number, such as 120.");
    const castKind = tryIt ? "try_cast" : "cast";
    if (style !== undefined && to.type === "text" && from !== "text" && from !== "number") {
      const written = call(
        "SI_STRFTIME",
        timestamp(args[1]),
        textLit(convertStyle(style, from === "date" ? "date" : "timestamp")),
      );
      become(v, to.length === null ? written : call("LEFT", written, numLit(to.length)));
      return;
    }
    if (
      style !== undefined &&
      (to.type === "date" || to.type === "timestamp") &&
      from !== "date" &&
      from !== "timestamp"
    ) {
      const value = call(tryIt ? "SI_TRY_STRPTIME" : "SI_STRPTIME", args[1], ...parseStyles(style).map(textLit));
      become(v, cast(value, target));
      return;
    }
    become(v, cast(args[1], target, castKind));
    // What CAST does to this type applies to CONVERT as well.
    expression(v, castKind, kindOf(v)!.body, scope);
  };

  visit(ast, null);
  // Names that are ordinary in T-SQL but reserved by the engine (limit, offset, qualify) are quoted.
  walkUp(ast, (node) => {
    if (typeof node.name !== "string" || typeof node.quoted !== "boolean" || "args" in node) return;
    if (RESERVED.has(node.name.toLowerCase())) node.quoted = true;
  });
}

const emptySelect = (): Fields => ({
  expressions: [],
  from: null,
  joins: [],
  lateral_views: [],
  where_clause: null,
  group_by: null,
  having: null,
  qualify: null,
  order_by: null,
  distribute_by: null,
  cluster_by: null,
  sort_by: null,
  limit: null,
  offset: null,
  fetch: null,
  distinct: false,
  distinct_on: null,
  top: null,
  with: null,
  sample: null,
  windows: null,
  hint: null,
  connect: null,
  into: null,
  locks: [],
  leading_comments: [],
});
export { emptySelect };
