// What a statement does here that SQL Server would do differently without either of them failing. Read from the T-SQL
// tree before any rewriting. Only what really applies to the statement is reported: a note on every query is never read.
import { isObject, kindOf, literalOf, nameOf, type Fields, type Json } from "../ast.ts";
import { baseColumn, isWhole, outputOf, scopeOf, typeOf, withScope, type Scope, type TableLookup } from "../types.ts";

export interface Compared {
  readonly table: string;
  readonly column: string;
}
export interface Differences {
  readonly warnings: readonly string[];
  /** Text columns of loaded tables that are compared. They differ only if values end in spaces, which the data decides. */
  readonly compared: readonly Compared[];
}

export const DIVIDED_BY_ZERO =
  "Something was divided by 0. Here that gives NULL; SQL Server stops with an error. To get NULL in both, divide by NULLIF(x, 0).";
export const trailingSpaces = (columns: readonly string[]): string =>
  `${columns.join(", ")} ${columns.length === 1 ? "has" : "have"} values that end in spaces. Here 'BOB' and 'BOB ' are different; SQL Server treats them as equal. Turn on Trim text in the file's import options, or compare RTRIM(column).`;

const AVERAGE =
  "AVG of whole numbers keeps its decimals here. SQL Server cuts them off, so 2.7 is 2. For SQL Server's result, use CAST(AVG(x) AS int).";
const EXACT = (what: string) =>
  `${what} compares text exactly here, including case. SQL Server usually ignores case. For its result, use UPPER(column) on both sides.`;
const JOINED =
  "Text + number joined them as text here. SQL Server turns the text into a number and adds, or fails. Use CAST on one side to say which you mean.";
const EMPTY =
  "Empty cells in a file are NULL here, so = '' does not find them. Use column IS NULL, or ISNULL(column, '') = ''.";
const WEEK =
  "Weeks start on Monday here. SQL Server starts them on Sunday by default, so week numbers and counts can differ.";

export function findDifferences(ast: Json, lookup: TableLookup): Differences {
  const warnings = new Set<string>();
  const compared = new Map<string, Compared>();
  const compare = (v: Json, scope: Scope) => {
    const n = kindOf(v);
    if (n?.kind === "paren" || n?.kind === "alias") return compare(n.body.this, scope);
    if (n?.kind !== "column" || typeOf(v, scope) !== "text") return;
    const hit = baseColumn(v, scope);
    if (hit) compared.set(`${hit.table}.${hit.column}`.toLowerCase(), hit);
  };
  const visit = (v: Json, scope: Scope | null): void => {
    if (Array.isArray(v)) return v.forEach((x) => visit(x, scope));
    if (!isObject(v)) return;
    const node = kindOf(v);
    // WHERE and HAVING wrap their condition as { this: … }, which only looks like a node.
    const n = node?.kind === "this" ? null : node;
    let inner = scope;
    if (n?.kind === "select") {
      inner = scopeOf(n.body, scope, lookup);
      const groups = isObject(n.body.group_by) ? ((n.body.group_by.expressions as Json[]) ?? []) : [];
      for (const g of [...groups, ...(n.body.distinct ? ((n.body.expressions as Json[]) ?? []) : [])])
        compare(g, inner);
    } else if (n?.kind === "union" || n?.kind === "except" || n?.kind === "intersect") {
      inner = withScope(n.body, scope, lookup);
      if (n.kind !== "union") {
        const out = outputOf(n.body.left, inner, lookup);
        if (!out || out.some((c) => c.type === "text" || c.type === "unknown"))
          warnings.add(EXACT(n.kind.toUpperCase()));
      }
    } else if (n && scope) expression(n.kind, n.body, scope);
    for (const child of Object.values(n?.body ?? v)) if (typeof child === "object") visit(child, inner);
  };
  const expression = (kind: string, body: Fields, scope: Scope) => {
    switch (kind) {
      case "avg":
        if (isWhole(body.this, scope)) warnings.add(AVERAGE);
        return;
      case "add": {
        const types = [typeOf(body.left, scope), typeOf(body.right, scope)];
        if (types.includes("text") && types.includes("number")) warnings.add(JOINED);
        return;
      }
      case "eq":
      case "neq": {
        const sides = [body.left, body.right];
        sides.forEach((s) => compare(s, scope));
        const blank = sides.some((s) => literalOf(s)?.value === "" && /string/.test(literalOf(s)!.type));
        if (kind === "eq" && blank && sides.some((s) => kindOf(s)?.kind === "column")) warnings.add(EMPTY);
        return;
      }
      case "in":
        compare(body.this, scope);
        return;
      default: {
        const name = kind === "function" ? String(body.name).toUpperCase() : kind.toUpperCase();
        if (!/^DATE_?(PART|DIFF|DIFF_BIG|NAME)$/.test(name)) return;
        const part = kindOf((body.args as Json[] | undefined)?.[0])?.body;
        if (/^(week|wk|ww)$/i.test(String(part?.this ?? nameOf(part?.name) ?? body.unit ?? ""))) warnings.add(WEEK);
      }
    }
  };
  visit(ast, null);
  return { warnings: [...warnings], compared: [...compared.values()] };
}
