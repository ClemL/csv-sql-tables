import { useState } from "react";
import { addTab, clearHistory, copyText, openDialog, setOption, useApp } from "../state/store.ts";
import { Dialog } from "./Dialog.tsx";

const when = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });
const STATUS = { ok: "", error: "Failed", cancelled: "Cancelled" } as const;

export function HistoryPanel() {
  const history = useApp((s) => s.history);
  const keep = useApp((s) => s.options.keepHistory);
  const [filter, setFilter] = useState("");
  const f = filter.trim().toLowerCase();
  const shown = f ? history.filter((h) => h.sql.toLowerCase().includes(f)) : history;
  const close = () => openDialog(null);
  return (
    <Dialog title="History" onClose={close} className="side">
      <label className="check">
        <input type="checkbox" checked={keep} onChange={(e) => setOption("keepHistory", e.target.checked)} />
        Keep the last 200 queries on this device
      </label>
      <p className="hint">Query text can contain identifiers. Switching this off deletes the list.</p>
      {history.length > 0 && (
        <div className="history-tools">
          <input
            type="search"
            aria-label="Filter history"
            placeholder="Filter queries…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <button onClick={clearHistory}>Clear</button>
        </div>
      )}
      <ol className="history">
        {shown.length === 0 && (
          <li className="none">
            {history.length ? "No query matches." : keep ? "Queries you run are listed here." : "History is off."}
          </li>
        )}
        {shown.map((h) => (
          <li key={h.id}>
            <pre>{h.sql.length > 400 ? `${h.sql.slice(0, 400)}…` : h.sql}</pre>
            <div>
              <span className={h.status}>
                {[STATUS[h.status], h.rows, `${h.elapsedMs.toLocaleString("en-US")} ms`, when.format(h.at)]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <button onClick={() => void copyText(h.sql, "Query")}>Copy</button>
              <button
                onClick={() => {
                  addTab(h.sql);
                  close();
                }}
              >
                Open in a tab
              </button>
            </div>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
