import { useState } from "react";
import type { ColumnInfo, TableInfo } from "../engine/QueryEngine.ts";
import {
  addFiles,
  addTab,
  copyText,
  dropTable,
  forgetLast,
  loadSample,
  profileTable,
  reopenLast,
  run,
  saveTable,
  useApp,
} from "../state/store.ts";
import { written } from "../sql/names.ts";
import { insertText } from "./Editor.tsx";
import { Icon } from "./icons.tsx";
import { MenuButton } from "./Menu.tsx";

/** SELECT TOP 1000 with every column named, in a tab of its own, run at once. */
function preview(t: TableInfo): void {
  const columns = t.columns.map((c) => written(c.name)).join(",\n       ");
  const sql = `SELECT TOP 1000\n       ${columns}\nFROM ${written(t.name)};\n`;
  addTab(sql);
  useApp.setState({ drawer: false });
  void run(sql);
}

export function TableList() {
  const tables = useApp((s) => s.tables);
  const loading = useApp((s) => s.loading);
  const lastFiles = useApp((s) => s.lastFiles);
  const lastNames = [...new Set(lastFiles.map((x) => x.fileName))];
  const [filter, setFilter] = useState("");
  const f = filter.trim().toLowerCase();
  const matches = (t: TableInfo) =>
    !f || t.name.toLowerCase().includes(f) || t.columns.some((c) => c.name.toLowerCase().includes(f));
  const files = tables.filter((t) => t.origin === "file" && matches(t));
  const derived = tables.filter((t) => t.origin === "derived" && matches(t));
  return (
    <nav className="tables" aria-label="Tables">
      <header>
        <h2>Tables</h2>
        <button title="Add CSV or Excel files (Ctrl+O)" aria-keyshortcuts="Control+O" onClick={() => void addFiles()}>
          <Icon name="plus" /> Add files
        </button>
      </header>
      {tables.length > 4 && (
        <input
          type="search"
          className="filter"
          placeholder="Filter tables and columns…"
          aria-label="Filter tables and columns"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      )}
      <div className="table-scroll">
        {lastFiles.length > 0 && (
          <section className="last" aria-label="Last files">
            <p>
              {lastNames.length === 1
                ? `${lastNames[0]} was open last time.`
                : `${lastNames.length} files were open: ${lastNames.join(", ")}`}
            </p>
            <button className="primary" onClick={() => void reopenLast()}>
              Reopen last files
            </button>
            <button className="ghost" onClick={forgetLast}>
              Dismiss
            </button>
          </section>
        )}
        {tables.length === 0 && loading.length === 0 && lastFiles.length === 0 && (
          <section className="empty">
            <p>Each CSV file or Excel sheet you add becomes a table here.</p>
            <button className="link" onClick={() => void loadSample()}>
              Try it with sample data
            </button>
          </section>
        )}
        <Group title="Files" tables={files} open={!!f} />
        {loading.length > 0 && (
          <ul className="loading" aria-label="Loading">
            {[...new Set(loading)].map((name) => (
              <li key={name}>
                <span className="spinner" /> {name}
              </li>
            ))}
          </ul>
        )}
        <Group title="Made by queries" tables={derived} open={!!f} />
        {f && !files.length && !derived.length && <p className="none">No table or column matches.</p>}
      </div>
    </nav>
  );
}

function Group(props: { title: string; tables: readonly TableInfo[]; open: boolean }) {
  if (!props.tables.length) return null;
  return (
    <section>
      <h3>{props.title}</h3>
      <ul>
        {props.tables.map((t) => (
          <Table key={t.name} t={t} forceOpen={props.open} />
        ))}
      </ul>
    </section>
  );
}

function Table({ t, forceOpen }: { t: TableInfo; forceOpen: boolean }) {
  const [toggled, setToggled] = useState(false);
  const open = toggled || forceOpen;
  const unsaved = t.origin === "derived" && !t.saved;
  const noted = t.columns.some((c) => c.note?.startsWith("Read as"));
  return (
    <li className="table" data-table={t.name}>
      <div className="table-row">
        <button
          className="ghost name"
          aria-expanded={open}
          title={`${open ? "Hide" : "Show"} the columns of ${t.name}`}
          onClick={() => setToggled(!open)}
        >
          <Icon name="chevron" />
          <span className="label">{t.name}</span>
          {unsaved && (
            <span className="dirty" title="Not saved as a file yet">
              *<span className="visually-hidden"> not saved</span>
            </span>
          )}
          {noted && (
            <span className="note-dot" title="A date column was read by a rule you may want to check">
              !
            </span>
          )}
          <span className="count">{t.rowCount.toLocaleString("en-US")}</span>
        </button>
        {unsaved && (
          <button
            className="ghost"
            aria-label={`Save ${t.name} as CSV`}
            title="Save CSV"
            onClick={() => void saveTable(t)}
          >
            <Icon name="save" />
          </button>
        )}
        <MenuButton
          className="ghost"
          label={`Actions for ${t.name}`}
          title={`Actions for ${t.name}`}
          items={() => [
            { label: "Show the first 1,000 rows", run: () => preview(t) },
            { label: "Profile columns", run: () => profileTable(t) },
            { label: "Insert name in the query", run: () => insertText(written(t.name)) },
            {
              label: "Copy column names",
              run: () => void copyText(t.columns.map((c) => written(c.name)).join(", "), "Column names"),
            },
            null,
            ...(t.origin === "file"
              ? [{ label: "Import options and types…", run: () => useApp.setState({ importing: t.name }) }]
              : []),
            { label: "Save CSV…", run: () => void saveTable(t) },
            null,
            {
              label: t.origin === "file" ? "Remove from the app" : "Drop table",
              danger: true,
              run: () => void dropTable(t),
            },
          ]}
        >
          <Icon name="more" />
        </MenuButton>
      </div>
      {open && (
        <ul className="columns" aria-label={`Columns of ${t.name}`}>
          {t.columns.map((c) => (
            <Column key={c.name} c={c} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Column({ c }: { c: ColumnInfo }) {
  return (
    <li>
      <button
        className="ghost"
        title={`Insert ${c.name} in the query${c.note ? `. ${c.note}` : ""}`}
        onClick={() => insertText(written(c.name))}
      >
        <span className="label">{c.name}</span>
        <span className="type">{c.type}</span>
      </button>
      {c.note && <p className="note">{c.note}</p>}
    </li>
  );
}
