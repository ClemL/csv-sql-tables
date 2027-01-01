// The app's state and everything it can do. Components read slices with useApp and call the actions; nothing here
// touches the DOM beyond file pickers and the clipboard.
import { create } from "zustand";
import { tableNameFor } from "../engine/csvSample.ts";
import { DuckDbWasmEngine } from "../engine/DuckDbWasmEngine.ts";
import {
  engineName,
  ImportProblem,
  QueryCancelled,
  quoteId,
  sameTable,
  type ImportOptions,
  type SortBy,
  type TableInfo,
} from "../engine/QueryEngine.ts";
import { written } from "../sql/names.ts";
import { profileSql } from "../sql/profile.ts";
import { explain } from "../sql/errors.ts";
import { chooseTarget, EXTENSIONS, pickFiles, reopen, type PickedFile } from "../workspace/fileAccess.ts";
import { csvOf, isWorkbook, sheetsOf } from "../workspace/workbooks.ts";
import {
  clearWorkspace,
  DEFAULT_OPTIONS,
  HISTORY_LIMIT,
  read,
  write,
  type HistoryEntry,
  type Options,
  type SavedFile,
  type SavedQuery,
  type SavedTab,
} from "../workspace/store.ts";
import { applyDisplay, DISPLAY, DISPLAY_KEYS, readDisplay, type Display, type DisplayKey } from "./display.ts";
import { MAX_ROWS, runScript, whyNotInto, type Outcome, type QueryResult } from "./queryService.ts";
import { EXAMPLES, sampleFiles } from "./sample.ts";
import { translator } from "./translator.ts";

export interface Question {
  readonly title: string;
  readonly text: string;
  /** Extra detail in a scrolling block: line numbers. */
  readonly detail?: string;
  /** Buttons besides Cancel; the first is the suggested one. */
  readonly choices: readonly { readonly id: string; readonly label: string; readonly danger?: boolean }[];
  /** Ask for a line of text as well. */
  readonly input?: { readonly label: string; readonly value: string; readonly check: (value: string) => string | null };
}
interface PendingQuestion extends Question {
  readonly answer: (choice: string | null, input: string) => void;
}

export interface TabState extends SavedTab {
  readonly outcome?: Outcome;
  /** Which result is shown; "messages" or "translated" for the other two panes. */
  readonly pane: number | "messages" | "translated";
  /** The sort of each result, by its index. */
  readonly sorts: Readonly<Record<number, SortBy | undefined>>;
  /** The tables' version when this ran; a later one means the results may no longer match the tables. */
  readonly version: number;
}

export type DialogName = "display" | "shortcuts" | "help" | "changelog" | "palette" | "history" | "queries" | null;
export interface Notice {
  readonly id: number;
  readonly kind: "info" | "error";
  readonly text: string;
}

interface AppState {
  engine: "starting" | "ready" | "failed";
  engineError: string | null;
  tables: readonly TableInfo[];
  /** Files being read, by name, for the list's progress rows. */
  loading: readonly string[];
  tabs: readonly TabState[];
  activeTab: string;
  running: { readonly tab: string; readonly since: number; readonly stuck: boolean } | null;
  history: readonly HistoryEntry[];
  options: Options;
  /** Queries the user saved by name. */
  queries: readonly SavedQuery[];
  display: Display;
  dialog: DialogName;
  importing: string | null;
  question: PendingQuestion | null;
  notices: readonly Notice[];
  drawer: boolean;
  /** Files of the last visit, offered until they are opened or dismissed. */
  lastFiles: readonly SavedFile[];
  update: ServiceWorker | null;
  restored: boolean;
}

const newTab = (n: number, sql = ""): TabState => ({
  id: crypto.randomUUID(),
  name: `Query ${n}`,
  sql,
  pane: 0,
  sorts: {},
  version: 0,
});
const firstTab = newTab(1);

