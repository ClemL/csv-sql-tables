// Excel workbooks as the import sees them: a file per sheet. A workbook is read once and kept while its file is in use.
import type { ImportOptions } from "../engine/QueryEngine.ts";
import { csvFrom, WorkbookError, type Sheet } from "../engine/xlsx.ts";
import type { WorkbookReply } from "./xlsx.worker.ts";

const books = new WeakMap<File, Promise<readonly Sheet[]>>();

export const isWorkbook = (file: File): boolean => /\.xls[xm]$/i.test(file.name);

export function sheetsOf(file: File): Promise<readonly Sheet[]> {
  let book = books.get(file);
  if (!book) {
    book = new Promise<readonly Sheet[]>((resolve, reject) => {
      const worker = new Worker(new URL("./xlsx.worker.ts", import.meta.url), { type: "module" });
      worker.addEventListener("message", ({ data }: MessageEvent<WorkbookReply>) => {
        if ("sheets" in data) resolve(data.sheets);
        else reject(new WorkbookError(data.error));
        worker.terminate();
      });
      worker.addEventListener("error", (e) => {
        reject(new WorkbookError(e.message || "The workbook could not be read."));
        worker.terminate();
      });
      worker.postMessage(file);
    });
    books.set(file, book);
    // A failure is not kept, so adding the file again tries again.
    book.catch(() => books.delete(file));
  }
  return book;
}

/** What the engine reads: the file itself, or the chosen sheet as CSV. */
export async function csvOf(file: File, options: ImportOptions): Promise<File> {
  if (options.sheet === undefined) return file;
  const sheet = (await sheetsOf(file)).find((s) => s.name === options.sheet);
  if (!sheet) throw new WorkbookError(`There is no sheet named ${options.sheet} with data in it.`);
  return new File([csvFrom(sheet, options.firstRow)], file.name, { type: "text/csv" });
}
