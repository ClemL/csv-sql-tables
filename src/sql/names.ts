// How a name is written in T-SQL.
export const KEYWORDS =
  "SELECT TOP DISTINCT FROM WHERE GROUP BY HAVING ORDER ASC DESC INTO AS ON AND OR NOT IN IS NULL LIKE BETWEEN EXISTS CASE WHEN THEN ELSE END INNER LEFT RIGHT FULL OUTER JOIN CROSS APPLY UNION ALL EXCEPT INTERSECT WITH OVER PARTITION OFFSET FETCH NEXT ROWS ONLY DROP TABLE IF GO DECLARE SET".split(
    " ",
  );

/** A name as it must be written: in brackets unless it is a plain word. */
export const written = (name: string): string =>
  /^#?[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !KEYWORDS.includes(name.toUpperCase())
    ? name
    : `[${name.replace(/]/g, "]]")}]`;
