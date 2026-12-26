// Run once when an engine starts (SPEC.md section 5.1), by the app and by the tests alike.
export const STARTUP_SQL: readonly string[] = [
  // Without these two, a missing extension means a download attempt, which hangs where the network is restricted.
  "SET autoinstall_known_extensions = false",
  "SET autoload_known_extensions = false",
  // Case-insensitive comparison, like a default SQL Server install.
  "SET default_collation = 'NOCASE'",
  // 5/2 = 2, as in SQL Server.
  "SET integer_division = true",
  "CREATE OR REPLACE MACRO iif(c, a, b) AS CASE WHEN c THEN a ELSE b END",
  `CREATE OR REPLACE MACRO charindex(needle, hay) AS strpos(lower(hay), lower(needle)),
    (needle, hay, start) AS CASE WHEN strpos(lower(substr(hay, start)), lower(needle)) = 0 THEN 0
      ELSE strpos(lower(substr(hay, start)), lower(needle)) + start - 1 END`,
  "CREATE OR REPLACE MACRO stuff(s, start, len, ins) AS substr(s, 1, start - 1) || coalesce(ins, '') || substr(s, start + len)",
  "CREATE OR REPLACE MACRO isnumeric(x) AS CASE WHEN try_cast(x AS DOUBLE) IS NOT NULL THEN 1 ELSE 0 END",
  "CREATE OR REPLACE MACRO quotename(x) AS '[' || replace(x, ']', ']]') || ']'",
];
