import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { checkType, importCsv } from "../../src/engine/importCsv.ts";
import { ImportProblem, type ImportOptions } from "../../src/engine/QueryEngine.ts";
import { openDb, type TestDb } from "../engine.ts";

let db: TestDb;
beforeAll(async () => {
  db = await openDb();
});

const fixture = (name: string) => new Blob([readFileSync(new URL(`../fixtures/${name}`, import.meta.url))]);
const load = (data: string | Blob, options: Partial<ImportOptions> = {}) =>
  importCsv(db, typeof data === "string" ? new Blob([data]) : data, { tableName: "t", ...options });
const values = async (sql = "SELECT * FROM t") =>
  (await db.rows(`SELECT CAST(COLUMNS(*) AS VARCHAR) FROM (${sql})`)).map((r) => Object.values(r));
const types = (t: { columns: readonly { name: string; type: string }[] }) =>
  Object.fromEntries(t.columns.map((c) => [c.name, c.type]));
const problem = async (p: Promise<unknown>): Promise<ImportProblem> => {
  const e = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(e).toBeInstanceOf(ImportProblem);
  return e as ImportProblem;
};
const leftovers = async () =>
  (await db.rows("SELECT table_name AS n FROM information_schema.tables WHERE table_name LIKE '\\_\\_%' ESCAPE '\\'"))
    .length;

describe("types", () => {
  test("identifiers with leading zeros stay text; everything else is promoted", async () => {
    const t = await load(fixture("leading-zeros.csv"));
    expect(types(t)).toEqual({
      MRN: "text",
      NDC: "text",
      NPI: "bigint",
      Zip: "text",
      Qty: "bigint",
      Paid: "decimal",
      FillDate: "date",
      Mixed: "text",
    });
    expect(t.rowCount).toBe(3);
    expect((await values("SELECT NDC, Zip, Qty FROM t"))[2]).toEqual(["55111068405", "10001", null]);
  });

  test("a column that looks numeric for 50,000 rows and then holds 00123 stays text", async () => {
    const rows = Array.from({ length: 50_000 }, (_, i) => `${i + 1},x`);
    const t = await load(`code,k\n${rows.join("\n")}\n00123,x\n`);
    expect(types(t).code).toBe("text");
    expect(t.rowCount).toBe(50_001);
    expect(await values("SELECT code FROM t WHERE code LIKE '00%'")).toEqual([["00123"]]);
  });

  test.each([
    ["15 digits", "999999999999999", "bigint"],
    ["16 digits", "1000000000000000", "text"],
    ["negative", "-5", "bigint"],
    ["zero", "0", "bigint"],
    ["negative zero, which a number would lose", "-0", "decimal"],
    ["plus sign", "+5", "text"],
    ["surrounding space", " 5", "text"],
    ["thousands comma", '"1,234"', "text"],
    ["four decimals", "1.2345", "decimal"],
    ["five decimals", "1.23456", "text"],
    ["leading zero before a point", "00.5", "text"],
    ["exponent", "1e5", "text"],
    ["ISO date", "2026-02-28", "date"],
    ["impossible date", "2026-02-30", "text"],
    ["two-digit year", "1/2/26", "text"],
    ["timestamp", "2026-02-28 10:11:12", "timestamp"],
    ["ISO timestamp with T", "2026-02-28T10:11:12.5", "timestamp"],
    ["seven decimals of a second", "2026-02-28 10:11:12.1234567", "text"],
    ["time zone", "2026-02-28T10:11:12Z", "text"],
    ["US time", "2/28/2026 1:05 PM", "timestamp"],
  ])("%s: %s is %s", async (_, value, type) => {
    expect(types(await load(`a,b\n${value},x\n${value},y\n`)).a).toBe(type);
  });

  test("slash dates: M/d by default with a note when ambiguous, d/M when only that fits", async () => {
    const both = await load("d,k\n1/2/2026,x\n3/4/2026,x\n");
    expect(both.columns[0]).toMatchObject({
      type: "date",
      note: "Read as M/d/yyyy. Every value would also fit d/M/yyyy.",
    });
    expect(await values("SELECT d FROM t")).toEqual([["2026-01-02"], ["2026-03-04"]]);
    const us = await load("d,k\n1/2/2026,x\n3/14/2026,x\n");
    expect(us.columns[0]).toMatchObject({ type: "date" });
    expect(us.columns[0]!.note).toBeUndefined();
    const eu = await load("d,k\n1/2/2026,x\n14/3/2026,x\n");
    expect(eu.columns[0]).toMatchObject({ type: "date", note: "Read as d/M/yyyy." });
    expect(await values("SELECT d FROM t")).toEqual([["2026-02-01"], ["2026-03-14"]]);
    expect(types(await load("d,k\n1/2/2026,x\n2026-03-04,x\n")).d).toBe("text");
  });

  test("an override shows what it would lose, then turns failures into NULL", async () => {
    const file = new Blob(["Zip,Amt\n02474,12.7\n10001,x\n"]);
    const o = { tableName: "t" };
    expect(await checkType(db, file, o, "Zip", "bigint")).toMatchObject({ nonEmpty: 2, failures: 0 });
    expect(await checkType(db, file, o, "Amt", "decimal")).toEqual({ nonEmpty: 2, failures: 1, examples: ["x"] });
    // 12.7 is not rounded to 13 behind the user's back.
    expect(await checkType(db, file, o, "Amt", "bigint")).toMatchObject({ failures: 2 });
    const t = await load(file, { typeOverrides: { Zip: "bigint", Amt: "decimal" } });
    expect(types(t)).toEqual({ Zip: "bigint", Amt: "decimal" });
    expect(await values()).toEqual([
      ["2474", "12.7000"],
      ["10001", null],
    ]);
  });
});

