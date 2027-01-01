// Whole scripts on the real engine: variables, the warnings about SQL Server, and the column profile.
import { beforeAll, describe, expect, test } from "vitest";
import { profileSql } from "../../src/sql/profile.ts";
import { runScript } from "../../src/state/queryService.ts";
import { written } from "../../src/sql/names.ts";
import { polyglot, testEngine } from "../engine.ts";

let t: Awaited<ReturnType<typeof testEngine>>;
beforeAll(async () => {
  t = await testEngine();
  await t.load(
    "fills",
    `SELECT * FROM (VALUES
      ('00002323230', 'Ann', 30::BIGINT, 2::BIGINT, 1.50::DECIMAL(18,4), DATE '2026-01-05'),
      ('00002323230', 'ann', 61, 0, 2.25, DATE '2026-02-05'),
      ('00093721410', 'Bob ', 10, 3, NULL, DATE '2026-03-05'),
      (NULL, 'Cy', 5, 1, 4, NULL)) v(NDC, [Who], Qty, Packs, Cost, Filled)`.replace("[Who]", '"Who"'),
  );
  await t.load("clean", "SELECT * FROM (VALUES ('a', 1::BIGINT), ('B', 2)) v(Code, N)");
});
const script = (sql: string) =>
  runScript(sql, { engine: t.engine, polyglot, signal: new AbortController().signal, now: new Date(2026, 11, 26, 10) });
const rows = async (sql: string) => {
  const o = await script(sql);
  const bad = o.messages.find((m) => m.kind === "error");
  if (bad) throw new Error(bad.text);
  return o.results.at(-1)!.set.rows;
};
const value = async (sql: string) => (await rows(sql))[0]![0];
const failure = async (sql: string) => {
  const o = await script(sql);
  expect(o.status).toBe("error");
  return { text: o.messages.at(-1)!.text, at: sql.slice(o.errorAt!.start, o.errorAt!.end) };
};
const warnings = async (sql: string) => {
  const o = await script(sql);
  expect(o.messages.filter((m) => m.kind === "error")).toEqual([]);
  return o.messages.filter((m) => m.kind === "warning").map((m) => m.text);
};