export const useApp = create<AppState>(() => ({
  engine: "starting",
  engineError: null,
  tables: [],
  loading: [],
  tabs: [firstTab],
  activeTab: firstTab.id,
  running: null,
  history: [],
  options: DEFAULT_OPTIONS,
  queries: [],
  display: readDisplay(),
  dialog: null,
  importing: null,
  question: null,
  notices: [],
  drawer: false,
  lastFiles: [],
  update: null,
  restored: false,
}));
const { getState: get, setState: set } = useApp;

const engine = new DuckDbWasmEngine();
/** The files behind the imported tables, by lower-case table name, for reading again and for the overwrite check. */
const sources = new Map<string, PickedFile>();
const sourceKey = (name: string) => engineName(name).toLowerCase();
/** Counts changes to the tables. */
let version = 0;
let abort: AbortController | null = null;
let noticeId = 0;

/* ------------------------------------------------------------ notices and questions */

export function notify(kind: Notice["kind"], text: string): void {
  const id = ++noticeId;
  set((s) => ({ notices: [...s.notices.filter((n) => n.text !== text), { id, kind, text }].slice(-3) }));
  if (kind === "info") setTimeout(() => dismiss(id), 5000);
}
export const dismiss = (id: number): void => set((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Questions queue: a drop of several bad files asks about one at a time. */
let asking: Promise<unknown> = Promise.resolve();
export function ask(q: Question): Promise<{ choice: string | null; input: string }> {
  const result = asking.then(
    () =>
      new Promise<{ choice: string | null; input: string }>((resolve) =>
        set({
          question: {
            ...q,
            answer: (choice, input) => {
              set({ question: null });
              resolve({ choice, input });
            },
          },
        }),
      ),
  );
  asking = result;
  return result;
}

/* ------------------------------------------------------------ start and restore */

export async function startApp(): Promise<void> {
  const [tabs, activeTab, history, options, files, queries] = await Promise.all([
    read("tabs"),
    read("activeTab"),
    read("history"),
    read("options"),
    read("files"),
    read("queries"),
  ]);
  set((s) => {
    // Typing during these few milliseconds wins over what was stored.
    const untouched = s.tabs.length === 1 && s.tabs[0]!.sql === "";
    const restored =
      untouched && tabs?.length ? tabs.map((t): TabState => ({ ...t, pane: 0, sorts: {}, version: 0 })) : s.tabs;
    return {
      tabs: restored,
      activeTab: restored.some((t) => t.id === activeTab) ? activeTab! : restored[0]!.id,
      history: history ?? [],
      options: { ...DEFAULT_OPTIONS, ...options },
      queries: queries ?? [],
      lastFiles: s.tables.length ? [] : (files ?? []),
      restored: true,
    };
  });
  await startEngine();
}

async function startEngine(): Promise<void> {
  set({ engine: "starting", engineError: null });
  try {
    await Promise.all([engine.ready(), translator()]);
    set({ engine: "ready" });
  } catch (e) {
    set({ engine: "failed", engineError: messageOf(e) });
  }
}

async function refresh(): Promise<void> {
  set({ tables: await engine.listTables() });
}
const changed = () => {
  version++;
  return refresh();
};

function saveFiles(): void {
  const files = get()
    .tables.filter((t) => t.origin === "file")
    .flatMap((t): SavedFile[] => {
      const s = sources.get(sourceKey(t.name));
      return s ? [{ fileName: s.file.name, options: t.imported!, ...(s.handle ? { handle: s.handle } : {}) }] : [];
    });
  void write("files", files);
}

let tabTimer = 0;
function saveTabs(): void {
  clearTimeout(tabTimer);
  tabTimer = window.setTimeout(flushTabs, 400);
}
export function flushTabs(): void {
  const { tabs, activeTab, restored } = get();
  if (!restored) return;
  void write(
    "tabs",
    tabs.map(({ id, name, sql }) => ({ id, name, sql })),
  );
  void write("activeTab", activeTab);
}

/* ------------------------------------------------------------ files */

export async function addFiles(): Promise<void> {
  try {
    await importFiles(await pickFiles());
  } catch (e) {
    notify("error", `The files could not be opened. ${messageOf(e)}`);
  }
}

/** Imports files one after another, each into its own table. */
export async function importFiles(picked: readonly PickedFile[], saved?: readonly SavedFile[]): Promise<void> {
  const usable = picked.filter((p) => EXTENSIONS.some((e) => p.file.name.toLowerCase().endsWith(e)));
  const refused = picked.filter((p) => !usable.includes(p));
  if (refused.length)
    notify(
      "error",
      `Only ${EXTENSIONS.join(", ")} files can be loaded: ${refused.map((p) => p.file.name).join(", ")}.` +
        (refused.some((p) => /\.xls[bt]?$/i.test(p.file.name)) ? " Save older Excel files as .xlsx first." : ""),
    );
  if (!usable.length) return;
  set((s) => ({ loading: [...s.loading, ...usable.map((p) => p.file.name)], lastFiles: [] }));
  let done = 0;
  const reopened = new Set<string>();
  for (const p of usable) {
    const known = saved?.filter((s) => s.fileName === p.file.name).map((s) => s.options) ?? [];
    // A workbook was one entry per sheet, so its entries come back together, once.
    const again = known.length > 0 && isWorkbook(p.file) && reopened.has(p.file.name);
    reopened.add(p.file.name);
    const parts = !isWorkbook(p.file) ? [known[0]] : again ? [] : known.length ? known : await sheetsToLoad(p.file);
    for (const before of parts) {
      const taken = get().tables.map((t) => t.name);
      const options =
        before?.tableName && !taken.some((t) => sameTable(t, before.tableName!))
          ? { ...before, tableName: before.tableName }
          : { ...before, tableName: tableNameFor(before?.tableName ?? p.file.name, taken) };
      if (await importOne(p, options)) done++;
    }
    set((s) => ({ loading: s.loading.toSpliced(s.loading.indexOf(p.file.name), 1) }));
  }
  // A workbook can become several tables.
  const what = usable.some((p) => isWorkbook(p.file)) ? "table" : "file";
  if (done) notify("info", done === 1 ? `1 ${what} loaded.` : `${done} ${what}s loaded.`);
}

/** Which sheets of a workbook become tables, and from which row. */
async function sheetsToLoad(file: File): Promise<Partial<ImportOptions>[]> {
  let sheets: Awaited<ReturnType<typeof sheetsOf>>;
  try {
    sheets = await sheetsOf(file);
  } catch (e) {
    notify("error", `${file.name}: ${messageOf(e)}`);
    return [];
  }
  const shown = sheets.filter((s) => !s.hidden);
  const hidden = sheets.filter((s) => s.hidden).map((s) => s.name);
  if (!shown.length) notify("error", `${file.name}: no visible sheet has any data.`);
  if (hidden.length)
    notify(
      "info",
      `${file.name}: hidden ${hidden.length === 1 ? "sheet" : "sheets"} not loaded: ${hidden.join(", ")}.`,
    );
  const out: Partial<ImportOptions>[] = [];
  for (const s of shown) {
    if (s.uncalculated)
      notify(
        "error",
        `${file.name}, ${s.name}: ${s.uncalculated.toLocaleString("en-US")} formulas have no saved result and are empty here. Open and save the file in Excel first.`,
      );
    let firstRow: number | undefined;
    if (s.header) {
      const { choice } = await ask({
        title: `${file.name}: does ${s.name} start at row ${s.header}?`,
        text: `Row ${s.header} looks like the column names, with a title above it. Starting there leaves out the rows above. You can change this later in Import options.`,
        choices: [
          { id: "header", label: `Start at row ${s.header}` },
          { id: "top", label: `Start at row ${s.top}` },
        ],
      });
      if (!choice) continue;
      if (choice === "header") firstRow = s.header;
    }
    // Only a workbook with several sheets needs their names.
    const base = file.name.replace(/\.[^.]*$/, "");
    out.push({
      sheet: s.name,
      tableName: tableNameFor(`${shown.length > 1 ? `${base}_${s.name}` : base}.csv`, []),
      ...(firstRow ? { firstRow } : {}),
    });
  }
  return out;
}

/** One file into one table, asking about what it cannot decide. False when the user stopped or it failed. */
async function importOne(p: PickedFile, options: ImportOptions): Promise<boolean> {
  try {
    await engine.importCsv(await csvOf(p.file, options), options);
    sources.set(sourceKey(options.tableName), p);
    await changed();
    saveFiles();
    return true;
  } catch (e) {
    if (e instanceof ImportProblem) return problem(p, options, e);
    if (e instanceof QueryCancelled) return false;
    const gone = e instanceof DOMException && /NotReadable|NotFound/.test(e.name);
    notify(
      "error",
      `${p.file.name}: ${gone ? "the file changed or moved since it was chosen. Add it again." : explain(messageOf(e), "").message}`,
    );
    return false;
  }
}

async function problem(p: PickedFile, options: ImportOptions, e: ImportProblem): Promise<boolean> {
  if (e.kind === "empty") {
    notify("error", `${p.file.name}: ${e.message}`);
    return false;
  }
  if (e.kind === "encoding") {
    const { choice } = await ask({
      title: `${p.file.name} is not UTF-8`,
      text: `${e.message} Reading it as Windows-1252 is usually right; check names with accents afterwards.`,
      choices: [{ id: "cp1252", label: "Read as Windows-1252" }],
    });
    return choice ? importOne(p, { ...options, encoding: "windows-1252" }) : false;
  }
  const more = e.count > e.lines.length ? `, and ${(e.count - e.lines.length).toLocaleString("en-US")} more` : "";
  const { choice } = await ask({
    title: `${p.file.name}: ${e.count.toLocaleString("en-US")} malformed ${e.count === 1 ? "row" : "rows"}`,
    text: `${e.message} Nothing has been loaded. ${e.goodRows.toLocaleString("en-US")} other ${e.goodRows === 1 ? "row is" : "rows are"} fine.`,
    ...(e.lines.length ? { detail: `Lines ${e.lines.join(", ")}${more}` } : {}),
    choices: [{ id: "skip", label: "Load without these rows" }],
  });
  return choice ? importOne(p, { ...options, skipBadRows: true }) : false;
}

/** Opens an example query, loading whichever sample files are not tables yet. */
export async function loadSample(sql = EXAMPLES[0]!.sql): Promise<void> {
  const has = (file: File) => get().tables.some((t) => sameTable(t.name, file.name.replace(/\.csv$/, "")));
  const missing = sampleFiles().filter((file) => !has(file) && !get().loading.includes(file.name));
  const own = get().tables.some((t) => t.origin === "file");
  await importFiles(missing.map((file) => ({ file })));
  openQuery(sql);
  // Built-in files have nothing to reopen.
  if (!own) void write("files", []);
}

/** Shows a query: its own tab when it is open already, else this tab when it is empty, else a new one. */
export function openQuery(sql: string, name?: string): void {
  const open = get().tabs.find((t) => t.sql === sql);
  if (open) return selectTab(open.id);
  if (active().sql.trim()) addTab(sql);
  else setSql(active().id, sql);
  if (name) patchTab(active().id, { name });
}

export async function reopenLast(): Promise<void> {
  const files = get().lastFiles;
  set({ lastFiles: [] });
  const found: PickedFile[] = [];
  const missing: string[] = [];
  for (const f of files) {
    const file = f.handle && (await reopen(f.handle));
    if (file) found.push({ file, handle: f.handle! });
    else missing.push(f.fileName);
  }
  if (found.length) await importFiles(found, files);
  if (!missing.length) return;
  const { choice } = await ask({
    title: "Pick these files again",
    text: "The browser no longer gives access to them:",
    detail: [...new Set(missing)].join("\n"),
    choices: [{ id: "pick", label: "Choose files" }],
  });
  if (choice) await importFiles(await pickFiles(), files);
}
export function forgetLast(): void {
  set({ lastFiles: [] });
  void write("files", []);
}

export const sourceOf = (table: string): PickedFile | undefined => sources.get(sourceKey(table));

/** Reads an imported table's file again with other options, possibly under another name. */
export async function reimport(table: TableInfo, options: ImportOptions): Promise<boolean> {
  const source = sourceOf(table.name);
  if (!source) return false;
  const renamed = !sameTable(table.name, options.tableName);
  // A decision to skip bad rows was about the old options; other options may find other rows.
  const { skipBadRows: _, ...rest } = options;
  const ok = await importOne(source, { ...rest, ...(sameRows(table.imported, options) ? { skipBadRows: true } : {}) });
  if (ok && renamed) {
    await engine.dropTable(table.name);
    sources.delete(sourceKey(table.name));
    await changed();
    saveFiles();
  }
  return ok;
}
const sameRows = (a: ImportOptions | undefined, b: ImportOptions) =>
  a?.skipBadRows === true && a.delimiter === b.delimiter && a.hasHeader === b.hasHeader && a.encoding === b.encoding;

export const checkType: typeof engine.checkType = async (file, options, ...rest) =>
  engine.checkType(await csvOf(file, options), options, ...rest);

export async function dropTable(t: TableInfo): Promise<void> {
  if (t.origin === "derived" && !t.saved) {
    const { choice } = await ask({
      title: `Drop ${t.name}?`,
      text: "It has not been saved as a file.",
      choices: [{ id: "drop", label: "Drop table", danger: true }],
    });
    if (!choice) return;
  }
  await engine.dropTable(t.name);
  sources.delete(sourceKey(t.name));
  await changed();
  saveFiles();
  if (t.origin === "file") notify("info", `${t.name} removed from the app. The file is unchanged.`);
}

/** Runs a query, in a tab of its own, that describes every column of a table. */
export function profileTable(t: TableInfo): void {
  const sql = profileSql(t, written);
  openQuery(sql, `Profile of ${t.name}`);
  set({ drawer: false });
  void run(sql);
}

/* ------------------------------------------------------------ tabs */

export const active = (): TabState => {
  const s = get();
  return s.tabs.find((t) => t.id === s.activeTab) ?? s.tabs[0]!;
};
const patchTab = (id: string, patch: Partial<TabState>) =>
  set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));

