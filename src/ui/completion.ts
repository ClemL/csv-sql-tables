// Completion for T-SQL over the loaded tables: tables after FROM and JOIN, columns after "alias.", and both with
// keywords elsewhere. Reads the statement's text, so it works while the query is still unfinished.
import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { TableInfo } from "../engine/QueryEngine.ts";
import { sameTable } from "../engine/QueryEngine.ts";
import { splitBatches } from "../sql/splitBatches.ts";

const KEYWORDS =
  "SELECT TOP DISTINCT FROM WHERE GROUP BY HAVING ORDER ASC DESC INTO AS ON AND OR NOT IN IS NULL LIKE BETWEEN EXISTS CASE WHEN THEN ELSE END INNER LEFT RIGHT FULL OUTER JOIN CROSS APPLY UNION ALL EXCEPT INTERSECT WITH OVER PARTITION OFFSET FETCH NEXT ROWS ONLY DROP TABLE IF GO".split(
    " ",
  );
const FUNCTIONS =
  "COUNT SUM AVG MIN MAX STRING_AGG ISNULL COALESCE NULLIF IIF CAST CONVERT TRY_CAST TRY_CONVERT LEN LEFT RIGHT SUBSTRING CHARINDEX REPLACE STUFF UPPER LOWER LTRIM RTRIM TRIM CONCAT CONCAT_WS FORMAT GETDATE DATEADD DATEDIFF DATEPART DATENAME EOMONTH YEAR MONTH DAY ROUND ABS CEILING FLOOR ROW_NUMBER RANK DENSE_RANK LAG LEAD STRING_SPLIT".split(
    " ",
  );

/** A name as it must be written: in brackets unless it is a plain word. */
export const written = (name: string): string =>
  /^#?[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !KEYWORDS.includes(name.toUpperCase())
    ? name
    : `[${name.replace(/]/g, "]]")}]`;

const NAME = String.raw`(?:\[(?:[^\]]|\]\])+\]|#*[A-Za-z_][\w]*)`;
const unbracket = (n: string) => (n.startsWith("[") ? n.slice(1, -1).replace(/]]/g, "]") : n);

/** The tables a statement names after FROM, JOIN, APPLY or a comma, each with its alias. */
export function namedTables(sql: string, tables: readonly TableInfo[]): { alias: string; table: TableInfo }[] {
  const out: { alias: string; table: TableInfo }[] = [];
  const re = new RegExp(
    String.raw`(?:\b(?:FROM|JOIN)\s+|,\s*)(?:(?:\[dbo\]|dbo)\.)?(${NAME})(?:\s+(?:AS\s+)?(${NAME}))?`,
    "gi",
  );
  for (const m of sql.matchAll(re)) {
    const table = tables.find((t) => sameTable(t.name, unbracket(m[1]!)));
    if (!table) continue;
    const alias = m[2] && !KEYWORDS.includes(m[2].toUpperCase()) ? unbracket(m[2]) : table.name;
    out.push({ alias, table });
  }
  return out;
}

const columnsOf = (t: TableInfo, boost = 0): Completion[] =>
  t.columns.map((c) => ({
    label: c.name,
    apply: written(c.name),
    type: "property",
    detail: `${c.type} · ${t.name}`,
    boost,
  }));

export function sqlCompletion(tables: () => readonly TableInfo[]) {
  return (context: CompletionContext): CompletionResult | null => {
    const word = context.matchBefore(/[#\w]*/);
    if (!word) return null;
    const doc = context.state.doc.toString();
    const all = tables();
    const statement =
      splitBatches(doc).find((s) => s.start <= context.pos && context.pos <= s.start + s.sql.length + 1)?.sql ?? doc;
    const named = namedTables(statement, all);
    const before = doc.slice(Math.max(0, word.from - 200), word.from);

    const dot = new RegExp(`(${NAME})\\.$`).exec(before);
    if (dot) {
      const prefix = unbracket(dot[1]!);
      if (prefix.toLowerCase() === "dbo")
        return { from: word.from, options: all.map(tableOption), validFor: /^[#\w]*$/ };
      const hit = named.find((n) => n.alias.toLowerCase() === prefix.toLowerCase() || sameTable(n.table.name, prefix));
      return hit ? { from: word.from, options: columnsOf(hit.table), validFor: /^\w*$/ } : null;
    }
    if (word.from === word.to && !context.explicit) return null;
    if (/\b(?:FROM|JOIN|TABLE|EXISTS)\s+$/i.test(before))
      return { from: word.from, options: all.map(tableOption), validFor: /^[#\w]*$/ };
    const aliases = named.filter((n) => n.alias !== n.table.name);
    return {
      from: word.from,
      options: [
        ...named.flatMap((n) => columnsOf(n.table, 2)),
        ...aliases.map((n): Completion => ({ label: n.alias, type: "variable", detail: n.table.name, boost: 1 })),
        ...all.map(tableOption),
        ...KEYWORDS.map((k): Completion => ({ label: k, type: "keyword" })),
        ...FUNCTIONS.map((f): Completion => ({ label: f, apply: `${f}(`, type: "function", boost: -1 })),
      ],
      validFor: /^[#\w]*$/,
    };
  };
}
const tableOption = (t: TableInfo): Completion => ({
  label: t.name,
  apply: written(t.name),
  type: "class",
  detail: `${t.rowCount.toLocaleString("en-US")} rows`,
});
