// The command palette's pure half, as in lib/commands.ts of the owner's other apps: what a command is, how a query
// picks commands, and which keys open the palette. Not a byte-for-byte copy: this app has no item search, and its
// TypeScript settings are stricter.

/** An action the command palette can run. Disabled commands are listed but cannot be run. */
export interface Command {
  readonly id: string;
  readonly label: string;
  /** Section shown beside the label and matched by the filter: "File", "View"… */
  readonly group: string;
  /** Display text for the command's shortcut. */
  readonly hotkey?: string;
  readonly disabled?: boolean;
  readonly run: () => void;
}

/**
 * Commands matching every whitespace-separated term of the query, in group or label. Those whose label starts with
 * the query come first; otherwise the given order is kept.
 */
export function filterCommands(commands: readonly Command[], query: string): Command[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...commands];
  const terms = q.split(/\s+/);
  const hits = commands.filter((c) => {
    const hay = `${c.group} ${c.label}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
  const leads = (c: Command) => c.label.toLowerCase().startsWith(q);
  return [...hits.filter(leads), ...hits.filter((c) => !leads(c))];
}

/** Whether a key press is one of the palette's own shortcuts: Ctrl+K, Cmd+K or Ctrl+Shift+P. */
export function isPaletteKey(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">): boolean {
  if (e.altKey || !(e.ctrlKey || e.metaKey)) return false;
  const key = e.key.toLowerCase();
  return (key === "k" && !e.shiftKey) || (key === "p" && e.shiftKey);
}