export function setSql(id: string, sql: string): void {
  patchTab(id, { sql });
  saveTabs();
}
export function selectTab(id: string): void {
  set({ activeTab: id });
  saveTabs();
}
export function addTab(sql = ""): void {
  const used = new Set(get().tabs.map((t) => t.name));
  let n = 1;
  while (used.has(`Query ${n}`)) n++;
  const tab = newTab(n, sql);
  set((s) => ({ tabs: [...s.tabs, tab], activeTab: tab.id }));
  saveTabs();
}
/** Keeps this tab's query by name, in the Examples menu. */
export async function saveQuery(): Promise<void> {
  const { id, sql, name } = active();
  if (!sql.trim()) return notify("info", "Write a query first, then save it.");
  const { choice, input } = await ask({
    title: "Save this query",
    text: "It is listed in the Examples menu and the command palette, and stays on this device.",
    choices: [{ id: "save", label: "Save query" }],
    input: { label: "Name", value: name, check: (v) => (v.trim() ? null : "Give the query a name.") },
  });
  if (!choice) return;
  const title = input.trim();
  const same = (q: SavedQuery) => q.name.toLowerCase() === title.toLowerCase();
  const before = get().queries.find(same);
  if (before && before.sql !== sql) {
    const { choice: replace } = await ask({
      title: `Replace ${before.name}?`,
      text: "A saved query already has this name.",
      choices: [{ id: "replace", label: "Replace", danger: true }],
    });
    if (!replace) return;
  }
  setQueries([...get().queries.filter((q) => !same(q)), { name: title, sql }]);
  if (get().tabs.some((t) => t.id === id)) patchTab(id, { name: title });
  saveTabs();
  notify("info", `${title} saved in the Examples menu.`);
}
export async function deleteQuery(name: string): Promise<void> {
  const { choice } = await ask({
    title: `Delete ${name}?`,
    text: "The saved query is removed from this device.",
    choices: [{ id: "delete", label: "Delete", danger: true }],
  });
  if (choice) setQueries(get().queries.filter((q) => q.name !== name));
}
function setQueries(queries: readonly SavedQuery[]): void {
  const sorted = queries.toSorted((a, b) => a.name.localeCompare(b.name));
  set({ queries: sorted });
  void write("queries", sorted);
}

