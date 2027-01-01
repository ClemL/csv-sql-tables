// Reads one workbook away from the page's own thread, which a large one would freeze.
import { readWorkbook, type Sheet } from "../engine/xlsx.ts";

export type WorkbookReply = { readonly sheets: readonly Sheet[] } | { readonly error: string };

self.addEventListener("message", (e: MessageEvent<File>) => {
  readWorkbook(e.data).then(
    (sheets) => self.postMessage({ sheets } satisfies WorkbookReply),
    (error: unknown) =>
      self.postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies WorkbookReply),
  );
});
