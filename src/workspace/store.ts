// What the app remembers between visits, in IndexedDB on this device: which files were open (never their contents),
// the query tabs, the history and the options.
import { createStore, get, set, clear, type UseStore } from "idb-keyval";
import type { ImportOptions } from "../engine/QueryEngine.ts";

export interface SavedFile {
  readonly fileName: string;
  /** Present where the browser supports file handles; otherwise the user picks the file again. */
  readonly handle?: FileSystemFileHandle;
  readonly options: ImportOptions;
}
export interface SavedTab {
  readonly id: string;
  readonly name: string;
  readonly sql: string;
}
/** A query the user named and kept, listed in the Examples menu. Names are unique, ignoring case. */
export interface SavedQuery {
  readonly name: string;
  readonly sql: string;
}
export interface HistoryEntry {
  readonly id: string;
  readonly sql: string;
  /** Milliseconds since 1970. */
  readonly at: number;
  readonly status: "ok" | "error" | "cancelled";
  readonly elapsedMs: number;
  /** Rows of the last result, when there was one. */
  readonly rows?: string;
}
export interface Options {
  /** Keep the last 200 executed queries. Query text can itself contain identifiers, so it can be switched off. */
  readonly keepHistory: boolean;
  /** Start exported files with a byte order mark, which Excel needs to read accents. */
  readonly bom: boolean;
  readonly showTranslated: boolean;
}
export const DEFAULT_OPTIONS: Options = { keepHistory: true, bom: false, showTranslated: false };
export const HISTORY_LIMIT = 200;

export interface Workspace {
  files: readonly SavedFile[];
  tabs: readonly SavedTab[];
  activeTab: string;
  history: readonly HistoryEntry[];
  options: Options;
  queries: readonly SavedQuery[];
}

let db: UseStore | null = null;
const store = () => (db ??= createStore("select-into", "workspace"));

export async function read<K extends keyof Workspace>(key: K): Promise<Workspace[K] | undefined> {
  try {
    return await get<Workspace[K]>(key, store());
  } catch {
    // Storage blocked (a private window, a policy): the app works, it just remembers nothing.
    return undefined;
  }
}

export async function write<K extends keyof Workspace>(key: K, value: Workspace[K]): Promise<void> {
  try {
    await set(key, value, store());
  } catch {
    // As above.
  }
}

export async function clearWorkspace(): Promise<void> {
  try {
    await clear(store());
  } catch {
    // Nothing stored.
  }
}