export async function closeTab(id: string): Promise<void> {
  const tab = get().tabs.find((t) => t.id === id);
  if (!tab) return;
  if (tab.sql.trim()) {
    const { choice } = await ask({
      title: `Close ${tab.name}?`,
      text: "Its query text is removed. Queries you ran stay in History.",
      choices: [{ id: "close", label: "Close tab", danger: true }],
    });
    if (!choice) return;
  }
  set((s) => {
    const at = s.tabs.findIndex((t) => t.id === id);
    const rest = s.tabs.filter((t) => t.id !== id);
    const tabs = rest.length ? rest : [newTab(1)];
    return { tabs, activeTab: s.activeTab === id ? tabs[Math.min(at, tabs.length - 1)]!.id : s.activeTab };
  });
  saveTabs();
}
export const setPane = (pane: TabState["pane"]): void => patchTab(active().id, { pane });

/* ------------------------------------------------------------ running */

/** Runs text in the active tab. `offset`: where a selection starts, so an error lands in the right place. */
export async function run(script: string, offset = 0): Promise<void> {
  const s = get();
  if (s.running || !script.trim()) return;
  if (s.engine === "failed") {
    notify("error", "The query engine did not start. Use Restart engine in the command palette.");
    return;
  }
  const tab = active().id;
  const controller = (abort = new AbortController());
  set({ running: { tab, since: Date.now(), stuck: false } });
  try {
    const outcome = await runScript(script, { engine, polyglot: await translator(), signal: controller.signal });
    // Only a script that made or dropped a table makes earlier results out of date.
    const before = get().tables;
    await refresh();
    const after = get().tables;
    if (before.length !== after.length || after.some((t, i) => t !== before[i])) version++;
    const at = outcome.errorAt;
    patchTab(tab, {
      outcome: at ? { ...outcome, errorAt: { start: at.start + offset, end: at.end + offset } } : outcome,
      pane: outcome.status !== "ok" || !outcome.results.length ? "messages" : 0,
      sorts: {},
      version,
    });
    remember(script, outcome);
  } catch (e) {
    notify("error", messageOf(e));
  } finally {
    if (abort === controller) abort = null;
    set({ running: null });
  }
}