describe("variables", () => {
  test("a script as SQL Server Management Studio has it, without semicolons", async () => {
    const o = await script(`SET NOCOUNT ON
      DECLARE @From date = '20260101', @To date -- the first quarter
      SET @To = DATEADD(month, 2, @From)
      DECLARE @Ndc varchar(11) = '00002323230'
      SELECT Qty FROM fills WHERE Filled >= @From AND Filled < @To AND NDC = @ndc ORDER BY Qty
      GO`);
    expect(o.status).toBe("ok");
    expect(o.results[0]!.set.rows).toEqual([["30"], ["61"]]);
    expect(o.messages.slice(0, 3).map((m) => m.text)).toEqual([
      "@From is 2026-01-01.",
      "@To is 2026-03-01.",
      "@Ndc is 00002323230.",
    ]);
  });
  test("every type holds its value, and NULL until it is set", async () => {
    for (const [type, given, kept] of [
      ["int", "'42'", "42"],
      ["int", "2.7", "2"],
      ["bigint", "-9007199254740993", "-9007199254740993"],
      ["bit", "5", "1"],
      ["decimal(10, 2)", "1.005", "1.01"],
      ["float", "0.1", "0.1"],
      ["varchar(3)", "'abcdef'", "abc"],
      ["varchar", "'abc'", "a"],
      ["nvarchar(max)", "N'it''s; a -- GO'", "it's; a -- GO"],
      ["varchar(20)", "'0012'", "0012"],
      ["date", "'1/31/2026'", "2026-01-31"],
      ["datetime", "'20260131 10:30:00'", "2026-01-31 10:30:00"],
      ["datetime", "GETDATE()", "2026-12-26 10:00:00"],
      ["int", "(SELECT MAX(Qty) FROM fills)", "61"],
    ])
      expect([type, given, await value(`DECLARE @v ${type} = ${given}; SELECT @v`)]).toEqual([type, given, kept]);
    expect(await value("DECLARE @v int SELECT ISNULL(@v, 7)")).toBe("7");
  });
  test("SET changes a value, also with += and from itself", async () => {
    expect(await value("DECLARE @n int = 1; SET @n += 2 * 3 SET @n = @n * 10 SELECT @n")).toBe("70");
    expect(await value("DECLARE @s varchar(9) = 'a'; SET @s += 'b' SELECT @s + 'c'")).toBe("abc");
  });
  test("they work where a literal does", async () => {
    expect(await rows("DECLARE @n int = 2; SELECT TOP (@n) Qty FROM fills ORDER BY Qty")).toEqual([["5"], ["10"]]);
    expect(
      await rows("DECLARE @n int = 3; SELECT Qty FROM fills ORDER BY Qty OFFSET @n ROWS FETCH NEXT @n ROWS ONLY"),
    ).toEqual([["61"]]);
    expect(await value("DECLARE @p varchar(9) = '[a]%'; SELECT COUNT(*) FROM fills WHERE Who LIKE @p")).toBe("2");
    expect(await value("DECLARE @d date = '2026-01-05'; SELECT CONVERT(varchar(10), @d, 101)")).toBe("01/05/2026");
    expect(await value("DECLARE @l varchar(9) = 'x,y'; SELECT COUNT(*) FROM STRING_SPLIT(@l, ',')")).toBe("2");
    expect(await value("DECLARE @a int = 7, @b int = 2; SELECT @a / @b")).toBe("3");
    await script("DECLARE @n int = 20; SELECT Qty INTO #big FROM fills WHERE Qty > @n");
    expect(await value("SELECT COUNT(*) FROM #big")).toBe("2");
  });
  test("what cannot work says so, in its place", async () => {
    expect(await failure("SELECT Qty FROM fills WHERE Qty > @n")).toMatchObject({ at: "@n" });
    expect((await failure("DECLARE @n int = 1\nGO\nSELECT @n")).text).toContain("@n is not declared");
    expect((await failure("DECLARE @n int; DECLARE @N int")).text).toContain("already declared");
    expect((await failure("SET @n = 1")).text).toContain("not declared");
    expect((await failure("DECLARE @t TABLE (a int)")).text).toContain("INTO #name");
    expect((await failure("DECLARE @x xml = '<a/>'")).text).toContain("xml");
    expect((await failure("DECLARE @n int; SELECT @n = COUNT(*) FROM fills")).text).toContain("SET @n = (SELECT");
    expect((await failure("SET ROWCOUNT 5")).text).toContain("This SET");
    expect((await failure("SELECT @@ROWCOUNT")).text).toContain("@@ROWCOUNT");
    expect(await failure("DECLARE @a int = 1, @b int = 'x1'")).toMatchObject({ at: "@b int = 'x1'" });
    expect(await failure("DECLARE @a int = (SELECT MAX(Nope) FROM fills)")).toMatchObject({ at: "Nope" });
    expect((await failure("UPDATE fills SET Qty = 1")).text).toContain("UPDATE");
  });
});

