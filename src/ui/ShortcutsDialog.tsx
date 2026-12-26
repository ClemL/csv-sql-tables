import { openDialog } from "../state/store.ts";
import { Dialog } from "./Dialog.tsx";
import { shortcutGroups } from "./hotkeys.ts";
import { commands } from "./shortcuts.ts";

const IN_THE_GRID = [
  { group: "Grid", label: "Move, or extend the selection with Shift", hotkey: "Arrow keys" },
  { group: "Grid", label: "Select every cell shown", hotkey: "Ctrl+A" },
  { group: "Editor", label: "Suggest tables, columns and keywords", hotkey: "Ctrl+Space" },
  { group: "Editor", label: "Find in the query", hotkey: "Ctrl+F" },
  { group: "Editor", label: "Leave the editor instead of indenting", hotkey: "Esc, Tab" },
];

export function ShortcutsDialog() {
  return (
    <Dialog title="Keyboard shortcuts" onClose={() => openDialog(null)}>
      {shortcutGroups([...commands(), ...IN_THE_GRID]).map((g) => (
        <section key={g.group} className="shortcuts">
          <h3>{g.group}</h3>
          <dl>
            {g.items.map((c) => (
              <div key={c.label}>
                <dt>{c.label}</dt>
                <dd>
                  <kbd>{c.hotkey}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </Dialog>
  );
}
