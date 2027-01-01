import { toInList, toMarkdown, toTsv } from "../state/copyFormats.ts";
import { copyText, rowCountText, saveResult, saveResultAsTable, setPane, useApp } from "../state/store.ts";
import { showErrorPlace } from "./Editor.tsx";
import { Icon } from "./icons.tsx";
import { MenuButton } from "./Menu.tsx";
import { cutOut, ResultGrid } from "./ResultGrid.tsx";
import { useSelection } from "./selection.ts";

/** Copies the selection, or everything shown when nothing is selected. */
export function copyAs(format: "tsv" | "tsv-headers" | "markdown" | "in"): void {
  const s = useApp.getState();
  const tab = s.tabs.find((t) => t.id === s.activeTab);
  const set = typeof tab?.pane === "number" ? tab.outcome?.results[tab.pane]?.set : undefined;
  if (!set) return;
  const cut = cutOut(set, useSelection.getState().range);
  const what = `${rowCountText(cut.rows.length, false)}`;
  if (format === "markdown") void copyText(toMarkdown(cut.names, cut.rows, cut.numeric), `${what} as Markdown`);
  else if (format === "in") void copyText(toInList(cut.rows, cut.numeric.every(Boolean)), "IN list");
  else void copyText(toTsv(format === "tsv-headers" ? cut.names : null, cut.rows), what);
}

export function Results() {
  const tab = useApp((s) => s.tabs.find((t) => t.id === s.activeTab)!);
  const showTranslated = useApp((s) => s.options.showTranslated);
  const running = useApp((s) => s.running);
  const selected = useSelection((s) => s.range !== null);
  const outcome = tab.outcome;
  if (!outcome)
    return (
      <section className="results" aria-label="Results">
        <div className="placeholder">
          {running ? (
            <p role="status">Running…</p>
          ) : (
            <p>
              Results appear here. Run with <kbd>F5</kbd> or <kbd>Ctrl+Enter</kbd>; select part of the query to run only
              that part.
            </p>
          )}
        </div>
      </section>
    );
  const pane = tab.pane === "translated" && !showTranslated ? "messages" : tab.pane;
  const result = typeof pane === "number" ? outcome.results[pane] : undefined;
  const failed = outcome.status === "error";
  const warned = outcome.messages.filter((m) => m.kind === "warning").length;
  const notes = failed ? " (error)" : warned ? ` (${warned} ${warned === 1 ? "warning" : "warnings"})` : "";
  const pick = (id: typeof pane, label: string, className?: string) => (
    <button role="tab" aria-selected={pane === id} className={className} onClick={() => setPane(id)}>
      {label}
    </button>
  );
  const scope = selected ? "the selection" : "everything shown";
  return (
    <section className="results" aria-label="Results">
      <header className="result-bar">
        <div role="tablist" aria-label="Results and messages">
          {outcome.results.map((r, i) => (
            <span key={i} role="presentation">
              {pick(
                i,
                `${outcome.results.length > 1 ? `Result ${i + 1}` : "Result"} (${rowCountText(r.set.rows.length, r.set.truncated).replace(/ rows?$/, "")})`,
              )}
            </span>
          ))}
          {pick("messages", `Messages${notes}`, failed ? "failed" : warned ? "warned" : undefined)}
          {showTranslated && pick("translated", "Translated SQL")}
        </div>
        {result && (
          <div className="result-actions">
            <MenuButton
              label="Copy"
              title={`Copy ${scope}`}
              items={() => [
                { label: `Copy ${scope}`, hint: selected ? "Ctrl+C" : undefined, run: () => copyAs("tsv") },
                {
                  label: "With column names",
                  hint: selected ? "Ctrl+Shift+C" : undefined,
                  run: () => copyAs("tsv-headers"),
                },
                { label: "As Markdown", run: () => copyAs("markdown") },
                { label: "As an IN (…) list", run: () => copyAs("in") },
              ]}
            >
              <Icon name="copy" /> <span>Copy</span>
            </MenuButton>
            <button
              aria-label="Save as table"
              title="Make a table from the complete result"
              onClick={() => void saveResultAsTable()}
            >
              <Icon name="table" /> <span>Save as table</span>
            </button>
            <button
              aria-label="Save CSV"
              title="Save the complete result as a CSV file (Ctrl+S)"
              onClick={() => void saveResult()}
            >
              <Icon name="save" /> <span>Save CSV</span>
            </button>
          </div>
        )}
      </header>
      {result ? (
        <ResultGrid
          key={`${tab.id}-${pane}`}
          set={result.set}
          sort={tab.sorts[pane as number]}
          label={`Result ${(pane as number) + 1}`}
        />
      ) : pane === "translated" ? (
        <pre className="translated" tabIndex={0} aria-label="Translated SQL">
          {outcome.translated.join(";\n\n") || "Nothing was translated."}
        </pre>
      ) : (
        <ol className="messages" aria-label="Messages">
          {outcome.messages.length === 0 && <li>Nothing to run.</li>}
          {outcome.messages.map((m, i) => (
            <li key={i} className={m.kind}>
              {m.kind === "error" ? (
                <p role="alert">
                  {m.text}{" "}
                  <button className="link" onClick={showErrorPlace}>
                    Show in the query
                  </button>
                </p>
              ) : (
                <p>
                  {m.kind === "warning" && <strong>May differ from SQL Server: </strong>}
                  {m.text}
                </p>
              )}
              {m.kind !== "warning" && <pre>{m.sql.length > 600 ? `${m.sql.slice(0, 600)}…` : m.sql}</pre>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
