import { useMemo } from "react";
import { statsOf } from "../state/copyFormats.ts";
import { rowCountText, useApp } from "../state/store.ts";
import { VersionButton } from "./ChangelogDialog.tsx";
import { cutOut } from "./ResultGrid.tsx";
import { useSelection } from "./selection.ts";

const time = (ms: number) => (ms < 1000 ? `${Math.max(1, Math.round(ms))} ms` : `${(ms / 1000).toFixed(1)} s`);
const grouped = (n: string) => n.replace(/^-?\d+/, (whole) => whole.replace(/\B(?=(\d{3})+$)/g, ","));

export function StatusBar() {
  const engine = useApp((s) => s.engine);
  const running = useApp((s) => s.running);
  const tab = useApp((s) => s.tabs.find((t) => t.id === s.activeTab)!);
  const range = useSelection((s) => s.range);
  const result = typeof tab.pane === "number" ? tab.outcome?.results[tab.pane] : undefined;
  const stats = useMemo(() => {
    if (!result || !range || (range.from.row === range.to.row && range.from.col === range.to.col)) return null;
    const cut = cutOut(result.set, range);
    return statsOf(cut.rows, cut.numeric.every(Boolean));
  }, [result, range]);
  return (
    <footer className="statusbar">
      <span role="status">
        {engine === "starting"
          ? "Starting the query engine…"
          : engine === "failed"
            ? "The query engine did not start."
            : running
              ? "Running…"
              : result
                ? rowCountText(result.set.rows.length, result.set.truncated)
                : "Ready"}
      </span>
      {result && !running && <span title="Time in the engine">{time(result.set.elapsedMs)}</span>}
      {result?.set.truncated && <span>The grid shows the first 10,000; exports contain all.</span>}
      {stats && (
        <span className="stats" data-testid="stats">
          <span>Count {grouped(String(stats.nonNull))}</span>
          <span>Distinct {grouped(String(stats.distinct))}</span>
          {stats.sum !== undefined && (
            <>
              <span>Sum {grouped(stats.sum)}</span>
              <span>Average {grouped(stats.average!)}</span>
              <span>Min {grouped(stats.min!)}</span>
              <span>Max {grouped(stats.max!)}</span>
            </>
          )}
        </span>
      )}
      <span
        className="local"
        title="No server, no analytics. The browser blocks this page from contacting any other site."
      >
        Files stay on this device
      </span>
      <VersionButton />
    </footer>
  );
}