/** Runs something that is not a script (a sort, an export) with the same running state and Cancel. */
async function exclusively<T>(job: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
  if (get().running) {
    notify("info", "Wait for the running query, or cancel it.");
    return undefined;
  }
  const controller = (abort = new AbortController());
  set({ running: { tab: active().id, since: Date.now(), stuck: false } });
  try {
    return await job(controller.signal);
  } catch (e) {
    if (!(e instanceof QueryCancelled)) notify("error", explain(messageOf(e), "").message);
    return undefined;
  } finally {
    if (abort === controller) abort = null;
    set({ running: null });
  }
}

const STUCK_AFTER_MS = 3000;
export function cancel(): void {
  const { running } = get();
  if (!running || !abort) return;
  abort.abort();
  setTimeout(() => {
    const now = get().running;
    if (now && now.since === running.since) set({ running: { ...now, stuck: true } });
  }, STUCK_AFTER_MS);
}

/** Starts a new engine and loads the files again. Derived tables are lost with the old one. */
export async function restartEngine(): Promise<void> {
  const files = get().tables.flatMap((t) => {
    const source = sourceOf(t.name);
    return t.origin === "file" && source ? [{ source, options: t.imported! }] : [];
  });
  const lost = get().tables.filter((t) => t.origin === "derived").length;
  set({ engine: "starting", engineError: null });
  try {
    await engine.restart();
    await translator();
    set({ engine: "ready" });
  } catch (e) {
    set({ engine: "failed", engineError: messageOf(e) });
    return;
  }
  await changed();
  for (const f of files) await importOne(f.source, f.options);
  notify(
    "info",
    `Engine restarted.${lost ? ` Run your queries again to rebuild ${lost === 1 ? "the derived table" : `${lost} derived tables`}.` : ""}`,
  );
}

