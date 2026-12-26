// Errors in the user's terms. The engine sees translated SQL, so its messages, positions and hints refer to text the
// user never wrote; explain() restates the common ones and drops the rest of the engine's detail.

export class SqlError extends Error {
  /** Character range in the statement the user wrote, when known. */
  readonly start: number | undefined;
  readonly end: number | undefined;
  constructor(message: string, at?: { start: number; end: number }) {
    super(message);
    this.name = "SqlError";
    this.start = at?.start;
    this.end = at?.end;
  }
}

/** Where a name first appears in the statement, outside a longer word. */
export function locate(sql: string, name: string): { start: number; end: number } | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const hit = new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, "i").exec(sql);
  return hit ? { start: hit.index, end: hit.index + name.length } : undefined;
}

/** Restates an engine error for the statement that caused it. `plusHint`: a + was left alone for want of a type. */
export function explain(raw: string, sql: string, plusHint = false): SqlError {
  const text = raw.replace(/^Error:\s*/, "");
  const first = (text.split("\n")[0] ?? text).trim();
  const at = (name: string) => locate(sql, name);
  let m: RegExpExecArray | null;

  if ((m = /Referenced column "([^"]+)" (?:was )?not found/i.exec(text))) {
    const name = m[1]!;
    const near = [...(/Candidate bindings: (.*)/.exec(text)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((c) => c[1]!);
    return new SqlError(
      `No table in this query has a column named ${name}.${near.length ? ` Closest: ${near.slice(0, 3).join(", ")}.` : ""}`,
      at(name),
    );
  }
  if ((m = /Table "([^"]+)" does not have a column named "([^"]+)"/i.exec(text)))
    return new SqlError(`${m[1]} has no column named ${m[2]}.`, at(m[2]!));
  if ((m = /Referenced table "([^"]+)" not found/i.exec(text)))
    return new SqlError(`${m[1]} is not a table or alias in this query's FROM clause.`, at(m[1]!));
  if ((m = /column "?([^"]+?)"? must appear in the GROUP BY clause/i.exec(text)))
    return new SqlError(
      `${m[1]} is in the SELECT list or HAVING but not in GROUP BY. Add it to GROUP BY, or put it in an aggregate such as MAX().`,
      at(m[1]!),
    );
  if ((m = /Ambiguous reference to column name "([^"]+)"/i.exec(text)))
    return new SqlError(`${m[1]} exists in more than one table. Put the table's alias in front of it.`, at(m[1]!));
  if ((m = /Function with name "?([^" ]+)"? (?:does not exist|is not in the catalog)/i.exec(text)))
    return new SqlError(`The function ${m[1]!.toUpperCase()} is not available here.`, at(m[1]!));
  if (/No function matches the given name and argument types '\+\(/i.test(text))
    return new SqlError(
      "The + could not add these types. To join text, make sure one side is text: CAST(x AS varchar(50)) + y, or use CONCAT(x, y).",
    );
  if ((m = /No function matches the given name and argument types '([^(']+)\(([^)]*)\)'/i.exec(text)))
    return new SqlError(
      `${m[1]!.toUpperCase()} does not accept these types: ${m[2]!.toLowerCase()}. Convert the value with CAST first.`,
      at(m[1]!),
    );
  if ((m = /Could not convert string '([\s\S]*?)' to (\w+)/i.exec(text)))
    return new SqlError(
      `The value '${m[1]}' could not be converted to ${m[2]!.toLowerCase().replace(/^int\d+$/, "a whole number")}. TRY_CAST returns NULL instead of failing.` +
        (plusHint ? " If a + was meant to join text, CAST the other side to varchar." : ""),
    );
  if ((m = /Cannot compare values of type (\S+) and type (\S+)/i.exec(text)))
    return new SqlError(
      `This compares ${m[1]!.toLowerCase()} with ${m[2]!.toLowerCase()}. Convert one side with CAST or TRY_CAST.`,
    );
  if (/Out of Memory|could not allocate|memory access out of bounds/i.test(text))
    return new SqlError(
      "The browser ran out of memory for this query. Select fewer columns or rows, drop tables you no longer need, or load smaller files.",
    );
  if (
    /GROUP BY clause cannot contain aggregates|aggregate.*(WHERE|GROUP BY)|WHERE clause cannot contain aggregates/i.test(
      text,
    )
  )
    return new SqlError(
      "COUNT, SUM and other aggregates cannot be in WHERE or GROUP BY. Use HAVING to filter on them.",
    );
  if (/each (UNION|EXCEPT|INTERSECT) query|Set operations can only apply/i.test(text))
    return new SqlError("Both sides of UNION, EXCEPT or INTERSECT need the same number of columns.");
  if (/more than one row returned by a subquery/i.test(text))
    return new SqlError("A subquery used as a single value returned more than one row. Add TOP 1 or an aggregate.");

  const plain = first.replace(/^(\w+ ){0,2}Error:\s*/i, "");
  return new SqlError(plusHint ? `${plain} If a + was meant to join text, CAST one side to varchar.` : plain);
}
