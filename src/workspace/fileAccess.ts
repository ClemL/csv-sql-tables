// Opening and saving files: the browser's file handles where it has them (Edge and Chrome on Windows), a file input and
// a download elsewhere (Android).

export interface PickedFile {
  readonly file: File;
  readonly handle?: FileSystemFileHandle;
}

type PermissionHandle = FileSystemFileHandle & {
  queryPermission?(d: { mode: "read" }): Promise<PermissionState>;
  requestPermission?(d: { mode: "read" }): Promise<PermissionState>;
};
interface Pickers {
  showOpenFilePicker?(o: object): Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?(o: object): Promise<FileSystemFileHandle>;
}
const pickers = window as unknown as Pickers;

export const EXTENSIONS = [".csv", ".tsv", ".txt", ".dat", ".xlsx", ".xlsm"];
const TYPES = [
  {
    description: "Delimited text and Excel",
    accept: {
      "text/csv": [".csv"],
      "text/tab-separated-values": [".tsv"],
      "text/plain": [".txt", ".dat"],
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
      "application/vnd.ms-excel.sheet.macroEnabled.12": [".xlsm"],
    },
  },
];

const dismissed = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

/** The files the user chose; none when they closed the picker. */
export async function pickFiles(): Promise<PickedFile[]> {
  if (pickers.showOpenFilePicker) {
    try {
      const handles = await pickers.showOpenFilePicker({ multiple: true, types: TYPES });
      return await Promise.all(handles.map(async (handle) => ({ handle, file: await handle.getFile() })));
    } catch (e) {
      if (dismissed(e)) return [];
      throw e;
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    // No accept list: Android gives CSV files several MIME types and would gray some out.
    input.addEventListener("change", () => resolve([...(input.files ?? [])].map((file) => ({ file }))));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });
}

/** The files of a drop. Call it during the event: the browser empties the transfer afterwards. */
export function droppedFiles(data: DataTransfer): Promise<PickedFile[]> {
  const items = [...data.items].filter((i) => i.kind === "file");
  return Promise.all(
    items.map(async (item): Promise<PickedFile | null> => {
      const file = item.getAsFile();
      const get = (item as unknown as { getAsFileSystemHandle?(): Promise<FileSystemHandle | null> })
        .getAsFileSystemHandle;
      const handle = await get?.call(item).catch(() => null);
      if (handle?.kind === "directory") return null;
      return file && { file, ...(handle ? { handle: handle as FileSystemFileHandle } : {}) };
    }),
  ).then((all) => all.filter((f) => f !== null));
}

/** The file behind a remembered handle, asking for permission if the browser wants it. null when refused or gone. */
export async function reopen(handle: FileSystemFileHandle): Promise<File | null> {
  const h = handle as PermissionHandle;
  try {
    let state = (await h.queryPermission?.({ mode: "read" })) ?? "granted";
    if (state === "prompt") state = (await h.requestPermission?.({ mode: "read" })) ?? "denied";
    return state === "granted" ? await h.getFile() : null;
  } catch {
    return null;
  }
}

export interface SaveTarget {
  readonly name: string;
  /** The open file this target would overwrite, by name. */
  readonly overwrites: string | null;
  write(data: Blob): Promise<void>;
}

/** Where to save: the save dialog where there is one, otherwise a download. null when the user closed the dialog. */
export async function chooseTarget(suggested: string, sources: readonly PickedFile[]): Promise<SaveTarget | null> {
  if (!pickers.showSaveFilePicker)
    return { name: suggested, overwrites: null, write: async (data) => download(suggested, data) };
  try {
    const handle = await pickers.showSaveFilePicker({
      suggestedName: suggested,
      types: [{ description: "CSV", accept: { "text/csv": [".csv"] } }],
    });
    let overwrites: string | null = null;
    for (const s of sources) if (s.handle && (await handle.isSameEntry(s.handle))) overwrites = s.file.name;
    return {
      name: handle.name,
      overwrites,
      async write(data) {
        const out = await handle.createWritable();
        await out.write(data);
        await out.close();
      },
    };
  } catch (e) {
    if (dismissed(e)) return null;
    throw e;
  }
}

function download(name: string, data: Blob): void {
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  // The browser reads the URL after this returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