function remember(sql: string, outcome: Outcome): void {
  if (!get().options.keepHistory) return;
  const last = outcome.results.at(-1)?.set;
  const entry: HistoryEntry = {
    id: crypto.randomUUID(),
    sql: sql.trim(),
    at: Date.now(),
    status: outcome.status,
    elapsedMs: Math.round(outcome.elapsedMs),
    ...(last ? { rows: rowCountText(last.rows.length, last.truncated) } : {}),
  };
  set((s) => ({
    history: [entry, ...s.history.filter((h) => h.sql !== entry.sql)].slice(0, HISTORY_LIMIT),
  }));
  void write("history", get().history);
}
export function clearHistory(): void {
  set({ history: [] });
  void write("history", []);
}

export const rowCountText = (rows: number, truncated: boolean): string =>
  `${rows.toLocaleString("en-US")}${truncated ? "+" : ""} ${rows === 1 ? "row" : "rows"}`;

/* ------------------------------------------------------------ results */

export function currentResult(): { tab: TabState; index: number; result: QueryResult } | null {
  const tab = active();
  if (typeof tab.pane !== "number") return null;
  const result = tab.outcome?.results[tab.pane];
  return result ? { tab, index: tab.pane, result } : null;
}

/** A result is a query, so sorting, exporting and saving it run it again, which only makes sense on the same tables. */
function stillValid(tab: TabState): boolean {
  if (tab.version === version) return true;
  notify("error", "The tables have changed since this result was made. Run the query again first.");
  return false;
}

