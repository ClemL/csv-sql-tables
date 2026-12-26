import { deleteQuery, openDialog, openQuery, saveQuery, useApp } from "../state/store.ts";
import { Dialog } from "./Dialog.tsx";

/** The queries kept by name, to open or delete. */
export function SavedQueries() {
  const queries = useApp((s) => s.queries);
  const close = () => openDialog(null);
  return (
    <Dialog title="Saved queries" onClose={close} className="side">
      <p className="hint">Kept on this device only. Query text can contain identifiers.</p>
      <div className="history-tools">
        <button onClick={() => void saveQuery()}>Save this query…</button>
      </div>
      <ol className="history">
        {queries.length === 0 && <li className="none">Queries you save are listed here and in the Examples menu.</li>}
        {queries.map((q) => (
          <li key={q.name}>
            <strong>{q.name}</strong>
            <pre>{q.sql.length > 400 ? `${q.sql.slice(0, 400)}…` : q.sql}</pre>
            <div>
              <span />
              <button aria-label={`Delete ${q.name}`} onClick={() => void deleteQuery(q.name)}>
                Delete
              </button>
              <button
                aria-label={`Open ${q.name}`}
                onClick={() => {
                  openQuery(q.sql, q.name);
                  close();
                }}
              >
                Open
              </button>
            </div>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