describe("warnings where SQL Server gives another result", () => {
  test("a division by 0, only when one happened", async () => {
    const q = "SELECT Who, Qty / Packs AS Each FROM fills";
    expect((await warnings(q)).join()).toContain("divided by 0");
    expect((await rows(`${q} ORDER BY Qty`)).map((r) => r[1])).toEqual(["5", "3", "15", null]);
    expect((await warnings("SELECT SUM(Qty) % SUM(0) FROM fills")).join()).toContain("divided by 0");
    expect((await warnings("SELECT Qty / Packs AS Each INTO #each FROM fills")).join()).toContain("divided by 0");
    expect(await value("SELECT COUNT(*) FROM #each")).toBe("4");
    for (const fine of [
      "SELECT Qty / NULLIF(Packs, 0) FROM fills",
      "SELECT Qty / 2, Qty % 7 FROM fills",
      "SELECT CASE WHEN Packs <> 0 THEN Qty / Packs END FROM fills",
      "SELECT SUM(Qty) / SUM(Packs), 100.0 * SUM(Qty) / SUM(SUM(Qty)) OVER () FROM fills",
    ])
      expect([fine, await warnings(fine)]).toEqual([fine, []]);
  });
  test("AVG of whole numbers, not of decimals", async () => {
    for (const q of [
      "SELECT AVG(Qty) FROM fills",
      "SELECT AVG(f.Qty * 2) OVER () FROM fills f",
      "WITH c AS (SELECT Qty AS q FROM fills) SELECT AVG(q) FROM c",
      "SELECT AVG(n) FROM (SELECT COUNT(*) AS n FROM fills GROUP BY Qty) x",
    ])
      expect([q, (await warnings(q)).length]).toEqual([q, 1]);
    for (const q of ["SELECT AVG(Cost) FROM fills", "SELECT AVG(1.0 * Qty) FROM fills"])
      expect([q, await warnings(q)]).toEqual([q, []]);
  });
  test("text compared where values end in spaces", async () => {
    for (const q of [
      "SELECT * FROM fills WHERE Who = 'Bob'",
      "SELECT Who, COUNT(*) AS n FROM fills GROUP BY Who",
      "SELECT DISTINCT Who FROM fills",
      "SELECT f.Qty FROM fills f JOIN clean c ON c.Code = f.Who",
    ])
      expect([q, (await warnings(q)).join().startsWith("fills.Who has values that end in spaces")]).toEqual([q, true]);
    for (const q of [
      "SELECT Who FROM fills",
      "SELECT * FROM fills WHERE NDC = '1'",
      "SELECT * FROM clean WHERE Code = 'A'",
    ])
      expect([q, await warnings(q)]).toEqual([q, []]);
  });
  test("EXCEPT on text, text + number, = '' and weeks", async () => {
    expect((await warnings("SELECT Who FROM fills EXCEPT SELECT Code FROM clean")).join()).toContain("EXCEPT compares");
    expect(await warnings("SELECT Qty FROM fills INTERSECT SELECT N FROM clean")).toEqual([]);
    expect((await warnings("SELECT NDC + 5 FROM fills")).join()).toContain("joined them as text");
    expect(await warnings("SELECT NDC + CAST(Qty AS varchar(9)) FROM fills")).toEqual([]);
    expect((await warnings("SELECT Qty FROM fills WHERE NDC = ''")).join()).toContain("IS NULL");
    expect(await warnings("SELECT Qty FROM fills WHERE ISNULL(NDC, '') = ''")).toEqual([]);
    for (const f of ["DATEPART(week, Filled)", "DATEDIFF(week, Filled, GETDATE())", "DATEPART(wk, Filled)"])
      expect([f, (await warnings(`SELECT ${f} FROM fills`)).length]).toEqual([f, 1]);
    expect(await warnings("SELECT DATEPART(month, Filled), DATEDIFF(day, Filled, GETDATE()) FROM fills")).toEqual([]);
  });
  test("one warning is given once, and a repeated check is remembered", async () => {
    expect(await warnings("SELECT AVG(Qty) FROM fills; SELECT AVG(Packs) FROM fills")).toHaveLength(1);
    t.log.length = 0;
    await script("SELECT Qty FROM fills WHERE Who = 'Ann'");
    expect(t.log).toHaveLength(1);
  });
});

test("the profile has a row for each column", async () => {
  await t.load("odd", `SELECT 1::BIGINT AS "Order", 'x' AS "it's [new] %", NULL::VARCHAR AS "Empty"`);
  const info = (await t.engine.listTables()).find((x) => x.name === "fills")!;
  expect(await rows(profileSql(info, written))).toEqual([
    ["1", "NDC", "text", "3", "1", "2", "00002323230", "00093721410", "00002323230 (2), 00093721410 (1)"],
    ["2", "Who", "text", "4", "0", "3", "Ann", "Cy", expect.stringMatching(/^ann \(2\), /i)],
    ["3", "Qty", "bigint", "4", "0", "4", "5", "61", "10 (1), 30 (1), 5 (1)"],
    ["4", "Packs", "bigint", "4", "0", "4", "0", "3", "0 (1), 1 (1), 2 (1)"],
    ["5", "Cost", "decimal", "3", "1", "3", "1.5000", "4.0000", "1.5000 (1), 2.2500 (1), 4.0000 (1)"],
    [
      "6",
      "Filled",
      "date",
      "3",
      "1",
      "3",
      "2026-01-05",
      "2026-03-05",
      "2026-01-05 (1), 2026-02-05 (1), 2026-03-05 (1)",
    ],
  ]);
  const odd = (await t.engine.listTables()).find((x) => x.name === "odd")!;
  expect((await rows(profileSql(odd, written))).map((r) => [r[1], r[3], r[8]])).toEqual([
    ["Order", "1", "1 (1)"],
    ["it's [new] %", "1", "x (1)"],
    ["Empty", "0", null],
  ]);
});
