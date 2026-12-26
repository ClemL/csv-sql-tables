// The result as a grid: TanStack Table holds the columns and their widths, TanStack Virtual draws only the rows and
// columns in view. Cells are selected like a spreadsheet's, for copying and for the figures in the status bar.
import { getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ResultSet, SortBy } from "../engine/QueryEngine.ts";
import { toTsv } from "../state/copyFormats.ts";
import { rowHeight } from "../state/display.ts";
import { copyText, sortBy, useApp } from "../state/store.ts";
import { useSelection, type Range } from "./selection.ts";

type Row = readonly (string | null)[];
const INDEX_WIDTH = 56;
export const isNumeric = (type: string): boolean => type === "bigint" || type === "decimal";

/** A width that fits the name and the first rows, within reason. */
function widthOf(set: ResultSet, i: number, scale: number): number {
  let longest = set.columns[i]!.name.length + 3;
  for (const r of set.rows.slice(0, 100)) longest = Math.max(longest, Math.min(r[i]?.length ?? 4, 60));
  return Math.round(Math.max(70, Math.min(longest * 7.8 + 20, 420)) * scale);
}

/** A decimal without the zeros its type pads it with, for reading; copies and exports keep the value as it is. */
const shown = (v: string, sqlType: string | undefined) =>
  sqlType?.startsWith("DECIMAL") && v.includes(".") ? v.replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1") : v;

