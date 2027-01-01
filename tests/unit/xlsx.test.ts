// The Excel reader, and a sheet all the way into a table with the same import as a CSV.
import { readFileSync } from "node:fs";
import { beforeAll, expect, test } from "vitest";
import { importCsv } from "../../src/engine/importCsv.ts";
import { csvFrom, plainNumber, readFormat, readWorkbook, serialDate, type Sheet } from "../../src/engine/xlsx.ts";
import { openDb } from "../engine.ts";

const open = (name: string) => readWorkbook(new Blob([readFileSync(`tests/fixtures/${name}`)]));
let sheets: Sheet[];
beforeAll(async () => {
  sheets = await open("book.xlsx");
});

test("sheets with data, hidden ones marked, and the row that holds the names", () => {
  expect(sheets.map((s) => [s.name, s.hidden, s.top, s.rows, s.header, s.uncalculated])).toEqual([
    ["Price list", false, 1, 8, 4, 3],
    ["Owners", false, 1, 3, undefined, 0],
    ["Secret", true, 1, 1, undefined, 0],
  ]);
});

test("cells are written as Excel shows identifiers and dates, and numbers with their digits", async () => {
  expect(await csvFrom(sheets[0]!, 4).text()).toBe(
    `NDC,Zip4,Drug,Qty,Unit cost,Effective,Loaded at,Opens,Active,Long id,Note,Total
00002323230,02118-4321,"Alpha, ""forte""",30,0.123456,2026-01-05,2026-01-05 13:04:05,08:30:00,TRUE,00012345678901234567,Zoë & <co>,
00093721410,02119-0001,Beta,5,1234.5,1900-02-28,2026-02-05 00:00:00,17:00:00,FALSE,1,"two
lines",
,,,,,,,,,,,
55111068405,02115-0000,"Gamma ",0,0.3,2026-03-01,2026-03-05 06:00:00,00:00:00,TRUE,2,,
`,
  );
});

test("a workbook as other programs write it: prefixes, no cell addresses, stored parts, dates from 1904", async () => {
  const [sheet] = await open("exported.xlsx");
  expect(sheet!.name).toBe("A & B");
  expect(await csvFrom(sheet!).text()).toBe('Code,Day,Calc,Err\n"007 ",1904-01-01,0.0012,#N/A\n');
});

test("a sheet becomes a table: identifiers as text, blank rows kept, long decimals exact", async () => {
  const db = await openDb();
  const info = await importCsv(db, csvFrom(sheets[0]!, 4), { tableName: "p", sheet: "Price list", firstRow: 4 });
  expect(info.rowCount).toBe(4);
  expect(info.imported).toMatchObject({ sheet: "Price list", firstRow: 4, hasHeader: true });
  expect(Object.fromEntries(info.columns.map((c) => [c.name, c.sqlType]))).toEqual({
    NDC: "VARCHAR",
    Zip4: "VARCHAR",
    Drug: "VARCHAR",
    Qty: "BIGINT",
    "Unit cost": "DOUBLE",
    Effective: "DATE",
    "Loaded at": "TIMESTAMP",
    Opens: "VARCHAR",
    Active: "VARCHAR",
    "Long id": "VARCHAR",
    Note: "VARCHAR",
    Total: "VARCHAR",
  });
  expect(await db.rows(`SELECT CAST("Unit cost" AS VARCHAR) AS c FROM p`)).toEqual([
    { c: "0.123456" },
    { c: "1234.5" },
    { c: null },
    { c: "0.3" },
  ]);
  const one = new Blob(['Code\n7\n""\n8\n']);
  expect((await importCsv(db, one, { tableName: "one", sheet: "s" })).rowCount).toBe(3);
});

test("a CSV with long decimals stays text, as before", async () => {
  const db = await openDb();
  const info = await importCsv(db, new Blob(["a\n1.123456\n"]), { tableName: "c" });
  expect(info.columns[0]!.type).toBe("text");
});

test("numbers", () => {
  for (const [raw, text] of [
    ["2323230", "2323230"],
    ["-5", "-5"],
    ["0.30000000000000004", "0.3"],
    ["12.300000000000001", "12.3"],
    ["1.2345678901234568E+19", "12345678901234600000"],
    ["1E-7", "0.0000001"],
    ["-1.5e3", "-1500"],
    ["0.0", "0"],
    ["99999.99", "99999.99"],
  ])
    expect([raw, plainNumber(raw!)]).toEqual([raw, text]);
});

test("formats and serial dates", () => {
  const date = (time: boolean, day = true) => ({ kind: "date", time, day });
  expect(readFormat(14, undefined)).toEqual(date(false));
  expect(readFormat(22, undefined)).toEqual(date(true));
  for (const [code, format] of [
    ["m/d/yyyy", date(false)],
    ["[$-409]mmmm d, yyyy;@", date(false)],
    ["yyyy-mm-dd hh:mm", date(true)],
    ["h:mm AM/PM", date(true, false)],
    ["[h]:mm", { kind: "plain" }],
    ['#,##0.00 "days"', { kind: "plain" }],
    ["$#,##0.00_);[Red]($#,##0.00)", { kind: "plain" }],
    ["0.00", { kind: "plain" }],
    ["0", { kind: "plain" }],
    ["000\\-00\\-0000", { kind: "zeros", code: "000-00-0000" }],
  ] as const)
    expect([code, readFormat(164, code)]).toEqual([code, format]);
  const at = (n: number) => serialDate(n, { time: false, day: true }, false);
  expect([at(1), at(59), at(61), at(46027), at(46027.5), at(-1)]).toEqual([
    "1900-01-01",
    "1900-02-28",
    "1900-03-01",
    "2026-01-05",
    "2026-01-05 12:00:00",
    null,
  ]);
});

test("what is not a readable workbook says why", async () => {
  const fails = (b: Blob) =>
    readWorkbook(b).then(
      () => "read",
      (e: Error) => e.message,
    );
  expect(await fails(new Blob([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0])]))).toContain("password");
  expect(await fails(new Blob(["a,b\n1,2\n"]))).toContain("not an Excel file");
  expect(await fails(new Blob([]))).toContain("empty");
});