describe("rows that do not fit", () => {
  test("are counted with their line numbers, and nothing loads until the user decides", async () => {
    await db.rows("DROP TABLE IF EXISTS t");
    const e = await problem(load(fixture("ragged.csv")));
    expect(e).toMatchObject({ kind: "bad-rows", count: 3, lines: [3, 6, 8], goodRows: 3 });
    expect(await db.rows("SELECT 1 FROM information_schema.tables WHERE table_name = 't'")).toHaveLength(0);
    const t = await load(fixture("ragged.csv"), { skipBadRows: true });
    expect(t.rowCount).toBe(3);
    expect((await values("SELECT name, note FROM t"))[1]).toEqual(["Cy\nLine two", "ok"]);
    expect(await leftovers()).toBe(0);
  });

  test("only the first 20 line numbers are listed", async () => {
    const e = await problem(load(`a,b\n${"1\n".repeat(50)}1,2\n`));
    expect(e.count).toBe(50);
    expect(e.lines).toEqual(Array.from({ length: 20 }, (_, i) => i + 2));
  });

  test("an unclosed quote is reported, not swallowed", async () => {
    expect((await problem(load('a,b\n1,2\n3,"abc\n4,5\n'))).kind).toBe("bad-rows");
  });
});

describe("file formats", () => {
  test.each([
    ["LF", "\n"],
    ["CRLF", "\r\n"],
    ["CR", "\r"],
  ])("%s line endings", async (_, nl) => {
    const t = await load(["a,b", "1,x", "2,y", "3,z"].join(nl) + nl);
    expect(t.rowCount).toBe(3);
    expect(await values("SELECT b FROM t")).toEqual([["x"], ["y"], ["z"]]);
  });

  test("mixed line endings load, and line breaks inside quotes are kept", async () => {
    const t = await load('a,b\r\n1,"x\r\ny"\n2,y\r3,z\r\n');
    expect(t.rowCount).toBe(3);
    expect(await values("SELECT b FROM t")).toEqual([["x\r\ny"], ["y"], ["z"]]);
  });

  test.each([
    ["tab", "\t"],
    ["pipe", "|"],
    ["semicolon", ";"],
  ])("detects %s", async (_, d) => {
    const t = await load(`a${d}b\n1${d}"x, y"\n2${d}z\n`);
    expect(t.imported?.delimiter).toBe(d);
    expect(await values("SELECT b FROM t")).toEqual([["x, y"], ["z"]]);
  });

  test("detects a missing header; a header above numbers is still a header", async () => {
    expect((await load("1,Ann\n2,Bob\n")).columns.map((c) => c.name)).toEqual(["column_1", "column_2"]);
    expect((await load("id,Ann\n2,Bob\n")).rowCount).toBe(1);
    expect((await load("1,Ann\n2,Bob\n", { hasHeader: true })).columns.map((c) => c.name)).toEqual(["1", "Ann"]);
  });

  test("blank and repeated headers", async () => {
    const t = await load(fixture("dup-headers.csv"), { hasHeader: true });
    expect(t.columns.map((c) => c.name)).toEqual(["NDC", "column_2", "ndc_2", "Name", "column_5", "Name_2"]);
  });

  test("Windows-1252 is refused as UTF-8 and read correctly when chosen", async () => {
    expect((await problem(load(fixture("cp1252.csv")))).kind).toBe("encoding");
    await load(fixture("cp1252.csv"), { encoding: "windows-1252" });
    expect(await values()).toEqual([
      ["José", "Málaga"],
      ["Zoë", "Köln"],
    ]);
  });

  test("a byte order mark is not part of the first name; UTF-16 is read", async () => {
    expect((await load("\ufeffa,b\n1,2\n")).columns[0]!.name).toBe("a");
    const utf16 = Buffer.from("\ufeffa,b\né,2\n", "utf16le");
    await load(new Blob([utf16]));
    expect(await values("SELECT a FROM t")).toEqual([["é"]]);
  });

  test("empty cells are NULL; trimming is a choice", async () => {
    await load('a,b\n"", x \ny,\n');
    expect(await values()).toEqual([
      [null, " x "],
      ["y", null],
    ]);
    await load("a,b\n  , x \ny,\n", { trimText: true });
    expect(await values()).toEqual([
      [null, "x"],
      ["y", null],
    ]);
  });

  test("empty file; header only; one column with blanks", async () => {
    expect((await problem(load(""))).kind).toBe("empty");
    expect((await load("a,b\n")).rowCount).toBe(0);
    expect((await load("code\nx\n\ny\n")).rowCount).toBe(3);
  });
});
