# SelectInto

Query CSV files with T-SQL in the browser. Drop files in, each becomes a table, write SQL Server queries over them, and
save the results as new tables or CSV files.

**Open it:** https://csv-sql-tables.vercel.app

New here? Read [Getting started](docs/getting-started.md).

**Nothing leaves the device.** There is no server and no analytics. The page's Content Security Policy
(`connect-src 'self'`) makes the browser refuse requests to any other site.

![Hospitals, clinics, pharmacies and owners as tables, and a query that joins them by owner](docs/images/desktop.png)

## What it does

- **Files:** CSV, TSV, TXT and DAT; comma, tab, pipe or semicolon; UTF-8, UTF-16 or Windows-1252. Drop as many as you like.
- **Identifiers survive.** A column becomes a number or date only when every value qualifies. One leading zero, or more
  than 15 digits, keeps it text, so NDC, MRN and ZIP values are never changed.
- **No silent loss.** Rows with the wrong number of columns are counted and listed by line, and nothing loads until you
  decide.
- **T-SQL:** `SELECT … INTO #name`, `TOP`, `ISNULL`, `CONVERT`, `DATEADD`, `[brackets]`, `dbo.`, `+` on text, CTEs, window
  functions, `CROSS APPLY`, `STRING_SPLIT` and more, translated for [DuckDB](https://duckdb.org). Text comparisons
  ignore case, as in SQL Server's default collation. Show translated SQL displays what ran.
- **Results:** sort, select, copy (tab-separated, Markdown or an `IN (…)` list), save as a table or CSV. The grid shows
  10,000 rows; exports always hold all of them.
- **Workspace:** query tabs, queries you save by name (**Examples** menu), history and options are kept on the device. File contents are not.
- **Offline:** after the first visit the app works without a network, and it can be installed.
- **Keyboard:** `F5` or `Ctrl+Enter` runs the query or the selection, `Ctrl+K` opens the command palette, `F1` lists every key.
- **Header and settings** as in the owner's other apps: the ⋯ More actions menu, and Display settings behind the gear with themes,
  density, text and button sizes. The version in the status bar opens the changelog (`src/updates.txt`).

**Try it with sample data** loads five small files about Boston, and the **Examples** menu opens queries over them: joins,
window functions, a running total, `STRING_AGG`, date math and `EXCEPT`. The files hold public facts and no patient data:

- `hospitals` and `clinics`: from the
  [state's list of licensed facilities](https://www.mass.gov/info-details/find-information-about-licensed-or-certified-health-care-facilities)
  of September 8, 2026. The hospitals are all of Boston's on that list; the clinics are
  every clinic and clinic satellite, and seven hospital satellites. `OwnerId` is empty where the owner was not looked up,
  and ZIP codes are the list's, some of them out of date.
- `pharmacies`: a selection, with NPIs that join to `npi_registry`, taken from the
  [federal NPI registry](https://npiregistry.cms.hhs.gov) on December 26, 2026.
- `owners`: joined to the others by `OwnerId`.

Phones get the same app with the tables in a drawer:

<img src="docs/images/phone.png" alt="The app on a folded phone in the dark theme" width="320">

## Differences from SQL Server

These are not errors, so check them when results must match a server. Help in the app lists them too.

- **Trailing spaces count:** `'BOB' = 'BOB '` is false. Use Trim text in a file's import options.
- `EXCEPT` and `INTERSECT` compare text exactly, including case. `=`, `LIKE`, joins, `GROUP BY`, `DISTINCT` and `UNION` ignore case.
- Text joined to a number with `+` gives text: `'5' + 3` is `53`, not `8`.
- Dividing by zero gives NULL instead of an error.
- `AVG` of whole numbers keeps its decimals.
- `DATEPART(week)` and `DATEDIFF(week)` count weeks from Monday.
- `CONVERT` to text supports styles 23, 101, 112, 120 and 121; `FORMAT` supports date patterns only.
- Empty and quoted empty (`""`) cells are both NULL.
- `UPDATE`, `DELETE`, `INSERT`, variables, procedures, `PIVOT`, `TOP … PERCENT` and `WITH TIES` are refused with a reason.
- Exports write dates as `yyyy-MM-dd` and decimals with four places. Set a column to text to keep it exactly as it was.

## Development

Requires Node.js 22. On a new Windows PC, `scripts/setup-windows.ps1` installs Git, Node.js and the packages.

```bash
npm ci
npm run dev         # no service worker and no production headers
npm run build
npm run preview     # the production build with the production headers, on http://localhost:4174
```

| Check                                                  | Command                                                     |
| ------------------------------------------------------ | ----------------------------------------------------------- |
| Lint, format, types                                    | `npm run lint`, `npm run format:check`, `npm run typecheck` |
| Translator and import, against the real engine in Node | `npm test`                                                  |
| Acceptance, devices, offline, in Chromium              | `npx playwright install chromium`, then `npm run test:e2e`  |

How it fits together:

```
src/sql/        T-SQL → DuckDB SQL: guard, parse, rewrite before and after @polyglot-sql/sdk. Pure.
src/engine/     QueryEngine interface, the DuckDB-Wasm implementation, CSV scan, import and type inference
src/state/      the app's state and actions, running scripts, copy formats, display settings
src/workspace/  what is remembered (IndexedDB) and file dialogs
src/ui/         React components
tests/sql/      each T-SQL feature, translated and run
```

[SPEC.md](SPEC.md) is the specification. Where the code departs from it, the reason was found by testing:

- `@duckdb/duckdb-wasm` is the stable 1.32.0, not the development build the spec tested.
- A case-insensitive collation does not reach `LIKE`, `UNION`, `COUNT(DISTINCT)`, `PARTITION BY`, `CHARINDEX` or `REPLACE`
  in DuckDB, contrary to section 5.2, so the translator handles each.
- DuckDB reports record numbers for rejected rows, not lines, so the app works out the lines itself. It also counts the
  records itself, because some settings made the engine drop rows without reporting any.

## Performance

Measured in a 4-core Linux container with headless Chromium, on generated 7-column claims files. Not measured on a
laptop or phone.

| Scenario                                              | Target     | Measured                       |
| ----------------------------------------------------- | ---------- | ------------------------------ |
| 20 files, 198 MB, 3.4 million rows                    | under 30 s | 10.4 s, longest pause 34 ms    |
| Join and `GROUP BY` over 1,000,000 rows, into a table | under 2 s  | 0.95 s                         |
| Repeat visit until ready to type                      | under 2 s  | 0.15 s, engine ready at 0.95 s |
| Import of 1,000,000 rows (60 MB)                      | none       | 3.4 s                          |
| Export of 1,000,000 rows                              | none       | 6.0 s                          |

## Hosting

A static site: Vercel builds it with `vercel.json` (`npm run build`, output `dist/`). `vercel.json` carries the security
headers, and a unit test keeps them equal to `security-headers.ts`. The first visit downloads about 12 MB compressed.
