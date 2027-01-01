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
  // Text that is not a whole number is spoiled, so that casting it to int fails, as in SQL Server, instead of rounding.
  "CREATE OR REPLACE MACRO whole_text(x) AS CASE WHEN regexp_full_match(x, '\\s*[-+]?[0-9]*\\s*') THEN x ELSE x || ' (not a whole number)' END",
  // Only in the trial run that finds a division by 0 (checkDivisors): the engine itself gives NULL without a word.
  "CREATE OR REPLACE MACRO si_nonzero(x) AS CASE WHEN x = 0 THEN error('SI_DIVIDED_BY_ZERO') ELSE x END",
  "CREATE OR REPLACE MACRO quotename(x) AS '[' || replace(x, ']', ']]') || ']'",
];
