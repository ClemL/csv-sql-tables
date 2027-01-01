// "Profile columns": one T-SQL query with a row for each column of a table. It is an ordinary query, so the result can
// be sorted, copied and saved like any other, and the same text runs on SQL Server.
import { quoteText, type TableInfo } from "../engine/QueryEngine.ts";

export function profileSql(table: TableInfo, written: (name: string) => string): string {
  const from = written(table.name);
  const rows = table.columns.map((c, i) => {
    const x = written(c.name);
    const name = (alias: string) => (i === 0 ? ` AS ${alias}` : "");
    const text = (value: string) => `CAST(${value} AS varchar(100))`;
    return (
      `SELECT ${i + 1}${name("No")}, ${quoteText(c.name)}${name("ColumnName")}, '${c.type}'${name("DataType")},\n` +
      `  COUNT(${x})${name("Filled")}, COUNT(*) - COUNT(${x})${name("Blank")}, COUNT(DISTINCT ${x})${name("DistinctValues")},\n` +
      `  ${text(`MIN(${x})`)}${name("Lowest")}, ${text(`MAX(${x})`)}${name("Highest")},\n` +
      `  (SELECT STRING_AGG(v + ' (' + CAST(n AS varchar(20)) + ')', ', ') WITHIN GROUP (ORDER BY n DESC, v)\n` +
      `   FROM (SELECT TOP 3 ${text(x)} AS v, COUNT(*) AS n FROM ${from}\n` +
      `         WHERE ${x} IS NOT NULL GROUP BY ${x} ORDER BY COUNT(*) DESC, ${x}) AS t)${name("MostCommon")}\n` +
      `FROM ${from}`
    );
  });
  return `-- Each column of ${table.name}: filled and blank rows, distinct values, range and the three most common values.\n${rows.join("\nUNION ALL\n")}\nORDER BY No;\n`;
}
