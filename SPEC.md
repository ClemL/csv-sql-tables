# SelectInto: product and build spec

Working name: **SelectInto**. Single-user web app that loads CSV files as tables and queries them with T-SQL-style syntax. `SELECT ... INTO #x` creates another table that can be saved as a CSV.

Compatibility results marked **Tested** were run on 2026-12-26 with `@duckdb/duckdb-wasm` 1.33.1-dev57.0 (engine v1.5.4), `@duckdb/node-api` 2.0.1-r.2 and `@polyglot-sql/sdk` 0.14.12 under Node on Linux, not in a browser.

## 1. Goals and non-goals

**Goals**

1. Load 1 to 20 CSVs by drag-and-drop or file picker. Each becomes a table.
2. Run T-SQL-style queries: joins, filters, sorting, `GROUP BY`, `HAVING`, counts, sums.
3. Turn any result into a new table, and save any table or result as a CSV.
4. Never send file contents off the device.

**Non-goals for v1:** CTEs, stored procedures, variables, `UPDATE`/`DELETE`/`INSERT`/`MERGE`, schemas, permissions, indexes, execution plans, user accounts, cloud storage, editing cells, charts, XLSX.

CTEs and window functions are not blocked. If the engine accepts them, they run; they are simply not a tested commitment.

## 2. Decisions

| Decision | Choice | Reason |
|---|---|---|
| Platform | Static web app on Vercel, installable as a PWA | No installer, signing or update channel. The browser can open and save local files in Edge and Chrome. |
| Engine | DuckDB-Wasm in a Web Worker | Built for joins and aggregation; reads CSV natively. |
| T-SQL support | `@polyglot-sql/sdk` translates T-SQL to DuckDB SQL, plus the rules in section 5 | Avoids writing a parser. |
| UI | Vite, React, TypeScript (strict) | No server rendering needed, so Next.js adds nothing. |
| Editor | CodeMirror 6 with the MSSQL dialect | Smaller than Monaco and usable on Android. |
| Grid | TanStack Table with TanStack Virtual | Virtualized rows; no license cost. |
| Tests | Vitest for translation and import, Playwright for end-to-end | |

