// One pass over the whole file before the engine sees it. It proves the text is valid, counts the records (so a row the
// engine loses can never go unnoticed), and gives the engine a file it can read: UTF-8 with one kind of line ending.
import { ImportProblem, type Encoding } from "./QueryEngine.ts";

let CHUNK = 4 * 1024 * 1024;
/** Tests only: small chunks put every boundary in the middle of something. */
export const setChunkSize = (bytes: number): void => void (CHUNK = bytes);

/** File contents in chunks, so a large file is never held twice and the page keeps responding. */
async function* chunks(blob: Blob): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  for (let at = 0; at < blob.size; at += CHUNK) yield new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer());
}

/** The file as UTF-8. Throws an "encoding" ImportProblem when it claims to be UTF-8 and is not. */
export async function toUtf8(file: Blob, encoding: Encoding): Promise<Blob> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const utf16 =
    head[0] === 0xff && head[1] === 0xfe ? "utf-16le" : head[0] === 0xfe && head[1] === 0xff ? "utf-16be" : null;
  const from = utf16 ?? encoding;
  const decoder = new TextDecoder(from, { fatal: from === "utf-8" });
  const encoder = new TextEncoder();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  try {
    for await (const chunk of chunks(file)) {
      const text = decoder.decode(chunk, { stream: true });
      if (from !== "utf-8") parts.push(encoder.encode(text));
    }
    const rest = decoder.decode();
    if (from !== "utf-8") parts.push(encoder.encode(rest));
  } catch (e) {
    if (e instanceof TypeError)
      throw new ImportProblem("encoding", "The file is not valid UTF-8. It may come from an older Windows program.");
    throw e;
  }
  return from === "utf-8" ? file : new Blob(parts);
}

export interface Scan {
  /** Records with content, the header included. */
  readonly records: number;
  /** The same data with "\n" endings when the file mixed them; the engine refuses a mixture. */
  readonly data: Blob;
}

const [LF, CR, QUOTE] = [10, 13, 34];

export async function scanRecords(data: Blob, delimiter: string): Promise<Scan> {
  const delim = delimiter.charCodeAt(0);
  let records = 0;
  let quoted = false;
  let fieldStart = true;
  let lineEmpty = true;
  let pendingCr = false;
  let [lf, crlf, cr] = [0, 0, 0];
  const endRecord = () => {
    if (!lineEmpty) records++;
    lineEmpty = true;
    fieldStart = true;
  };
  let first = true;
  let closed = false;
  for await (const chunk of chunks(data)) {
    let i = 0;
    if (first && chunk[0] === 0xef && chunk[1] === 0xbb && chunk[2] === 0xbf) i = 3;
    first = false;
    for (; i < chunk.length; i++) {
      const c = chunk[i]!;
      if (quoted) {
        // A doubled quote closes and reopens, which leaves the state as it was.
        if (c === QUOTE) {
          quoted = false;
          closed = true;
        }
        continue;
      }
      const reopens = closed && c === QUOTE;
      closed = false;
      if (pendingCr) {
        pendingCr = false;
        if (c === LF) {
          crlf++;
          continue;
        }
        cr++;
      }
      if (c === LF) {
        lf++;
        endRecord();
      } else if (c === CR) {
        pendingCr = true;
        endRecord();
      } else if (c === QUOTE && (fieldStart || reopens)) {
        quoted = true;
        fieldStart = false;
        lineEmpty = false;
      } else {
        fieldStart = c === delim;
        lineEmpty = false;
      }
    }
  }
  if (pendingCr) cr++;
  if (!lineEmpty) records++;
  const kinds = [lf, crlf, cr].filter((n) => n > 0).length;
  return { records, data: kinds > 1 ? await oneLineEnding(data, delim) : data };
}

/** Every record ending as "\n". Line breaks inside quoted fields are data and stay as they are. */
async function oneLineEnding(data: Blob, delim: number): Promise<Blob> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let quoted = false;
  let fieldStart = true;
  let afterCr = false;
  let closed = false;
  for await (const chunk of chunks(data)) {
    const out = new Uint8Array(chunk.length);
    let n = 0;
    for (const c of chunk) {
      const skip = afterCr && c === LF && !quoted;
      afterCr = false;
      if (skip) continue;
      const reopens = closed && c === QUOTE;
      closed = false;
      if (quoted) {
        if (c === QUOTE) {
          quoted = false;
          closed = true;
        }
        out[n++] = c;
      } else if (c === CR) {
        out[n++] = LF;
        afterCr = true;
        fieldStart = true;
      } else {
        if (c === QUOTE && (fieldStart || reopens)) quoted = true;
        fieldStart = c === delim || c === LF;
        out[n++] = c;
      }
    }
    parts.push(out.slice(0, n));
  }
  return new Blob(parts);
}

/** The line numbers, counting from 1, of byte positions given in ascending order. */
export async function linesAt(data: Blob, positions: readonly number[]): Promise<number[]> {
  const lines: number[] = [];
  let line = 1;
  let base = 0;
  let next = 0;
  let previous = 0;
  for await (const chunk of chunks(data)) {
    for (let i = 0; i < chunk.length; i++) {
      while (next < positions.length && positions[next]! <= base + i) {
        lines.push(line);
        next++;
      }
      if (next >= positions.length) return lines;
      const c = chunk[i]!;
      if (c === CR || (c === LF && previous !== CR)) line++;
      previous = c;
    }
    base += chunk.length;
  }
  while (next++ < positions.length) lines.push(line);
  return lines;
}
