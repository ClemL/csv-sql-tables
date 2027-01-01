import { useEffect, useState } from "react";
import {
  sameTable,
  type ColumnType,
  type Delimiter,
  type Encoding,
  type ImportOptions,
  type TableInfo,
  type TypeCheck,
} from "../engine/QueryEngine.ts";
import { checkType, reimport, sourceOf, useApp } from "../state/store.ts";
import { sheetsOf } from "../workspace/workbooks.ts";
import { Dialog } from "./Dialog.tsx";

const DELIMITERS: readonly [Delimiter, string][] = [
  [",", "Comma"],
  ["\t", "Tab"],
  ["|", "Pipe"],
  [";", "Semicolon"],
];
const TYPES: readonly ColumnType[] = ["text", "bigint", "decimal", "date", "timestamp"];
const close = () => useApp.setState({ importing: null });

export function ImportDialog() {
  const table = useApp((s) => (s.importing === null ? undefined : s.tables.find((t) => t.name === s.importing)));
  return table ? <Options key={table.name} table={table} /> : null;
}

/** How a file was read, and what to change. Applying reads the file again. */
function Options({ table }: { table: TableInfo }) {
  const source = sourceOf(table.name)!.file;
  const [options, setOptions] = useState<ImportOptions>(table.imported!);
  const [busy, setBusy] = useState(false);
  const tables = useApp((s) => s.tables);
  const change = (patch: Partial<ImportOptions>) => setOptions((o) => ({ ...o, ...patch }));
  // Column names and types come from the file as it is loaded now; another layout has other columns.
  const sameLayout =
    options.delimiter === table.imported!.delimiter &&
    options.hasHeader === table.imported!.hasHeader &&
    options.firstRow === table.imported!.firstRow;
  const [rows, setRows] = useState<{ top: number; last: number } | null>(null);
  useEffect(() => {
    if (options.sheet === undefined) return;
    void sheetsOf(source).then((all) => {
      const s = all.find((x) => x.name === options.sheet);
      if (s) setRows({ top: s.top, last: s.top + s.starts.length - 1 });
    });
  }, [source, options.sheet]);
  const firstRow = options.firstRow ?? rows?.top;
  const rowError =
    rows && !(Number.isInteger(firstRow) && firstRow! >= rows.top && firstRow! <= rows.last)
      ? `The first row is between ${rows.top} and ${rows.last}.`
      : null;
  const nameError = !/^[A-Za-z_][A-Za-z0-9_]*$/.test(options.tableName)
    ? "Use letters, digits and _, starting with a letter or _."
    : tables.some((t) => t !== table && sameTable(t.name, options.tableName))
      ? "Another table has this name."
      : null;
  const apply = async () => {
    setBusy(true);
    const { typeOverrides, ...rest } = options;
    close();
    await reimport(table, sameLayout && typeOverrides ? { ...rest, typeOverrides } : rest);
  };
  return (
    <Dialog
      title={`Import options: ${source.name}${options.sheet === undefined ? "" : `, ${options.sheet}`}`}
      onClose={close}
      className="wide"
    >
      <div className="fields">
        <label>
          <span>Table name</span>
          <input
            value={options.tableName}
            aria-invalid={nameError !== null}
            aria-describedby={nameError ? "name-error" : undefined}
            onChange={(e) => change({ tableName: e.target.value })}
          />
        </label>
        {options.sheet !== undefined ? (
          <label>
            <span>Table starts at row</span>
            <input
              type="number"
              min={rows?.top}
              max={rows?.last}
              value={Number.isNaN(firstRow) ? "" : (firstRow ?? "")}
              aria-invalid={rowError !== null}
              aria-describedby={rowError ? "row-error" : undefined}
              onChange={(e) => change({ firstRow: e.target.valueAsNumber })}
            />
          </label>
        ) : (
          <>
            <label>
              <span>Delimiter</span>
              <select value={options.delimiter} onChange={(e) => change({ delimiter: e.target.value as Delimiter })}>
                {DELIMITERS.map(([d, name]) => (
                  <option key={d} value={d}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Encoding</span>
              <select
                value={options.encoding ?? "utf-8"}
                onChange={(e) => change({ encoding: e.target.value as Encoding })}
              >
                <option value="utf-8">UTF-8</option>
                <option value="windows-1252">Windows-1252</option>
              </select>
            </label>
          </>
        )}
      </div>
      {nameError && (
        <p id="name-error" className="error">
          {nameError}
        </p>
      )}
      {rowError && (
        <p id="row-error" className="error">
          {rowError}
        </p>
      )}
      <label className="check">
        <input type="checkbox" checked={options.hasHeader} onChange={(e) => change({ hasHeader: e.target.checked })} />
        The first row holds the column names
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={options.trimText ?? false}
          onChange={(e) => change({ trimText: e.target.checked })}
        />
        Trim text: remove spaces around every value, so ‘BOB ’ matches ‘BOB’
      </label>
      <h3>Column types</h3>
      {sameLayout ? (
        <ul className="types">
          {table.columns.map((c) => (
            <TypeRow
              key={c.name}
              name={c.name}
              current={c.type}
              chosen={options.typeOverrides?.[c.name] ?? c.type}
              source={source}
              options={options}
              onChoose={(type) => change({ typeOverrides: { ...options.typeOverrides, [c.name]: type } })}
            />
          ))}
        </ul>
      ) : (
        <p>Types are detected again when the file is read with this layout.</p>
      )}
      <div className="buttons">
        <button onClick={close}>Cancel</button>
        <button
          className="primary"
          disabled={busy || nameError !== null || rowError !== null}
          onClick={() => void apply()}
        >
          Read the file again
        </button>
      </div>
    </Dialog>
  );
}

function TypeRow(props: {
  name: string;
  current: ColumnType;
  chosen: ColumnType;
  source: File;
  options: ImportOptions;
  onChoose: (type: ColumnType) => void;
}) {
  const { name, current, chosen, source, options } = props;
  const [check, setCheck] = useState<TypeCheck | string | null>(null);
  const { trimText, encoding } = options;
  useEffect(() => {
    if (chosen === current || chosen === "text") return;
    let stale = false;
    checkType(source, options, name, chosen).then(
      (c) => !stale && setCheck(c),
      (e: unknown) => !stale && setCheck(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      stale = true;
      setCheck(null);
    };
    // The other options (names, other columns' types) do not change what this column would lose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen, current, name, source, trimText, encoding]);
  const pending = chosen !== current && chosen !== "text" && check === null;
  return (
    <li>
      <label>
        <span className="label">{name}</span>
        <select
          value={chosen}
          aria-label={`Type of ${name}`}
          onChange={(e) => props.onChoose(e.target.value as ColumnType)}
        >
          {TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      {pending && <p className="hint">Checking every value…</p>}
      {typeof check === "string" && <p className="error">{check}</p>}
      {check !== null && typeof check === "object" && (
        <p className={check.failures ? "error" : "hint"} role="status">
          {check.failures
            ? `${check.failures.toLocaleString("en-US")} of ${check.nonEmpty.toLocaleString("en-US")} values do not convert and become NULL, such as ${check.examples.map((x) => `‘${x.slice(0, 40)}’`).join(", ")}.`
            : `All ${check.nonEmpty.toLocaleString("en-US")} values convert.${chosen === "bigint" ? " Leading zeros are lost." : ""}`}
        </p>
      )}
    </li>
  );
}
