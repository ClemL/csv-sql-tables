import { useEffect, useState } from "react";
import {
  addTab,
  applyUpdate,
  cancel,
  closeTab,
  dismiss,
  importFiles,
  loadSample,
  openDialog,
  openQuery,
  restartEngine,
  saveQuery,
  selectTab,
  setOption,
  useApp,
} from "./state/store.ts";
import { EXAMPLES } from "./state/sample.ts";
import { useBackToClose } from "./ui/back-to-close.ts";
import { ChangelogDialog } from "./ui/ChangelogDialog.tsx";
import { CommandPalette, PaletteButton } from "./ui/CommandPalette.tsx";
import { DisplayDialog } from "./ui/DisplayDialog.tsx";
import { Editor, runEditor } from "./ui/Editor.tsx";
import { HelpDialog } from "./ui/HelpDialog.tsx";
import { HistoryPanel } from "./ui/HistoryPanel.tsx";
import { Icon } from "./ui/icons.tsx";
import { ImportDialog } from "./ui/ImportDialog.tsx";
import { MenuButton } from "./ui/Menu.tsx";
import { QuestionDialog } from "./ui/QuestionDialog.tsx";
import { Results } from "./ui/Results.tsx";
import { SavedQueries } from "./ui/SavedQueries.tsx";
import { commands, listen } from "./ui/shortcuts.ts";
import { ShortcutsDialog } from "./ui/ShortcutsDialog.tsx";
import { savedShare, Splitter } from "./ui/Splitter.tsx";
import { StatusBar } from "./ui/StatusBar.tsx";
import { TableList } from "./ui/TableList.tsx";
import { droppedFiles } from "./workspace/fileAccess.ts";

export function App() {
  const drawer = useApp((s) => s.drawer);
  const [share, setShare] = useState(savedShare);
  useEffect(listen, []);
  return (
    <div className="app">
      <a
        className="skip-link"
        href="#query"
        onClick={() => document.querySelector<HTMLElement>(".cm-content")?.focus()}
      >
        Skip to content
      </a>
      <Header />
      <Banners />
      <div className={drawer ? "body drawer-open" : "body"}>
        <TableList />
        {drawer && <Scrim />}
        <main
          id="query"
          style={{ gridTemplateRows: `auto auto minmax(80px, ${share}fr) auto minmax(100px, ${100 - share}fr)` }}
        >
          <Tabs />
          <RunBar />
          <Editor />
          <Splitter share={share} onChange={setShare} />
          <Results />
        </main>
      </div>
      <StatusBar />
      <DropZone />
      <Dialogs />
      <Notices />
    </div>
  );
}

function Scrim() {
  const close = () => useApp.setState({ drawer: false });
  useBackToClose(true, close);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return <div className="scrim" onClick={close} />;
}

/** The ⋯ menu: what the bar has no room for. The ids are the palette's commands; null is a line. */
const MORE = ["open", "save", "save-query", null, "translated", "restart", null, "changelog", "shortcuts", "clear"];
const moreItems = () => {
  const all = commands();
  return MORE.map((id) => {
    const c = all.find((x) => x.id === id);
    return c ? { label: c.label, hint: c.hotkey, disabled: c.disabled, danger: id === "clear", run: c.run } : null;
  });
};

function Header() {
  const drawer = useApp((s) => s.drawer);
  const count = useApp((s) => s.tables.length);
  return (
    <header className="toolbar">
      <button
        className="drawer-button"
        aria-expanded={drawer}
        title="Show the tables"
        onClick={() => useApp.setState({ drawer: !drawer })}
      >
        <Icon name="menu" /> Tables{count > 0 && ` (${count})`}
      </button>
      <h1 className="title">
        Select<span>Into</span>
      </h1>
      <PaletteButton onOpen={() => openDialog("palette")} />
      <span className="spacer" />
      <button
        aria-label="History"
        title="Queries you ran (Alt+H)"
        aria-keyshortcuts="Alt+H"
        onClick={() => openDialog("history")}
      >
        <Icon name="history" /> <span className="wide-only">History</span>
      </button>
      <button
        aria-label="Help"
        title="Supported T-SQL, differences from SQL Server, and privacy"
        onClick={() => openDialog("help")}
      >
        <Icon name="help" />
      </button>
      <MenuButton label="More actions" title="Save, restart the engine, the changelog and more" items={moreItems}>
        ⋯
      </MenuButton>
      <button
        aria-label="Display settings"
        aria-haspopup="dialog"
        title="Theme, header, density, text size, button size, install as an app, this screen and the keyboard shortcuts"
        onClick={() => openDialog("display")}
      >
        <Icon name="gear" />
      </button>
    </header>
  );
}

function Banners() {
  const engine = useApp((s) => s.engine);
  const error = useApp((s) => s.engineError);
  const update = useApp((s) => s.update);
  const stuck = useApp((s) => s.running?.stuck ?? false);
  return (
    <>
      {engine === "failed" && (
        <div className="banner error" role="alert">
          The query engine did not start: {error} <button onClick={() => void restartEngine()}>Restart engine</button>
        </div>
      )}
      {stuck && (
        <div className="banner" role="alert">
          The query did not stop. Restarting the engine loads your files again; tables made by queries are lost.{" "}
          <button onClick={() => void restartEngine()}>Restart engine</button>
        </div>
      )}
      {update && (
        <div className="banner" role="status">
          A new version is ready. <button onClick={applyUpdate}>Reload to update</button>
        </div>
      )}
    </>
  );
}

