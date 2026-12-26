import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment } from "@codemirror/commands";
import { MSSQL, sql, SQLDialect } from "@codemirror/lang-sql";
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { lintKeymap, setDiagnostics } from "@codemirror/lint";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { EditorState, Prec } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  placeholder,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { useEffect, useRef } from "react";
import { active, openDialog, run, setSql, useApp } from "../state/store.ts";
import { sqlCompletion } from "./completion.ts";

/** SQL Server's words, but LEFT and RIGHT colored as the joins they usually are, and APPLY and PARTITION as keywords. */
const TSQL = SQLDialect.define({
  ...MSSQL.spec,
  keywords: `${MSSQL.spec.keywords} apply partition offset fetch next rows only`,
  builtin: MSSQL.spec.builtin!.replace(/\b(left|right)\b/g, ""),
});
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: "var(--syn-keyword)", fontWeight: "600" },
  { tag: [t.string, t.special(t.string)], color: "var(--syn-string)" },
  { tag: [t.number, t.bool, t.null], color: "var(--syn-number)" },
  { tag: [t.lineComment, t.blockComment], color: "var(--muted)", fontStyle: "italic" },
  { tag: [t.typeName, t.standard(t.name)], color: "var(--syn-type)" },
]);

/** The one editor on the page, for the commands that act on it from elsewhere. */
let view: EditorView | null = null;

/** Runs the selection, or everything when nothing is selected. */
export function runEditor(): void {
  if (!view) return;
  const { from, to, empty } = view.state.selection.main;
  if (empty) void run(view.state.doc.toString());
  else void run(view.state.sliceDoc(from, to), from);
}
export function insertText(text: string): void {
  if (!view) return;
  view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true });
  view.focus();
}
export const focusEditor = (): void => view?.focus();
export function toggleEditorComment(): void {
  if (view) toggleComment(view);
}
export function showErrorPlace(): void {
  const at = active().outcome?.errorAt;
  if (!view || !at) return;
  const end = Math.min(at.end, view.state.doc.length);
  view.dispatch({ selection: { anchor: Math.min(at.start, end), head: end }, scrollIntoView: true });
  view.focus();
}

const ask = (action: () => void) => () => {
  action();
  return true;
};

function stateFor(doc: string): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      EditorView.lineWrapping,
      placeholder("SELECT TOP 100 * FROM claims"),
      sql({ dialect: TSQL }),
      syntaxHighlighting(highlight),
      autocompletion({ override: [sqlCompletion(() => useApp.getState().tables)], icons: false }),
      EditorView.contentAttributes.of({ "aria-label": "Query", spellcheck: "false", autocapitalize: "off" }),
      // Before the default keys, some of which (Ctrl+Enter, Ctrl+K) have other jobs in CodeMirror.
      Prec.highest(
        keymap.of([
          { key: "F5", run: ask(runEditor), preventDefault: true },
          { key: "Mod-Enter", run: ask(runEditor) },
          { key: "Mod-k", run: ask(() => openDialog("palette")) },
        ]),
      ),
      keymap.of([
        ...closeBracketsKeymap,
        ...completionKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...lintKeymap,
        ...defaultKeymap,
        // Tab indents, as in SSMS; Esc then Tab leaves the editor, which CodeMirror provides.
        indentWithTab,
      ]),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) setSql(useApp.getState().activeTab, u.state.doc.toString());
      }),
    ],
  });
}

export function Editor() {
  const host = useRef<HTMLDivElement>(null);
  const states = useRef(new Map<string, EditorState>());
  const shown = useRef<string | null>(null);
  const tab = useApp((s) => s.activeTab);
  const sqlText = useApp((s) => s.tabs.find((t) => t.id === s.activeTab)?.sql ?? "");
  const errorAt = useApp((s) => s.tabs.find((t) => t.id === s.activeTab)?.outcome?.errorAt);
  const errorText = useApp((s) =>
    s.tabs.find((t) => t.id === s.activeTab)?.outcome?.messages.find((m) => m.kind === "error"),
  )?.text;

  useEffect(() => {
    view = new EditorView({ parent: host.current! });
    return () => {
      view?.destroy();
      view = null;
      shown.current = null;
    };
  }, []);

  // Each tab keeps its own undo history and cursor.
  useEffect(() => {
    if (!view) return;
    if (shown.current !== tab) {
      if (shown.current) states.current.set(shown.current, view.state);
      const kept = states.current.get(tab);
      view.setState(kept && kept.doc.toString() === sqlText ? kept : stateFor(sqlText));
      shown.current = tab;
    } else if (view.state.doc.toString() !== sqlText)
      // Changed from outside the editor: restored, or filled with the sample.
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: sqlText } });
  }, [tab, sqlText]);

  useEffect(() => {
    if (!view) return;
    const size = view.state.doc.length;
    view.dispatch(
      setDiagnostics(
        view.state,
        errorAt && errorAt.start < size
          ? [{ from: errorAt.start, to: Math.min(errorAt.end, size), severity: "error", message: errorText ?? "Error" }]
          : [],
      ),
    );
  }, [errorAt, errorText, tab]);

  return <div className="editor" ref={host} data-testid="editor" />;
}