**When to switch to Tauri:** if real files exhaust browser memory. WebAssembly is capped at 4 GB and browsers may allow less ([DuckDB docs](https://duckdb.org/docs/preview/clients/wasm/troubleshoot)). Keep all engine access behind the `QueryEngine` interface in section 8 so native DuckDB can replace the Wasm build. Electron offers no advantage here.

## 3. Screen layout

```
+------------------+---------------------------------------------+
| TABLES      [+]  | Query 1 | Query 2 | +                       |
|                  |                                             |
| claims    12,410 | SELECT c.NDC, COUNT(*) AS n, SUM(c.Qty) q   |
|   MRN      text  | INTO #totals                                |
|   NDC      text  | FROM claims c                               |
|   Qty      int   | JOIN drugs d ON d.NDC = c.NDC               |
| drugs      3,022 | GROUP BY c.NDC                              |
|                  +---------------------------------------------+
| #totals * 1,877  | Results | Messages      [Copy] [Save CSV]   |
|   [Save CSV]     | NDC          | n   | q                      |
|                  | 00002323230  | 41  | 1230                   |
+------------------+---------------------------------------------+
| 1,877 rows | 38 ms                                             |
+----------------------------------------------------------------+
```

- `*` marks a table not yet saved to disk.
- Below 700 px wide, the table list becomes a drawer and the grid sits under the editor.

## 4. Functional requirements

### 4.1 Import

1. Accept multiple files by drop or picker. Detect delimiter (comma, tab, pipe, semicolon), quoting and header row.
2. Table name = file name without extension, with characters outside `[A-Za-z0-9_]` replaced by `_`. Prefix `_` if it starts with a digit. On collision, append `_2`, `_3`.
3. Blank headers become `column_1`, `column_2`. Duplicate headers get a numeric suffix.
4. **Identifiers must survive.** Import every column as text, then promote a column only when *every* non-empty value qualifies:

   | Type | Promote when every non-empty value |
   |---|---|
   | `BIGINT` | is an integer, has no leading zero (except `0`), and has 15 digits or fewer |
   | `DECIMAL(18,4)` | is a plain decimal with 4 or fewer decimal places and fits |
   | `DATE` / `TIMESTAMP` | parses under one consistent format |
   | text | otherwise |

   This keeps MRNs, NDCs, NPIs with padding and ZIP codes intact. Do not rely on sampled type detection.
5. If a slash-date column is ambiguous (every value fits both `M/d/yyyy` and `d/M/yyyy`), use `M/d/yyyy` and show a note on the column.
6. The user can override a column type. Show how many values fail to convert before applying; failures become `NULL`.
7. Empty cells become `NULL`. Quoted empty strings may also become `NULL`; state this in the help panel.
8. Rows with the wrong column count are never dropped silently. Show the count and first 20 line numbers, then offer **Cancel** or **Load without these rows**.
9. Decode as UTF-8, with a Windows-1252 option when decoding fails.

### 4.2 Query

1. Multiple query tabs. Run with `F5` or `Ctrl+Enter`. If text is selected, run only the selection.
2. Support multiple statements separated by `;` or by `GO` on its own line. Run in order and stop at the first error.
3. Each `SELECT` produces its own result grid.
4. Display at most 10,000 rows, streamed, and show "10,000+ rows" when truncated. Exports always contain the complete result.
5. A running query can be cancelled. If cancellation fails within 3 seconds, offer to restart the engine and reload the files.
6. Autocomplete table names, column names and aliases.
7. Clicking a grid header sorts the *full* result by re-querying, not just the visible rows.
8. **Show translated SQL** toggle, so that an odd result can be diagnosed.
9. Keep the last 200 executed queries.

### 4.3 Derived tables

1. `SELECT ... INTO #name` and `SELECT ... INTO name` both create a table in the sidebar.
2. Any result grid also has **Save as table**.
3. `#name` and `name` share one namespace, because translation removes the `#` (Tested). Reject a new table whose name matches an existing one with a different prefix.
4. Re-running `INTO #name` replaces the table by default, unlike SQL Server, because re-running is the normal workflow. `INTO name` over an existing table is an error. Never replace an imported CSV this way.
5. `DROP TABLE [IF EXISTS]` works on derived tables. Dropping an imported table removes it from the app, never from disk.
6. Warn before closing the page if any derived table is unsaved.

### 4.4 Export

1. Save any table or result as CSV: UTF-8, header row, standard quoting. Option to add a BOM for Excel.
2. Use the save dialog where supported and a normal download elsewhere.
3. Never overwrite a source CSV without a confirmation that names the file.
4. Copy a selection as tab-separated text or Markdown.

### 4.5 Workspace

1. Store in IndexedDB: file handles, type overrides, query tabs, history and settings. Do not store CSV contents.
2. On return, offer **Reopen last files**. The browser may ask for permission again; an installed PWA keeps it ([Chrome docs](https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api)).
3. Where file handles are unavailable, list the previous file names and ask the user to pick them again.
4. **Clear everything** removes all stored data.

## 5. T-SQL compatibility

### 5.1 Engine settings at startup

```sql
SET autoinstall_known_extensions = false;
SET autoload_known_extensions = false;
SET default_collation = 'NOCASE';   -- case-insensitive comparison, like a default SQL Server install
SET integer_division = true;        -- 5/2 = 2, as in SQL Server
CREATE OR REPLACE MACRO iif(c, a, b) AS CASE WHEN c THEN a ELSE b END;
```

The first two lines matter. In testing, `localtimestamp` needed DuckDB's `icu` extension. With autoload on, the query hung in a network-restricted environment; with it off, it failed immediately with a clear message.

### 5.2 Test results

| T-SQL | Result | Action |
|---|---|---|
| `TOP n`, `OFFSET ... FETCH` | Works | None |
| Joins, `GROUP BY`, `HAVING`, `COUNT`, `SUM` | Works | None |
| `SELECT INTO #t`, `FROM #t`, `DROP TABLE IF EXISTS #t` | Works | Create a normal table so that it can be exported |
| `ISNULL`, `LEN`, `DATEADD`, `TRY_CAST`, `TRY_CONVERT`, `STRING_AGG`, `CHARINDEX` translation | Works | None |
| `WITH (NOLOCK)` | Removed in translation | None |
| `= 'ASPIRIN'`, `LIKE 'ASP%'`, `GROUP BY` ignoring case | Works with `NOCASE` | Setting above |
| `NULL` sort order | Works; `NULLS FIRST` is added | None |
| `5/2` | Returned 2.5; returns 2 with the setting | Setting above |
| `IIF` | Failed; works with the macro | Macro above |
| `a + '-' + b` on text | **Fails** | Rule R1 |
| `[dbo].[claims]` | **Fails** | Rule R2 |
| `GETDATE()` with `DATEDIFF` | Works in native DuckDB; the browser build may need `icu` | Rule R3 |
| `CROSS APPLY` | **Fails** on missing `ON true`; works when added | Rule R4 |
| `CONVERT(varchar(10), d, 120)` | **Fails** | Rule R5 |
| `FORMAT(d, 'yyyy-MM')` | **Fails** | Rule R6 |
| `TOP 50 PERCENT` | **Fails** | Clear "not supported" message |
| `UPDATE a SET ... FROM ... JOIN` | **Fails** | Out of scope; clear message |
| `'BOB' = 'BOB  '` (trailing spaces) | Differs: SQL Server matches, this does not | Offer **Trim text** at import; document |

### 5.3 Rewrite rules

Apply rules to the parsed syntax tree, not with regular expressions, so that text inside string literals is never changed.

- **R1.** Change `+` to `||` when either side is a string literal, a cast to a character type, a known text function, or a text column. Resolve column types from the loaded tables. If a type cannot be determined, leave `+` unchanged and add a hint to any resulting error.
- **R2.** Remove a `dbo` qualifier. Reject any other schema or database name.
- **R3.** Replace `GETDATE()` and `SYSDATETIME()` with a local timestamp literal fixed at the start of the run.
- **R4.** `CROSS APPLY` becomes `INNER JOIN LATERAL ... ON true`; `OUTER APPLY` becomes `LEFT JOIN LATERAL ... ON true`.
- **R5.** For `CONVERT` from a date to text, support styles 23, 101, 112, 120 and 121 with `strftime`. Reject others by number.
- **R6.** Map common `FORMAT` date patterns (`yyyy`, `MM`, `dd`, `HH`, `mm`, `ss`) to `strftime`. Reject numeric formats.

Errors must show the original T-SQL and a plain explanation. Never show only the translated SQL.

### 5.4 Numeric display

`SUM` over `BIGINT` returns a 128-bit value that the JavaScript client serialized as a string in testing. Convert it for display without losing precision, and right-align it as a number. Do not pass large integers through a JavaScript `number`.

## 6. Privacy and security

Files may contain patient data, so treat "nothing leaves the device" as a testable requirement.

1. No backend, no analytics, no error reporting service, no CDN. Serve both Wasm files from the app's own origin.
2. Send this header from `vercel.json`:

   ```
   Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
   ```

3. Reject SQL that reads outside loaded tables: `read_csv`, `COPY`, `ATTACH`, `INSTALL`, `LOAD`, `PRAGMA`, `SET`. The app may use these internally.
4. Query text can itself contain identifiers. History stays local and has an off switch.

Company policy still governs whether patient data may be opened in a self-built tool on a given device. This design does not settle that question.

## 7. Performance targets

Measure on the Surface Laptop Studio. These are targets, not measurements.

| Scenario | Target |
|---|---|
| 20 files, 200 MB total, import | under 30 s, UI stays responsive |
| Two-table join with `GROUP BY` on 1,000,000 rows | under 2 s |
| Repeat visit until ready to type | under 2 s |

Reference point: in the test container, a 1,000,000-row, 15.6 MB CSV loaded in 246 ms and a join with aggregation took 104 ms. Real files with more columns and full-column type checks will be slower.

First load is about 14 MB compressed (engine 8.1 MB, translator 6.2 MB). Cache both with a service worker so that later visits work offline.

## 8. Architecture

```
React UI --> QueryService --> translate.ts (polyglot + R1..R6)
                 |
                 +--> QueryEngine interface --> DuckDbWasmEngine (Web Worker)
                 |
                 +--> WorkspaceStore (IndexedDB)
```

```ts
export type ColumnType = "text" | "bigint" | "decimal" | "date" | "timestamp";

export interface ColumnInfo { name: string; type: ColumnType; note?: string }

export interface TableInfo {
  name: string;               // "claims" or "#totals"
  origin: "file" | "derived";
  rowCount: number;
  columns: ColumnInfo[];
  saved: boolean;
}

export interface ImportOptions {
  tableName: string;          // "claims"
  delimiter?: "," | "\t" | "|" | ";";      // omitted = detect
  hasHeader?: boolean;                      // omitted = detect
  encoding?: "utf-8" | "windows-1252";      // default "utf-8"
  trimText?: boolean;                       // default false
  typeOverrides?: Record<string, ColumnType>; // { NDC: "text" }
}

export interface QueryEngine {
  importCsv(file: File, options: ImportOptions): Promise<TableInfo>;
  run(duckSql: string, maxRows: number, signal: AbortSignal): Promise<ResultSet>;
  exportCsv(duckSql: string, options: { bom: boolean }): Promise<Blob>;
  listTables(): Promise<TableInfo[]>;
  dropTable(name: string): Promise<void>;
}

export interface ResultSet {
  columns: ColumnInfo[];
  rows: unknown[][];
  truncated: boolean;
  elapsedMs: number;
}
```

```
src/
  engine/    QueryEngine.ts, DuckDbWasmEngine.ts, inferTypes.ts
  sql/       translate.ts, rules/, splitBatches.ts, guard.ts, errors.ts
  workspace/ store.ts, fileAccess.ts
  ui/        TableList, Editor, ResultGrid, ImportDialog
tests/
  sql/       compatibility.test.ts   (every row in section 5.2)
  fixtures/  leading-zeros.csv, ragged.csv, dup-headers.csv, cp1252.csv
  e2e/
```

Pin exact dependency versions. The npm default for `@duckdb/duckdb-wasm` resolved to a `-dev` build on the test date.

## 9. Milestones

Build in this order. Do not start a milestone until the previous one passes.

1. **Translator.** `translate.ts`, R1 to R6, and a test for every row in section 5.2, run against DuckDB. No UI. This is the only uncertain part.
2. **Engine in a browser.** Worker, import, type rules, bad-row handling. Confirm that no query triggers an extension download.
3. **Core UI.** Table list, one editor, results grid, run and cancel.
4. **Derived tables and export.** `INTO`, save as table, save as CSV, unsaved warning.
5. **Workspace and PWA.** Tabs, history, reopen files, offline cache, security header, narrow layout.

## 10. Acceptance tests

1. Load 20 CSVs in one drop; all appear with correct row counts.
2. NDC `00002323230` is unchanged after import, `SELECT INTO`, export and re-import.
3. A text column that looks numeric for 50,000 rows and then contains `00123` stays text.
4. A file with 3 malformed rows reports exactly 3 and does not load until the user decides.
5. This script runs unmodified and `#totals` can be saved as a CSV:

   ```sql
   DROP TABLE IF EXISTS #totals;

   SELECT c.NDC, d.DrugName, COUNT(*) AS Claims, SUM(c.Qty) AS TotalQty
   INTO #totals
   FROM [dbo].[claims] c
   LEFT JOIN drugs d ON d.NDC = c.NDC
   GROUP BY c.NDC, d.DrugName
   HAVING COUNT(*) > 1;

   SELECT TOP 10 NDC + ' - ' + ISNULL(DrugName, 'Unknown') AS Label, TotalQty
   FROM #totals
   ORDER BY TotalQty DESC;
   ```

6. An export of a 50,000-row result contains 50,000 rows although the grid shows 10,000.
7. With browser network recording on, importing, querying and exporting produce no request to another origin.
8. After the first visit, the app loads and runs a query offline.
9. On Android Chrome, a file can be picked, queried and downloaded.

## 11. Claims to verify

1. R1's column-type lookup works through the translator's own type support; not tested.
2. The browser build behaves like the Node build used in testing, including `GETDATE()` without `icu`.
3. A stable, non-dev `@duckdb/duckdb-wasm` release is available to pin.
4. Vercel's current plan limits accept a 36 MB static file and the expected bandwidth.
5. The security header permits both Wasm modules and the worker without loosening.
6. Android Chrome's save and file-handle behavior on the target phone.
7. `SelectInto` has no conflicting product, domain or trademark; not checked.