export function ResultGrid({ set, sort, label }: { set: ResultSet; sort: SortBy | undefined; label: string }) {
  const display = useApp((s) => s.display);
  const scale = Number(display.textSize) / 100;
  const height = rowHeight(display);
  const scroller = useRef<HTMLDivElement>(null);
  const range = useSelection((s) => s.range);
  const select = useSelection((s) => s.select);
  const dragging = useRef(false);
  const [focused, setFocused] = useState(false);

  const columns = useMemo(
    () =>
      set.columns.map((c, i): ColumnDef<Row> => ({
        id: `c${i}`,
        header: c.name,
        accessorFn: (r) => r[i],
        size: widthOf(set, i, scale),
        minSize: 40,
      })),
    // Widths follow the first rows of a new result, not every sort of it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [set.columns, scale],
  );
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable<Row>({
    data: set.rows as Row[],
    columns,
    getCoreRowModel: getCoreRowModel(),
    columnResizeMode: "onChange",
  });
  const headers = table.getFlatHeaders();
  const sizing = table.getState().columnSizing;
  const rows = useVirtualizer({
    count: set.rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => height,
    overscan: 12,
    scrollPaddingStart: height + 6,
  });
  const cols = useVirtualizer({
    horizontal: true,
    count: set.columns.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => headers[i]!.getSize(),
    overscan: 3,
    paddingStart: INDEX_WIDTH,
    scrollPaddingStart: INDEX_WIDTH,
  });
  useEffect(() => cols.measure(), [cols, sizing, columns]);
  useEffect(() => rows.measure(), [rows, height]);
  useEffect(() => {
    select(null);
    scroller.current?.scrollTo({ top: 0 });
  }, [set, select]);
  useEffect(() => {
    const up = () => (dragging.current = false);
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, []);

  const lastRow = set.rows.length - 1;
  const lastCol = set.columns.length - 1;
  const at = (e: React.PointerEvent | React.MouseEvent): { row: number; col: number } | null => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>("[data-row]");
    return cell && { row: Number(cell.dataset.row), col: Number(cell.dataset.col ?? -1) };
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (lastRow < 0) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === "a") {
      e.preventDefault();
      select({ from: { row: 0, col: 0 }, to: { row: lastRow, col: lastCol } });
      return;
    }
    if (ctrl && e.key.toLowerCase() === "c" && range) {
      e.preventDefault();
      e.stopPropagation();
      const cut = cutOut(set, range);
      void copyText(toTsv(e.shiftKey ? cut.names : null, cut.rows), "Selection");
      return;
    }
    const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 300) / height) - 2);
    const steps: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      PageUp: [-page, 0],
      PageDown: [page, 0],
      Home: [ctrl ? -lastRow : 0, -lastCol],
      End: [ctrl ? lastRow : 0, lastCol],
    };
    const step = steps[e.key];
    if (!step) return;
    e.preventDefault();
    const jump = ctrl && e.key.startsWith("Arrow") ? 1e9 : 1;
    const from = range?.to ?? { row: 0, col: 0 };
    const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max));
    const to = range
      ? { row: clamp(from.row + step[0] * jump, lastRow), col: clamp(from.col + step[1] * jump, lastCol) }
      : from;
    select({ from: e.shiftKey && range ? range.from : to, to });
    rows.scrollToIndex(to.row);
    cols.scrollToIndex(to.col);
  };

  const box = range && normal(range);
  const visible = cols.getVirtualItems();
  return (
    <div
      ref={scroller}
      className="grid"
      role="grid"
      aria-label={label}
      aria-rowcount={set.rows.length + 1}
      aria-colcount={set.columns.length}
      aria-multiselectable="true"
      aria-activedescendant={focused && range ? `cell-${range.to.row}-${range.to.col}` : undefined}
      tabIndex={0}
      data-testid="grid"
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        const hit = at(e);
        // A finger scrolls; a tap selects, in onClick.
        if (!hit || e.button !== 0 || e.pointerType === "touch") return;
        dragging.current = true;
        if (hit.col < 0) select({ from: { row: hit.row, col: 0 }, to: { row: hit.row, col: lastCol } });
        else select({ from: e.shiftKey && range ? range.from : hit, to: hit });
      }}
      onPointerMove={(e) => {
        if (!dragging.current || !range) return;
        const hit = at(e);
        if (hit) select({ from: range.from, to: { row: hit.row, col: hit.col < 0 ? range.to.col : hit.col } });
      }}
      onClick={(e) => {
        const hit = at(e);
        if (hit && (e.nativeEvent as PointerEvent).pointerType === "touch") {
          if (hit.col < 0) select({ from: { row: hit.row, col: 0 }, to: { row: hit.row, col: lastCol } });
          else select({ from: hit, to: hit });
        }
      }}
    >
      <div style={{ width: cols.getTotalSize(), height: rows.getTotalSize() + height + 6 }} role="presentation">
        <div className="grid-head" role="row" aria-rowindex={1} style={{ height: height + 6 }}>
          <div className="corner" style={{ width: INDEX_WIDTH }} role="presentation">
            #
          </div>
          {visible.map((v) => {
            const h = headers[v.index]!;
            const c = set.columns[v.index]!;
            const dir = sort?.column === v.index ? (sort.descending ? "descending" : "ascending") : "none";
            return (
              <div
                key={v.key}
                role="columnheader"
                aria-colindex={v.index + 1}
                aria-sort={dir}
                className={isNumeric(c.type) ? "head number" : "head"}
                style={{ transform: `translateX(${v.start}px)`, width: v.size }}
              >
                <button
                  className="ghost"
                  title={`${c.name}: ${c.sqlType?.toLowerCase() ?? c.type}. Sort the complete result.`}
                  onClick={() => void sortBy(v.index)}
                >
                  <span>{c.name}</span>
                  {dir !== "none" && <span aria-hidden="true">{dir === "ascending" ? "▲" : "▼"}</span>}
                </button>
                <span
                  className="resize"
                  aria-hidden="true"
                  onMouseDown={h.getResizeHandler()}
                  onTouchStart={h.getResizeHandler()}
                  onDoubleClick={() => h.column.resetSize()}
                />
              </div>
            );
          })}
        </div>
        {rows.getVirtualItems().map((r) => {
          const row = set.rows[r.index]!;
          const inRow = box !== null && r.index >= box.top && r.index <= box.bottom;
          return (
            <div
              key={r.key}
              role="row"
              aria-rowindex={r.index + 2}
              className={r.index % 2 ? "row odd" : "row"}
              style={{ height, transform: `translateY(${r.start + height + 6}px)` }}
            >
              <div className="index" role="rowheader" data-row={r.index} style={{ width: INDEX_WIDTH }}>
                {(r.index + 1).toLocaleString("en-US")}
              </div>
              {visible.map((v) => {
                const c = set.columns[v.index]!;
                const value = row[v.index] ?? null;
                const selected = inRow && v.index >= box.left && v.index <= box.right;
                return (
                  <div
                    key={v.key}
                    id={`cell-${r.index}-${v.index}`}
                    role="gridcell"
                    aria-colindex={v.index + 1}
                    aria-selected={selected}
                    data-row={r.index}
                    data-col={v.index}
                    title={value !== null && value.length > 30 ? value.slice(0, 2000) : undefined}
                    className={`cell${isNumeric(c.type) ? " number" : ""}${value === null ? " null" : ""}`}
                    style={{ transform: `translateX(${v.start}px)`, width: v.size }}
                  >
                    {value === null ? "NULL" : shown(value, c.sqlType).slice(0, 500)}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export const normal = (r: Range) => ({
  top: Math.min(r.from.row, r.to.row),
  bottom: Math.max(r.from.row, r.to.row),
  left: Math.min(r.from.col, r.to.col),
  right: Math.max(r.from.col, r.to.col),
});

/** The selected block, or everything shown when nothing is selected. */
export function cutOut(set: ResultSet, range: Range | null) {
  const b = range ? normal(range) : { top: 0, bottom: set.rows.length - 1, left: 0, right: set.columns.length - 1 };
  const columns = set.columns.slice(b.left, b.right + 1);
  return {
    names: columns.map((c) => c.name),
    numeric: columns.map((c) => isNumeric(c.type)),
    rows: set.rows.slice(b.top, b.bottom + 1).map((r) => r.slice(b.left, b.right + 1)),
  };
}
