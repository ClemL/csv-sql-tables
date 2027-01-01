// Rewrites on the DuckDB tree, after translation: the SI_ calls left by rules/tsql.ts, APPLY's missing condition (R4),
// and the comparisons NOCASE does not reach (R7): LIKE becomes ILIKE, and UNION's duplicate removal becomes
// SELECT DISTINCT, which does follow the collation.
import {
  become,
  call,
  cast,
  ident,
  isObject,
  kindOf,
  literalOf,
  textLit,
  walkUp,
  type Fields,
  type Json,
} from "../ast.ts";
import { likeRegex } from "./patterns.ts";
import { emptySelect } from "./tsql.ts";

const paren = (v: Json): Json => {
  const kind = kindOf(v)?.kind;
  const simple =
    !kind ||
    /^(literal|column|function|cast|try_cast|concat|paren|coalesce|upper|lower|trim|substring|case|subquery)$/.test(
      kind,
    );
  return simple ? v : { paren: { this: v, trailing_comments: [] } };
};
const TRUE: Json = { boolean: { value: true } };
const TEXT: Fields = { data_type: "text" };

export function rewriteDuckdb(ast: Json): void {
  walkUp(ast, (node) => {
    if (Array.isArray(node.joins))
      for (const j of node.joins as Fields[]) {
        const source = kindOf(j.this);
        const lateral = source?.kind === "lateral" || source?.body.lateral === true;
        if (lateral && !j.on && !(j.using as Json[] | undefined)?.length) j.on = structuredClone(TRUE);
      }
    const n = kindOf(node);
    if (!n) return;
    const { kind, body } = n;
    if (kind === "function") {
      const args = body.args as Json[];
      switch (String(body.name).toUpperCase()) {
        case "SI_CONCAT":
          become(node, {
            concat: {
              left: paren(args[0]),
              right: paren(args[1]),
              left_comments: [],
              operator_comments: [],
              trailing_comments: [],
            },
          });
          return;
        case "SI_STRFTIME":
          become(node, call("strftime", ...args));
          return;
        case "SI_STRPTIME":
        case "SI_TRY_STRPTIME": {
          const name = String(body.name).toUpperCase() === "SI_STRPTIME" ? "strptime" : "try_strptime";
          const formats = args.slice(1);
          const list = formats.length > 1 ? { array: { expressions: formats } } : formats[0];
          become(node, call(name, cast(args[0], TEXT), list));
          return;
        }
        case "SI_SPLIT":
          become(node, call("unnest", call("str_split", cast(args[0], TEXT), args[1])));
          return;
        case "SI_BIT":
        case "SI_TRY_BIT": {
          const how = String(body.name).toUpperCase() === "SI_BIT" ? "cast" : "try_cast";
          become(node, cast(cast(args[0], { data_type: "boolean" }, how), { data_type: "custom", name: "TINYINT" }));
          return;
        }
        case "SI_WHOLE":
          become(node, call("trunc", args[0]));
          return;
        case "SI_WHOLE_TEXT":
          become(node, call("whole_text", args[0]));
          return;
        case "SI_WHOLE_ANY":
        case "SI_TRY_WHOLE_ANY": {
          const how = String(body.name).toUpperCase() === "SI_WHOLE_ANY" ? "cast" : "try_cast";
          become(node, call("trunc", cast(args[0], { data_type: "custom", name: "DECIMAL(38, 6)" }, how)));
          return;
        }
        case "SI_REPLACE":
          become(node, call("regexp_replace", cast(args[0], TEXT), args[1], args[2], textLit("gi")));
          return;
        case "SI_UUID":
          become(node, cast(call("uuid"), TEXT));
          return;
        case "SI_CHARINDEX":
          become(node, call("charindex", ...args.map((a, i) => (i < 2 ? cast(a, TEXT) : a))));
          return;
      }
      return;
    }
    if (kind === "like") {
      const pattern = literalOf(body.right);
      const regex = pattern && likeRegex(pattern.value, literalOf(body.escape)?.value ?? null);
      if (regex) become(node, call("regexp_full_match", cast(body.left, TEXT), textLit(regex), textLit("is")));
      else become(node, { i_like: body });
      return;
    }
    if (kind === "union" && !body.all) distinctUnion(node, body);
  });
}

/** Makes every division fail on 0, except by a constant or NULLIF(x, 0). Whether there was one to change. */
export function checkDivisors(ast: Json): boolean {
  let found = false;
  walkUp(ast, (node) => {
    const n = kindOf(node);
    if (!n || !/^(div|int_div|mod)$/.test(n.kind)) return;
    let by = kindOf(n.body.right);
    while (by?.kind === "paren") by = kindOf(by.body.this);
    if (by?.kind === "literal" && Number(by.body.value) !== 0) return;
    if (by?.kind === "null_if" || (by?.kind === "function" && /^nullif$/i.test(String(by.body.name)))) return;
    n.body.right = call("si_nonzero", n.body.right);
    found = true;
  });
  return found;
}

function distinctUnion(node: Fields, body: Fields): void {
  const { with: ctes, order_by, limit, offset, ...rest } = body;
  const inner = {
    union: { ...rest, all: true, distinct: false, with: null, order_by: null, limit: null, offset: null },
  };
  become(node, {
    select: {
      ...emptySelect(),
      with: ctes ?? null,
      distinct: true,
      expressions: [{ star: { table: null, except: null, replace: null, rename: null } }],
      from: {
        expressions: [
          {
            subquery: {
              this: inner,
              alias: ident("combined"),
              column_aliases: [],
              alias_explicit_as: true,
              order_by: null,
              limit: null,
              offset: null,
              lateral: false,
              modifiers_inside: false,
              trailing_comments: [],
            },
          },
        ],
      },
      order_by: order_by ?? null,
      limit: isObject(limit) && !("this" in limit) ? { this: limit } : (limit ?? null),
      offset: isObject(offset) && !("this" in offset) ? { this: offset } : (offset ?? null),
    },
  });
}
