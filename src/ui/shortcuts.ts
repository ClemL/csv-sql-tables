// Every action once: the palette lists them, the page-wide keys run them, the Keyboard shortcuts dialog shows their
// keys. The keys come from the standard the owner's apps share (hotkeys.ts) wherever it has one for the job.
import {
  addFiles,
  addTab,
  cancel,
  clearEverything,
  closeTab,
  loadSample,
  openDialog,
  openQuery,
  profileTable,
  resetDisplay,
  restartEngine,
  saveQuery,
  saveResult,
  saveResultAsTable,
  saveTable,
  setDisplay,
  setOption,
  useApp,
} from "../state/store.ts";
import { EXAMPLES } from "../state/sample.ts";
import { DISPLAY, DISPLAY_KEYS } from "../state/display.ts";
import type { Command } from "./commands.ts";
import { written } from "../sql/names.ts";
import { focusEditor, insertText, runEditor, toggleEditorComment } from "./Editor.tsx";
import { allKeysLabel, listenForHotkeys, STANDARD, type Binding } from "./hotkeys.ts";
import { copyAs } from "./Results.tsx";

const KEYS = [
  { action: "run", keys: ["F5", "Ctrl+Enter"] },
  { action: "cancel", keys: ["Shift+F5"] },
  { action: "palette", ...STANDARD.palette },
  { action: "help", ...STANDARD.help },
  { action: "open", ...STANDARD.open },
  { action: "save", keys: STANDARD.save.keys },
  { action: "history", keys: ["Alt+H"] },
  { action: "newTab", keys: ["Alt+N"] },
  { action: "closeTab", keys: ["Alt+W"] },
  { action: "editor", keys: ["Alt+Q"] },
] as const satisfies readonly Binding[];
type Action = (typeof KEYS)[number]["action"];

const RUN: Record<Action, () => void> = {
  run: runEditor,
  cancel,
  palette: () => openDialog("palette"),
  help: () => openDialog("shortcuts"),
  open: () => void addFiles(),
  save: () => void saveResult(),
  history: () => openDialog("history"),
  newTab: () => addTab(),
  closeTab: () => void closeTab(useApp.getState().activeTab),
  editor: focusEditor,
};
export const listen = (): (() => void) =>
  listenForHotkeys<Action>(
    () => KEYS,
    (action) => RUN[action](),
  );

const keyOf = (action: Action) => ({ hotkey: allKeysLabel(KEYS.find((k) => k.action === action)!.keys) });

/** Starting points for common queries, over the tables that are loaded. */
function templates(): [string, string][] {
  const [a, b] = useApp.getState().tables;
  const t = written(a?.name ?? "claims");
  const u = written(b?.name ?? "drugs");
  const c = written(a?.columns[0]?.name ?? "NDC");
  return [
    ["Count rows by a column", `SELECT ${c}, COUNT(*) AS n\nFROM ${t}\nGROUP BY ${c}\nORDER BY n DESC;\n`],
    ["Join two tables", `SELECT TOP 100 *\nFROM ${t} a\nLEFT JOIN ${u} b ON b.${c} = a.${c};\n`],
    [
      "Rows without a match in another table",
      `SELECT a.*\nFROM ${t} a\nWHERE NOT EXISTS (SELECT 1 FROM ${u} b WHERE b.${c} = a.${c});\n`,
    ],
    ["Find duplicates", `SELECT ${c}, COUNT(*) AS n\nFROM ${t}\nGROUP BY ${c}\nHAVING COUNT(*) > 1;\n`],
    [
      "Keep one row for each value",
      `SELECT *\nINTO #unique\nFROM (\n  SELECT *, ROW_NUMBER() OVER (PARTITION BY ${c} ORDER BY ${c}) AS rn\n  FROM ${t}\n) x\nWHERE rn = 1;\n`,
    ],
  ];
}

