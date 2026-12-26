import { openDialog } from "../state/store.ts";
import updates from "../updates.txt?raw";
import { parseChangelog } from "./changelog.ts";
import { Dialog } from "./Dialog.tsx";
import { easternTime, formatChangelogEntry } from "./eastern-time.ts";

/** The version in package.json and the build's time, put here by vite.config.ts. */
declare const __APP_VERSION__: string;
declare const __BUILT_AT__: string;

const LINKS = [
  ["GitHub", "https://github.com/ClemL/csv-sql-tables"],
  ["Vercel", "https://vercel.com/clem21/csv-sql-tables"],
] as const;
const lines = parseChangelog(updates).reverse().map(formatChangelogEntry);

export function ChangelogDialog() {
  return (
    <Dialog title="Changelog" onClose={() => openDialog(null)} className="wide">
      <p className="build-info">
        SelectInto · v{__APP_VERSION__} · built {easternTime(__BUILT_AT__)}
        {LINKS.map(([label, href]) => (
          <span key={label}>
            {" · "}
            <a href={href} target="_blank" rel="noreferrer">
              {label}
            </a>
          </span>
        ))}
      </p>
      <ul className="changelog">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </Dialog>
  );
}

/** The status bar has room for the version only; the newest change is its tooltip. */
export const VersionButton = () => (
  <button
    className="ghost version"
    aria-label="Changelog"
    aria-haspopup="dialog"
    title={`Changelog. Newest: ${lines[0]}`}
    onClick={() => openDialog("changelog")}
  >
    v{__APP_VERSION__}
  </button>
);
