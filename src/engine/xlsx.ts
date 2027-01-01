// An Excel workbook as one CSV per sheet, for the same import as any other file. Written for this app rather than taken
// from a library because the digits matter: a number is copied as the file has it, and a cell formatted 00000000000 or
// 000-00-0000 keeps the zeros Excel shows. Runs in a worker in the browser and as it is in the tests.

export interface Sheet {
  readonly name: string;
  readonly hidden: boolean;
  /** The Excel row number of the CSV's first record. */
  readonly top: number;
  readonly rows: number;
  readonly csv: Blob;
  /** The byte each of the first records starts at. */
  readonly starts: readonly number[];
  /** The Excel row that looks like the column names when titles stand above it. */
  readonly header?: number;
  /** Cells with a formula whose result the file does not hold. They are empty here. */
  readonly uncalculated: number;
}

/** A workbook that cannot be read, in the user's terms. */
export class WorkbookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkbookError";
  }
}
const DAMAGED = "The workbook is damaged or not an Excel file.";
/** Records whose start is kept, so the table can begin at any of them. */
const KEPT_STARTS = 200;
const HEADER_SEARCH = 20;

/* ------------------------------------------------------------ the zip container */

interface Entry {
  readonly at: number;
  readonly size: number;
  readonly method: number;
}

async function readZip(file: Blob): Promise<Map<string, Entry>> {
  const view = async (from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());
  const start = await view(0, 4);
  if (start.byteLength < 4) throw new WorkbookError("The file is empty.");
  // The container of .xls, and of any workbook encrypted with a password.
  if (start.getUint32(0) === 0xd0cf11e0)
    throw new WorkbookError(
      "The workbook has a password, or is in the old .xls format. Save it in Excel as .xlsx without a password.",
    );
  const tailAt = Math.max(0, file.size - 65_557);
  const tail = await view(tailAt, file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new WorkbookError(DAMAGED);
  const size = tail.getUint32(end + 12, true);
  const offset = tail.getUint32(end + 16, true);
  if (offset === 0xffffffff || size === 0xffffffff)
    throw new WorkbookError("The workbook is too large to read here. Save the sheet as CSV.");
  const dir = await view(offset, offset + size);
  const entries = new Map<string, Entry>();
  for (let i = 0; i + 46 <= dir.byteLength && dir.getUint32(i, true) === 0x02014b50;) {
    const nameLength = dir.getUint16(i + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, dir.byteOffset + i + 46, nameLength));
    entries.set(name.replace(/\\/g, "/").replace(/^\//, "").toLowerCase(), {
      at: dir.getUint32(i + 42, true),
      size: dir.getUint32(i + 20, true),
      method: dir.getUint16(i + 10, true),
    });
    i += 46 + nameLength + dir.getUint16(i + 30, true) + dir.getUint16(i + 32, true);
  }
  return entries;
}

/** A part's XML in pieces that end at a tag, with namespace prefixes removed: some programs write <x:row>. */
async function* xmlPieces(file: Blob, entry: Entry): AsyncGenerator<string> {
  const head = new DataView(await file.slice(entry.at, entry.at + 30).arrayBuffer());
  if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) throw new WorkbookError(DAMAGED);
  const from = entry.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const packed = file.slice(from, from + entry.size);
  if (entry.method !== 0 && entry.method !== 8) throw new WorkbookError(DAMAGED);
  const bytes: ReadableStream<Uint8Array> =
    entry.method === 0 ? packed.stream() : packed.stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = bytes.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const cut = done ? rest.length : rest.lastIndexOf(">") + 1;
    if (cut > 0) yield rest.slice(0, cut).replace(/<(\/?)[\w.-]+:/g, "<$1");
    rest = rest.slice(cut);
    if (done) return;
  }
}

async function xml(file: Blob, entry: Entry | undefined): Promise<string> {
  let text = "";
  if (entry) for await (const piece of xmlPieces(file, entry)) text += piece;
  return text;
}