/** Ascending, then descending, then the query's own order. */
export async function sortBy(column: number): Promise<void> {
  const now = currentResult();
  if (!now || !stillValid(now.tab)) return;
  const old = now.tab.sorts[now.index];
  const next: SortBy | undefined =
    old?.column !== column ? { column, descending: false } : old.descending ? undefined : { column, descending: true };
  const resultSet = await exclusively((signal) => engine.run(now.result.duckSql, MAX_ROWS, signal, next));
  if (!resultSet) return;
  const tab = get().tabs.find((t) => t.id === now.tab.id);
  if (tab?.outcome !== now.tab.outcome || !tab?.outcome) return;
  patchTab(tab.id, {
    outcome: { ...tab.outcome, results: tab.outcome.results.with(now.index, { ...now.result, set: resultSet }) },
    sorts: { ...tab.sorts, [now.index]: next },
  });
}

function sortedSql(r: QueryResult, sort: SortBy | undefined): string {
  if (!sort) return r.duckSql;
  // By position, because names can repeat.
  const order = `${sort.column + 1} ${sort.descending ? "DESC NULLS LAST" : "ASC NULLS FIRST"}`;
  return `SELECT * FROM (${r.duckSql}) AS q ORDER BY ${order}`;
}

async function saveCsv(sql: string, suggested: string): Promise<boolean> {
  if (get().running) {
    notify("info", "Wait for the running query, or cancel it.");
    return false;
  }
  // The dialog must open while the click still counts, so before the export runs.
  const target = await chooseTarget(suggested, [...sources.values()]);
  if (!target) return false;
  if (target.overwrites) {
    const { choice } = await ask({
      title: `Overwrite ${target.overwrites}?`,
      text: `${target.overwrites} is one of the files you loaded. Saving here replaces the original on disk with this data.`,
      choices: [{ id: "overwrite", label: `Overwrite ${target.overwrites}`, danger: true }],
    });
    if (!choice) return false;
  }
  const saved = await exclusively(async () => {
    await target.write(await engine.exportCsv(sql, { bom: get().options.bom }));
    return true;
  });
  if (saved) notify("info", `Saved ${target.name}.`);
  return saved === true;
}

