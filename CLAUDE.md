# SelectInto (csv-sql-tables)

T-SQL over CSV and Excel files, entirely in the browser: Vite, React 19, TypeScript, DuckDB-Wasm, `@polyglot-sql/sdk`, CodeMirror 6.
`SPEC.md` is the specification, `README.md` the feature reference and the list of differences from both the spec and SQL Server.

## Links

Post these at the end of every response, so they are one click away:

- **App:** https://csv-sql-tables.vercel.app
- **Vercel project:** https://vercel.com/clem21/csv-sql-tables
- **Repo:** https://github.com/ClemL/csv-sql-tables

## Commands

- `npm ci`: install. On a new Windows PC, `scripts/setup-windows.ps1` installs Git, Node and the packages; add anything new
  that development needs to it.
- `npm run lint`, `npm run format:check`, `npm run typecheck` (three tsconfig files), `npm test` (Vitest).
  One file: `npx vitest run tests/sql/compatibility.test.ts`.
- `npm run test:e2e`: builds, serves `dist/` with the production headers on port 4174, and runs Playwright. In cloud
  sessions prefix with `CHROMIUM_PATH=/opt/pw-browsers/chromium`. A preview server already running is reused, so
  rebuild first.

## Workflow

- Start a new branch for each request (`claude/<short-description>`); do not commit to `main`.
- Run every command above before pushing; CI runs the same. Then open a pull request against `main`.
- Delete a branch once its pull request merges, and never add commits to a merged branch.
- A CI job GitHub never started (its annotation names a payment or spending limit) is not a failed test: go by the
  local checks.
- Check UI work at the four device sizes in `tests/e2e/devices.spec.ts`. If a real device reports other figures
  (Display settings, "This screen"), correct the tests.

## Conventions

- **Identifiers are text.** No code path may turn a value with a leading zero, or with more than 15 digits, into a
  number. A sample of rows may rule a type out; only a check of every row may choose one.
- **No row is lost silently.** `scanCsv.ts` counts records independently of the engine; keep that check.
- **Values cross from the engine as text**, never as JavaScript numbers: a 128-bit `SUM` or a `DECIMAL` would lose digits.
- **Unsupported T-SQL is refused by name**, never passed through to fail oddly or to give a wrong answer. A new function
  needs a row in `tests/sql/compatibility.test.ts` that runs it, and a difference from SQL Server goes in `README.md` and
  `src/ui/HelpDialog.tsx`.
- A silent difference from SQL Server also gets a warning in `src/sql/rules/warnings.ts`, only where it really applies.
- UI code reaches the engine only through `QueryEngine` (`src/engine/QueryEngine.ts`), so native DuckDB could replace it.
- Every new action is also in `commands()` in `src/ui/shortcuts.ts`. A new menu, dialog or panel calls
  `useBackToClose(open, close)`.
- A user-visible change adds one line at the end of `src/updates.txt` (`<UTC time> - text`), the changelog behind the version
  in the status bar. Refactors, tests and tooling do not.
- Every font size is `calc(<n>px * var(--text-scale))`, and padding uses `var(--density)`.
- Tests never contain real patient data; invent it.

## Things that will bite you

- DuckDB's NOCASE collation does not reach `LIKE`, `UNION`, `COUNT(DISTINCT)`, `PARTITION BY`, `CHARINDEX` or `REPLACE`.
  `src/sql/rules/` handles each; check any new text function for the same.
- Do not set `new_line` in `read_csv`: with the wrong value DuckDB returned no rows and no error.
- `try_strptime` on values that do not fit is slow. Keep the narrowing step in `inferTypes.ts`: without it a million
  rows took over a minute instead of three seconds.
- `duckdb-wasm` can fetch extensions from another site. The policy blocks it, so a function that needs one fails in the
  browser although it works in Node; test 7 in `acceptance.spec.ts` covers `GETDATE()`.
- `npm run dev` has neither the service worker nor the security headers.

Rules for shared files, display settings and privacy are in `.claude/rules/`.

## Editing this file

- Keep it under 200 lines, each line something Claude would get wrong without it. Explanations of how the code works
  belong in `README.md` or the code.
- A rule for one area goes in `.claude/rules/<topic>.md` with `paths:` frontmatter.
- Do not add capitals for emphasis: they make Claude over-apply a rule.