/** Every complete element of a part that may be far larger than one string should be. */
async function* elements(file: Blob, entry: Entry, tag: string): AsyncGenerator<RegExpExecArray> {
  const re = new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, "g");
  let text = "";
  for await (const piece of xmlPieces(file, entry)) {
    text += piece;
    // Searching again after every piece of a very long element would take forever.
    if (!piece.includes(`</${tag}>`) && !piece.includes("/>")) continue;
    let used = 0;
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      yield m;
      used = re.lastIndex;
    }
    text = text.slice(used);
  }
}

/* ------------------------------------------------------------ values */

const attribute = (attributes: string, name: string): string | undefined => {
  const m = new RegExp(`(?:^|\\s)(?:\\w+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  return m ? unescape(m[1] ?? m[2]!) : undefined;
};
const NAMED: Readonly<Record<string, string>> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
function unescape(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec?: string, hex?: string, name?: string) =>
    name ? (NAMED[name] ?? all) : String.fromCodePoint(dec ? Number(dec) : parseInt(hex!, 16)),
  );
}

/** The text of a shared or inline string, without the reading aids Japanese text can carry. */
function stringOf(inner: string): string {
  let out = "";
  for (const m of inner.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g))
    out += m[1] ?? "";
  // Excel writes control characters as _x000D_.
  return unescape(out).replace(/_x([0-9a-f]{4})_/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

type Format =
  | { readonly kind: "plain" }
  | { readonly kind: "date"; readonly time: boolean; readonly day: boolean }
  /** Zeros and separators only: 00000000000, 00000-0000. */
  | { readonly kind: "zeros"; readonly code: string };
const PLAIN: Format = { kind: "plain" };

export function readFormat(id: number, code: string | undefined): Format {
  if (code === undefined) {
    if ((id >= 14 && id <= 17) || (id >= 27 && id <= 31) || id === 36 || (id >= 50 && id <= 58))
      return { kind: "date", time: false, day: true };
    if (id === 22) return { kind: "date", time: true, day: true };
    if ((id >= 18 && id <= 21) || (id >= 32 && id <= 35) || id === 45 || id === 47)
      return { kind: "date", time: true, day: false };
    return PLAIN;
  }
  const first = code.split(";")[0]!;
  // Elapsed time such as [h]:mm is an amount, not a moment.
  if (/\[(h+|m+|s+)\]/i.test(first)) return PLAIN;
  const literal = first.replace(/"([^"]*)"/g, "$1").replace(/\\(.)/g, "$1");
  if (/^\(?0[0 ()/.-]*0$/.test(literal) && !literal.includes(".")) return { kind: "zeros", code: literal };
  const bare = first.replace(/"[^"]*"|\\.|_.|\*.|\[[^\]]*\]/g, "").replace(/general/gi, "");
  const time = /h|s/i.test(bare);
  const day = /y|d/i.test(bare) || (/m/i.test(bare) && !time);
  return time || day ? { kind: "date", time, day } : PLAIN;
}

/** A number without an exponent, at the fifteen digits Excel itself works with. */
export function plainNumber(raw: string): string {
  if (/^-?\d{1,15}$/.test(raw)) return raw;
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  const m = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(n.toExponential(14))!;
  const digits = (m[2]! + (m[3] ?? "")).replace(/0+$/, "") || "0";
  const point = Number(m[4]) + 1;
  const text =
    point <= 0
      ? `0.${"0".repeat(-point)}${digits}`
      : digits.length <= point
        ? digits.padEnd(point, "0")
        : `${digits.slice(0, point)}.${digits.slice(point)}`;
  return digits === "0" ? "0" : m[1]! + text;
}

function zeros(raw: string, code: string): string | null {
  if (!/^\d+$/.test(raw)) return null;
  let digits = raw;
  let out = "";
  for (const c of [...code].reverse()) {
    if (c !== "0") out = c + out;
    else {
      out = (digits.at(-1) ?? "0") + out;
      digits = digits.slice(0, -1);
    }
  }
  return digits + out;
}

/** A date's serial number as text. Excel counts days from 1900, with a February 29 that year never had. */
export function serialDate(serial: number, format: { time: boolean; day: boolean }, from1904: boolean): string | null {
  if (!(serial >= 0 && serial < 2_958_466)) return null;
  const ms = Math.round(serial * 86_400_000);
  const epoch = from1904 ? Date.UTC(1904, 0, 1) : serial < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30);
  const iso = new Date(epoch + ms).toISOString();
  const clock = iso.slice(11, iso.endsWith(".000Z") ? 19 : 23);
  if (serial < 1 && !format.day) return clock;
  return format.time || ms % 86_400_000 !== 0 ? `${iso.slice(0, 10)} ${clock}` : iso.slice(0, 10);
}

const quote = (text: string) => (/[",\r\n]|^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);

/* ------------------------------------------------------------ the workbook */

function columnOf(reference: string | undefined): number | null {
  const letters = /^[A-Z]+/i.exec(reference ?? "")?.[0];
  if (!letters) return null;
  let n = 0;
  for (const c of letters.toUpperCase()) n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
}

/** A relationship's target as a path in the container. */
function pathFrom(folder: string, target: string): string {
  const out: string[] = [];
  for (const step of (target.startsWith("/") ? target : `${folder}/${target}`).split("/")) {
    if (step === "..") out.pop();
    else if (step && step !== ".") out.push(step);
  }
  return out.join("/").toLowerCase();
}

async function relations(file: Blob, zip: Map<string, Entry>, part: string) {
  const folder = part.split("/").slice(0, -1).join("/");
  const text = await xml(file, zip.get(`${folder ? `${folder}/` : ""}_rels/${part.split("/").at(-1)}.rels`));
  return [...text.matchAll(/<Relationship\b([^>]*)>/g)].map(([, a = ""]) => ({
    id: attribute(a, "Id"),
    type: attribute(a, "Type")?.split("/").at(-1),
    path: pathFrom(folder, attribute(a, "Target") ?? ""),
  }));
}

/** The sheets that hold anything, in the workbook's order. */
export async function readWorkbook(file: Blob): Promise<Sheet[]> {
  const zip = await readZip(file);
  const main = (await relations(file, zip, "")).find((r) => r.type === "officeDocument")?.path ?? "xl/workbook.xml";
  if (main.endsWith(".bin"))
    throw new WorkbookError("The workbook is in the binary .xlsb format. Save it in Excel as .xlsx.");
  const book = await xml(file, zip.get(main));
  if (!book) throw new WorkbookError(DAMAGED);
  const from1904 = /^(1|true)$/.test(attribute(/<workbookPr\b([^>]*)>/.exec(book)?.[1] ?? "", "date1904") ?? "");
  const related = await relations(file, zip, main);
  const part = (type: string) => zip.get(related.find((r) => r.type === type)?.path ?? "");

  const formats = readFormats(await xml(file, part("styles")));
  const shared: string[] = [];
  const strings = part("sharedStrings");
  if (strings) for await (const m of elements(file, strings, "si")) shared.push(stringOf(m[2] ?? ""));

  const sheets: Sheet[] = [];
  for (const [, a = ""] of book.matchAll(/<sheet\b([^>]*)>/g)) {
    const target = related.find((r) => r.id === attribute(a, "id"));
    const entry = target?.type === "worksheet" ? zip.get(target.path) : undefined;
    if (!entry) continue;
    const sheet = await readSheet(file, entry, { formats, shared, from1904 });
    if (sheet)
      sheets.push({
        name: attribute(a, "name") ?? "Sheet",
        hidden: /hidden/i.test(attribute(a, "state") ?? ""),
        ...sheet,
      });
  }
  return sheets;
}

function readFormats(styles: string): Format[] {
  const codes = new Map<number, string>();
  for (const [, a = ""] of styles.matchAll(/<numFmt\b([^>]*)>/g))
    codes.set(Number(attribute(a, "numFmtId")), attribute(a, "formatCode") ?? "");
  const cells = /<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(styles)?.[0] ?? "";
  return [...cells.matchAll(/<xf\b([^>]*)>/g)].map(([, a = ""]) => {
    const id = Number(attribute(a, "numFmtId") ?? 0);
    return readFormat(id, codes.get(id));
  });
}

interface Book {
  readonly formats: readonly Format[];
  readonly shared: readonly string[];
  readonly from1904: boolean;
}

function cellText(attributes: string, inner: string, { formats, shared, from1904 }: Book): string {
  const type = attribute(attributes, "t") ?? "n";
  if (type === "inlineStr") return stringOf(inner);
  const raw = unescape(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "");
  if (raw === "") return "";
  switch (type) {
    case "s":
      return shared[Number(raw)] ?? "";
    case "b":
      return raw === "1" ? "TRUE" : "FALSE";
    case "d":
      return raw.replace("T", " ").replace(/Z$|[ ]00:00:00(\.0+)?$/, "");
    case "n": {
      const format = formats[Number(attribute(attributes, "s") ?? 0)] ?? PLAIN;
      const special =
        format.kind === "date"
          ? serialDate(Number(raw), format, from1904)
          : format.kind === "zeros"
            ? zeros(plainNumber(raw), format.code)
            : null;
      return special ?? plainNumber(raw);
    }
    default:
      return raw;
  }
}

async function readSheet(file: Blob, entry: Entry, book: Book): Promise<Omit<Sheet, "name" | "hidden"> | null> {
  // Each record as the text of its cells so far, how many there are, and how many hold a value.
  const lines: string[] = [];
  const widths: number[] = [];
  const filled: number[] = [];
  let top = 0;
  let row = 0;
  let left = Infinity;
  let width = 0;
  let uncalculated = 0;
  for await (const m of elements(file, entry, "row")) {
    row = Number(attribute(m[1]!, "r") ?? row + 1);
    const cells: string[] = [];
    let column = -1;
    let values = 0;
    for (const [, a = "", inner = ""] of (m[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      column = columnOf(attribute(a, "r")) ?? column + 1;
      const text = cellText(a, inner, book);
      if (text === "") {
        // A formula whose result is empty text says so with t="str".
        if (/<f\b/.test(inner) && attribute(a, "t") !== "str") uncalculated++;
        continue;
      }
      while (cells.length < column) cells.push("");
      cells[column] = quote(text);
      left = Math.min(left, column);
      values++;
    }
    // Rows that are only formatted end the sheet without belonging to it; inside the data they are rows.
    if (!values) continue;
    top ||= row;
    while (lines.length < row - top) {
      lines.push("");
      widths.push(0);
      filled.push(0);
    }
    lines.push(cells.join(","));
    widths.push(cells.length);
    filled.push(values);
    width = Math.max(width, cells.length);
  }
  if (!lines.length) return null;

  const starts: number[] = [];
  const parts: string[] = [];
  const encoder = new TextEncoder();
  let bytes = 0;
  let block = "";
  lines.forEach((line, i) => {
    const full = (widths[i] ? line : "") + ",".repeat(width - Math.max(widths[i]!, 1));
    // Columns before the first value are margins. A row without values has the same commas in front.
    const text = `${full.slice(left) || '""'}\n`;
    if (i < KEPT_STARTS) {
      starts.push(bytes);
      bytes += encoder.encode(text).length;
    }
    block += text;
    if (block.length > 1 << 20) {
      parts.push(block);
      block = "";
    }
  });
  parts.push(block);

  // A title is a row with few cells above one with many.
  const most = Math.max(...filled.slice(0, HEADER_SEARCH));
  const header = filled.findIndex((n) => n >= most * 0.7);
  return {
    top,
    rows: lines.length,
    csv: new Blob(parts, { type: "text/csv" }),
    starts,
    uncalculated,
    ...(header > 0 && most >= 3 && filled[0]! <= most / 2 ? { header: top + header } : {}),
  };
}

/** The sheet's CSV from an Excel row on. */
export function csvFrom(sheet: Sheet, firstRow = sheet.top): Blob {
  const at = sheet.starts[Math.max(0, firstRow - sheet.top)];
  if (at === undefined) throw new WorkbookError(`Row ${firstRow} is too far down to start a table at.`);
  return sheet.csv.slice(at, undefined, "text/csv");
}