function Tabs() {
  const tabs = useApp((s) => s.tabs);
  const current = useApp((s) => s.activeTab);
  return (
    <div className="tabs">
      <div role="tablist" aria-label="Queries">
        {tabs.map((t) => (
          <span key={t.id} className={t.id === current ? "tab current" : "tab"} role="presentation">
            <button
              role="tab"
              aria-selected={t.id === current}
              onClick={() => selectTab(t.id)}
              onAuxClick={(e) => e.button === 1 && void closeTab(t.id)}
            >
              {t.name}
            </button>
            <button
              className="ghost close"
              aria-label={`Close ${t.name}`}
              title="Close (Alt+W)"
              onClick={() => void closeTab(t.id)}
            >
              <Icon name="close" />
            </button>
          </span>
        ))}
      </div>
      <button className="ghost" aria-label="New query tab" title="New query tab (Alt+N)" onClick={() => addTab()}>
        <Icon name="plus" />
      </button>
    </div>
  );
}

function RunBar() {
  const running = useApp((s) => s.running !== null);
  const engine = useApp((s) => s.engine);
  const translated = useApp((s) => s.options.showTranslated);
  const items = () => {
    const { queries } = useApp.getState();
    return [
      ...queries.map((q) => ({ label: q.name, run: () => openQuery(q.sql, q.name) })),
      ...(queries.length ? [null] : []),
      ...EXAMPLES.map(({ label, sql }) => ({ label, run: () => void loadSample(sql) })),
      null,
      { label: "Save this query…", run: () => void saveQuery() },
      { label: "Saved queries…", run: () => openDialog("queries") },
    ];
  };
  return (
    <div className="runbar">
      {running ? (
        <button className="danger" title="Cancel the running query (Shift+F5)" onClick={cancel}>
          <Icon name="stop" /> Cancel
        </button>
      ) : (
        <button
          className="primary"
          title="Run the query, or only the selected part (F5 or Ctrl+Enter)"
          aria-keyshortcuts="F5 Control+Enter"
          disabled={engine === "failed"}
          onClick={runEditor}
        >
          <Icon name="play" /> Run <kbd>F5</kbd>
        </button>
      )}
      <MenuButton label="Examples" title="Your saved queries, and examples over sample data about Boston" items={items}>
        Examples
      </MenuButton>
      <label className="check" title="Show the SQL the engine received, to diagnose an odd result">
        <input type="checkbox" checked={translated} onChange={(e) => setOption("showTranslated", e.target.checked)} />
        Show translated SQL
      </label>
    </div>
  );
}

function DropZone() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0;
    const files = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const enter = (e: DragEvent) => {
      if (files(e)) setOver(++depth > 0);
    };
    const leave = (e: DragEvent) => {
      if (files(e)) setOver((depth = Math.max(0, depth - 1)) > 0);
    };
    const move = (e: DragEvent) => {
      if (files(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      // The editor would otherwise insert the file's text.
      e.stopPropagation();
      setOver((depth = 0) > 0);
      void droppedFiles(e.dataTransfer!).then((f) => importFiles(f));
    };
    const on = [
      ["dragenter", enter],
      ["dragleave", leave],
      ["dragover", move],
      ["drop", drop],
    ] as const;
    for (const [type, fn] of on) window.addEventListener(type, fn, true);
    return () => {
      for (const [type, fn] of on) window.removeEventListener(type, fn, true);
    };
  }, []);
  return over ? <div className="dropzone">Drop CSV or Excel files to load them as tables</div> : null;
}

function Dialogs() {
  const dialog = useApp((s) => s.dialog);
  const close = () => openDialog(null);
  return (
    <>
      {dialog === "palette" && <Palette onClose={close} />}
      {dialog === "display" && <DisplayDialog />}
      {dialog === "shortcuts" && <ShortcutsDialog />}
      {dialog === "help" && <HelpDialog />}
      {dialog === "changelog" && <ChangelogDialog />}
      {dialog === "history" && <HistoryPanel />}
      {dialog === "queries" && <SavedQueries />}
      <ImportDialog />
      <QuestionDialog />
    </>
  );
}

function Palette({ onClose }: { onClose: () => void }) {
  useBackToClose(true, onClose);
  const [list] = useState(commands);
  return <CommandPalette commands={list} onClose={onClose} />;
}

function Notices() {
  const notices = useApp((s) => s.notices);
  return (
    <div className="notices" role="region" aria-label="Notices" aria-live="polite">
      {notices.map((n) => (
        <div key={n.id} className={`notice ${n.kind}`} role={n.kind === "error" ? "alert" : undefined}>
          <span>{n.text}</span>
          <button className="ghost" aria-label="Dismiss" onClick={() => dismiss(n.id)}>
            <Icon name="close" />
          </button>
        </div>
      ))}
    </div>
  );
}