export function commands(): Command[] {
  const s = useApp.getState();
  const tab = s.tabs.find((t) => t.id === s.activeTab);
  const result = typeof tab?.pane === "number" && tab.outcome?.results[tab.pane] !== undefined;
  return [
    {
      id: "run",
      group: "Query",
      label: "Run the query or the selection",
      ...keyOf("run"),
      disabled: !!s.running,
      run: RUN.run,
    },
    {
      id: "cancel",
      group: "Query",
      label: "Cancel the running query",
      ...keyOf("cancel"),
      disabled: !s.running,
      run: cancel,
    },
    { id: "new-tab", group: "Query", label: "New query tab", ...keyOf("newTab"), run: RUN.newTab },
    { id: "close-tab", group: "Query", label: "Close this query tab", ...keyOf("closeTab"), run: RUN.closeTab },
    { id: "editor", group: "Query", label: "Go to the query editor", ...keyOf("editor"), run: RUN.editor },
    { id: "comment", group: "Query", label: "Comment or uncomment lines", hotkey: "Ctrl+/", run: toggleEditorComment },
    { id: "history", group: "Query", label: "History", ...keyOf("history"), run: RUN.history },
    {
      id: "save-query",
      group: "Query",
      label: "Save this query",
      disabled: !tab?.sql.trim(),
      run: () => void saveQuery(),
    },
    { id: "saved-queries", group: "Query", label: "Saved queries", run: () => openDialog("queries") },
    ...s.queries.map((q) => ({
      id: `query-${q.name}`,
      group: "Saved query",
      label: q.name,
      run: () => openQuery(q.sql, q.name),
    })),
    ...templates().map(([label, sql], i) => ({
      id: `template-${i}`,
      group: "Insert",
      label,
      run: () => insertText(sql),
    })),
    { id: "open", group: "Files", label: "Add CSV or Excel files", ...keyOf("open"), run: RUN.open },
    { id: "sample", group: "Files", label: "Load the sample data", run: () => void loadSample() },
    ...EXAMPLES.map(({ label, sql }, i) => ({
      id: `example-${i}`,
      group: "Example",
      label,
      run: () => void loadSample(sql),
    })),
    {
      id: "save",
      group: "Result",
      label: "Save the result as CSV",
      ...keyOf("save"),
      disabled: !result,
      run: RUN.save,
    },
    {
      id: "save-table",
      group: "Result",
      label: "Save the result as a table",
      disabled: !result,
      run: () => void saveResultAsTable(),
    },
    {
      id: "copy",
      group: "Result",
      label: "Copy the selection",
      hotkey: "Ctrl+C",
      disabled: !result,
      run: () => copyAs("tsv"),
    },
    {
      id: "copy-headers",
      group: "Result",
      label: "Copy with column names",
      hotkey: "Ctrl+Shift+C",
      disabled: !result,
      run: () => copyAs("tsv-headers"),
    },
    { id: "copy-md", group: "Result", label: "Copy as Markdown", disabled: !result, run: () => copyAs("markdown") },
    { id: "copy-in", group: "Result", label: "Copy as an IN (…) list", disabled: !result, run: () => copyAs("in") },
    ...s.tables.map((t) => ({
      id: `profile-${t.name}`,
      group: "Table",
      label: `Profile the columns of ${t.name}`,
      run: () => profileTable(t),
    })),
    ...s.tables.map((t) => ({
      id: `save-${t.name}`,
      group: "Table",
      label: `Save ${t.name} as CSV`,
      run: () => void saveTable(t),
    })),
    ...s.tables
      .filter((t) => t.origin === "file")
      .map((t) => ({
        id: `import-${t.name}`,
        group: "Table",
        label: `Import options and types of ${t.name}`,
        run: () => useApp.setState({ importing: t.name }),
      })),
    {
      id: "translated",
      group: "View",
      label: s.options.showTranslated ? "Hide translated SQL" : "Show translated SQL",
      run: () => setOption("showTranslated", !s.options.showTranslated),
    },
    { id: "display", group: "View", label: "Display settings", run: () => openDialog("display") },
    ...DISPLAY_KEYS.flatMap((key) =>
      DISPLAY[key].choices.map((c) => ({
        id: `${key}-${c.id}`,
        group: DISPLAY[key].label,
        label: c.label,
        run: () => setDisplay(key, c.id),
      })),
    ),
    { id: "display-reset", group: "View", label: "Reset display settings", run: resetDisplay },
    { id: "shortcuts", group: "Help", label: "Keyboard shortcuts", ...keyOf("help"), run: RUN.help },
    { id: "help", group: "Help", label: "T-SQL here, and your data", run: () => openDialog("help") },
    { id: "changelog", group: "Help", label: "Changelog", run: () => openDialog("changelog") },
    { id: "palette", group: "Help", label: "Command palette", ...keyOf("palette"), run: RUN.palette },
    {
      id: "restart",
      group: "Engine",
      label: "Restart engine and load the files again",
      run: () => void restartEngine(),
    },
    { id: "clear", group: "Data", label: "Clear everything stored on this device", run: () => void clearEverything() },
  ];
}