export async function saveTable(t: TableInfo): Promise<void> {
  // Not the source's own name, so the save dialog does not start on the original file.
  const suggested = t.origin === "file" ? `${engineName(t.name)}_export.csv` : `${engineName(t.name)}.csv`;
  if (await saveCsv(`SELECT * FROM ${quoteId(engineName(t.name))}`, suggested)) {
    engine.markSaved(t.name);
    await refresh();
  }
}

export async function saveResult(): Promise<void> {
  const now = currentResult();
  if (!now || !stillValid(now.tab)) return;
  await saveCsv(
    sortedSql(now.result, now.tab.sorts[now.index]),
    `${now.tab.name.toLowerCase().replace(/\W+/g, "_")}_result.csv`,
  );
}

export async function saveResultAsTable(): Promise<void> {
  const now = currentResult();
  if (!now || !stillValid(now.tab)) return;
  const taken = get().tables.map((t) => t.name);
  const { choice, input } = await ask({
    title: "Save as table",
    text: "The complete result becomes a table you can query, join and save as a CSV.",
    choices: [{ id: "save", label: "Create table" }],
    input: {
      label: "Table name",
      value: `#${tableNameFor("result.csv", taken)}`,
      check: (v) =>
        !/^#?[A-Za-z_][A-Za-z0-9_]*$/.test(v)
          ? "Use letters, digits and _, starting with a letter or _. A # in front is optional."
          : whyNotInto(v, get().tables),
    },
  });
  if (!choice) return;
  const made = await exclusively((signal) =>
    engine.createTable(input, sortedSql(now.result, now.tab.sorts[now.index]), signal),
  );
  if (!made) return;
  await changed();
  // Adding a table changes nothing this result was read from, unless it replaced one.
  if (!taken.some((t) => sameTable(t, input))) patchTab(now.tab.id, { version });
  notify("info", `${made.name} created with ${rowCountText(made.rowCount, false)}.`);
}

export async function copyText(text: string, what: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    notify("info", `${what} copied.`);
  } catch {
    notify("error", "The browser did not allow copying. Click in the page and try again.");
  }
}

/* ------------------------------------------------------------ settings */

export function setOption<K extends keyof Options>(key: K, value: Options[K]): void {
  set((s) => ({ options: { ...s.options, [key]: value } }));
  void write("options", get().options);
  if (key === "keepHistory" && !value) clearHistory();
}
export function setDisplay(key: DisplayKey, value: string): void {
  applyDisplay(key, value);
  set((s) => ({ display: { ...s.display, [key]: value } }));
}
export const resetDisplay = (): void => DISPLAY_KEYS.forEach((k) => setDisplay(k, DISPLAY[k].fallback));

export const openDialog = (dialog: DialogName): void => set({ dialog });
export const unsaved = (): TableInfo[] => get().tables.filter((t) => t.origin === "derived" && !t.saved);

let leaving = false;
export const mayLeave = (): boolean => leaving || unsaved().length === 0;

/** Removes everything this app stored on the device, then starts it afresh. */
export async function clearEverything(): Promise<void> {
  const { choice } = await ask({
    title: "Clear everything?",
    text: "Query tabs, saved queries, history, options, display settings and the list of files are removed from this device, and every table is closed. Your files on disk are not touched.",
    choices: [{ id: "clear", label: "Clear everything", danger: true }],
  });
  if (!choice) return;
  clearTimeout(tabTimer);
  set({ restored: false });
  await clearWorkspace();
  resetDisplay();
  leaving = true;
  location.reload();
}
export function applyUpdate(): void {
  const names = unsaved().map((t) => t.name);
  if (names.length) {
    notify("info", `Save or drop ${names.join(", ")} first; the update reloads the page.`);
    return;
  }
  flushTabs();
  leaving = true;
  get().update?.postMessage({ type: "SKIP_WAITING" });
}
