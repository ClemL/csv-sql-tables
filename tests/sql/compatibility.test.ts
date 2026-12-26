// Every row of SPEC.md section 5.2, run on the engine, then the differences found while building (rules R7 and R8).
import { beforeAll, describe, expect, test } from "vitest";
import { explain } from "../../src/sql/errors.ts";
import { testSession } from "../engine.ts";

let s: Awaited<ReturnType<typeof testSession>>;
beforeAll(async () => {
  s = await testSession();
  await s.create(
    "claims",
    `SELECT * FROM (VALUES
      ('00002323230', 'Ann', 3::BIGINT, DATE '2024-01-07', TIMESTAMP '2024-01-07 13:04:05.678', 'x,y'),
      ('00002323230', 'ANN', 4, DATE '2024-02-07', NULL, 'z'),
      ('111', 'Cy ', 5, NULL, NULL, NULL)) v(NDC, Who, Qty, D, Ts, Tags)`,
  );
  await s.create("drugs", "SELECT * FROM (VALUES ('00002323230', 'Aspirin'), ('111', NULL)) v(NDC, DrugName)");
});
const run = (sql: string) => s.run(sql);
const col = async (sql: string) => (await run(sql)).map((r) => r[0]);
const refuse = (sql: string) => {
  try {
    s.translate(sql);
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error(`Accepted: ${sql}`);
};

describe("section 5.2", () => {
  test("TOP n and OFFSET ... FETCH", async () => {
    expect(await col("SELECT TOP 2 Qty FROM claims ORDER BY Qty DESC")).toEqual(["5", "4"]);
    expect(await col("SELECT Qty FROM claims ORDER BY Qty OFFSET 1 ROWS FETCH NEXT 1 ROWS ONLY")).toEqual(["4"]);
  });
  test("joins, GROUP BY, HAVING, COUNT, SUM", async () => {
    expect(
      await run(
        "SELECT c.NDC, d.DrugName, COUNT(*) n, SUM(c.Qty) q FROM claims c LEFT JOIN drugs d ON d.NDC = c.NDC GROUP BY c.NDC, d.DrugName HAVING COUNT(*) > 1",
      ),
    ).toEqual([["00002323230", "Aspirin", "2", "7"]]);
  });
  test("SELECT INTO #t, FROM #t, DROP TABLE IF EXISTS #t", async () => {
    expect(s.translate("SELECT * INTO #t FROM claims")).toMatchObject({ kind: "into", into: "#t" });
    await run("SELECT * INTO #t FROM claims");
    expect(await col("SELECT COUNT(*) FROM #t")).toEqual(["3"]);
    expect(await col("SELECT #t.Qty FROM #t WHERE #t.Qty = 3")).toEqual(["3"]);
    await run("SELECT * INTO #t FROM #t WHERE Qty > 3");
    expect(await col("SELECT COUNT(*) FROM #t")).toEqual(["2"]);
    await run("DROP TABLE IF EXISTS #t, #never");
    expect(refuse("SELECT * FROM #t")).toContain("no table named #t");
  });
  test("ISNULL, LEN, DATEADD, TRY_CAST, TRY_CONVERT, STRING_AGG, CHARINDEX", async () => {
    expect(await col("SELECT ISNULL(DrugName, 'none') FROM drugs")).toEqual(["Aspirin", "none"]);
    expect(await col("SELECT LEN(NDC) FROM claims")).toEqual(["11", "11", "3"]);
    expect(await col("SELECT DATEADD(month, 1, D) FROM claims WHERE Qty = 3")).toEqual(["2024-02-07"]);
    expect(await run("SELECT TRY_CAST('x' AS int), TRY_CONVERT(int, 'x'), TRY_CAST('5' AS int)")).toEqual([
      [null, null, "5"],
    ]);
    expect(await col("SELECT STRING_AGG(DrugName, ',') FROM drugs")).toEqual(["Aspirin"]);
    expect(await col("SELECT STRING_AGG(Qty, ',') WITHIN GROUP (ORDER BY Qty DESC) FROM claims")).toEqual(["5,4,3"]);
    expect(await run("SELECT CHARINDEX('n', 'Ann'), CHARINDEX('n', 'Ann', 3), CHARINDEX('z', 'Ann', 2)")).toEqual([
      ["2", "3", "0"],
    ]);
  });
  test("WITH (NOLOCK) is dropped", async () => {
    expect(await col("SELECT COUNT(*) FROM claims WITH (NOLOCK)")).toEqual(["3"]);
  });
  test("=, LIKE and GROUP BY ignore case", async () => {
    expect(await col("SELECT Qty FROM claims WHERE Who = 'ann' ORDER BY Qty")).toEqual(["3", "4"]);
    expect(await col("SELECT Qty FROM claims WHERE Who LIKE 'aN%' ORDER BY Qty")).toEqual(["3", "4"]);
    expect(await col("SELECT Qty FROM claims WHERE Who NOT LIKE 'aN%'")).toEqual(["5"]);
    expect(await col("SELECT COUNT(*) FROM claims GROUP BY Who ORDER BY 1")).toEqual(["1", "2"]);
  });
  test("NULL sorts first ascending and last descending", async () => {
    expect(await col("SELECT D FROM claims ORDER BY D")).toEqual([null, "2024-01-07", "2024-02-07"]);
    expect(await col("SELECT D FROM claims ORDER BY D DESC")).toEqual(["2024-02-07", "2024-01-07", null]);
  });
  test("whole numbers divide to whole numbers", async () => {
    expect(await run("SELECT 5/2, -5/2, 5/2.0, SUM(Qty)/COUNT(*) FROM claims")).toEqual([["2", "-2", "2.5", "4"]]);
  });
  test("IIF", async () => {
    expect(await col("SELECT IIF(Qty > 4, 'big', 'small') FROM claims ORDER BY Qty")).toEqual([
      "small",
      "small",
      "big",
    ]);
  });
  test("R1: + joins text and adds numbers", async () => {
    expect(await col("SELECT NDC + '-' + Who FROM claims WHERE Qty = 3")).toEqual(["00002323230-Ann"]);
    expect(await col("SELECT Qty + 1 FROM claims WHERE Qty = 3")).toEqual(["4"]);
    expect(await col("SELECT NDC + Who FROM claims WHERE Qty = 5")).toEqual(["111Cy "]);
    expect(await col("SELECT Qty + 1 + '-' FROM claims WHERE Qty = 3")).toEqual(["4-"]);
    expect(await col("SELECT x + x FROM (SELECT Who AS x FROM claims WHERE Qty = 3) q")).toEqual(["AnnAnn"]);
    expect(await col("WITH q(z) AS (SELECT DrugName FROM drugs) SELECT z + z FROM q WHERE z IS NOT NULL")).toEqual([
      "AspirinAspirin",
    ]);
    expect(await col("SELECT 'a' + NULL")).toEqual([null]);
    // Text inside a literal is never touched.
    expect(await col("SELECT 'it''s + GETDATE() [dbo].x' + ' -- y'")).toEqual(["it's + GETDATE() [dbo].x -- y"]);
  });
  test("R1: an unknown type leaves + alone and says so in the error", () => {
    const t = s.translate(
      "SELECT COALESCE(z.value, z.value) + q.x FROM GENERATE_SERIES(1, 2) z, (SELECT * FROM GENERATE_SERIES(1, 2) y) q",
    );
    expect(t).toMatchObject({ kind: "select", plusHint: true });
    expect(explain("Binder Error: nothing to see", "SELECT 1", true).message).toContain("CAST one side to varchar");
  });
  test("R2: dbo is dropped, any other schema or database refused", async () => {
    expect(await col("SELECT dbo.claims.Qty FROM [dbo].[claims] WHERE claims.Qty = 3")).toEqual(["3"]);
    expect(refuse("SELECT * FROM hr.claims")).toContain("another schema");
    expect(refuse("SELECT * FROM db1.dbo.claims")).toContain("another database");
    expect(refuse("SELECT * INTO hr.x FROM claims")).toContain("dbo");
  });
  test("R3: GETDATE() is one instant for the whole run", async () => {
    expect(await run("SELECT GETDATE(), SYSDATETIME(), CURRENT_TIMESTAMP")).toEqual([
      Array(3).fill("2026-12-26 10:15:00.123"),
    ]);
    expect(await col("SELECT DATEDIFF(day, D, GETDATE()) FROM claims WHERE Qty = 3")).toEqual(["1084"]);
  });
  test("R4: CROSS APPLY and OUTER APPLY", async () => {
    const apply = (kind: string) =>
      run(
        `SELECT c.Qty, q.DrugName FROM claims c ${kind} APPLY (SELECT TOP 1 * FROM drugs d WHERE d.NDC = c.NDC AND d.DrugName = 'aspirin') q ORDER BY c.Qty`,
      );
    expect(await apply("CROSS")).toEqual([
      ["3", "Aspirin"],
      ["4", "Aspirin"],
    ]);
    expect(await apply("OUTER")).toEqual([
      ["3", "Aspirin"],
      ["4", "Aspirin"],
      ["5", null],
    ]);
    expect(
      await col("SELECT v.z FROM claims c CROSS APPLY (VALUES (c.NDC), (c.Who)) v(z) WHERE c.Qty = 5 ORDER BY z"),
    ).toEqual(["111", "Cy "]);
  });
  test.each([
    ["23", "2024-01-07", "2024-01-07"],
    ["101", "01/07/2024", "01/07/2024"],
    ["112", "20240107", "20240107"],
    ["120", "2024-01-07", "2024-01-07 13:04:05"],
    ["121", "2024-01-07", "2024-01-07 13:04:05.678"],
  ])("R5: CONVERT style %s", async (style, date, time) => {
    expect(
      await run(
        `SELECT CONVERT(varchar(30), D, ${style}), CONVERT(varchar(30), Ts, ${style}) FROM claims WHERE Qty = 3`,
      ),
    ).toEqual([[date, time]]);
  });
  test("R5: the length cuts, other styles are refused by number, and text converts to dates", async () => {
    expect(await col("SELECT CONVERT(varchar(10), Ts, 120) FROM claims WHERE Qty = 3")).toEqual(["2024-01-07"]);
    expect(refuse("SELECT CONVERT(varchar(10), D, 5) FROM claims")).toContain("style 5");
    expect(
      await run(
        "SELECT CONVERT(date, '01/02/2024', 101), TRY_CONVERT(date, 'x', 101), CONVERT(datetime, '2024-01-02', 120)",
      ),
    ).toEqual([["2024-01-02", null, "2024-01-02 00:00:00"]]);
  });
  test("R6: FORMAT date patterns; numeric formats refused", async () => {
    expect(
      await run("SELECT FORMAT(D, 'yyyy-MM'), FORMAT(Ts, 'MM/dd/yyyy HH:mm:ss') FROM claims WHERE Qty = 3"),
    ).toEqual([["2024-01", "01/07/2024 13:04:05"]]);
    for (const p of ["N0", "C", "#,##0", "0.00"])
      expect(refuse(`SELECT FORMAT(D, '${p}') FROM claims`)).toContain("FORMAT");
    expect(refuse("SELECT FORMAT(Qty, 'yyyy') FROM claims")).toContain("dates only");
  });
  test("TOP n PERCENT and UPDATE are refused in plain words", () => {
    expect(refuse("SELECT TOP 50 PERCENT * FROM claims")).toContain("PERCENT is not supported");
    expect(refuse("UPDATE a SET Qty = 1 FROM claims a JOIN drugs b ON a.NDC = b.NDC")).toContain(
      "UPDATE is not supported",
    );
  });
  test("trailing spaces make text different, unlike SQL Server (documented; Trim text at import)", async () => {
    expect(await col("SELECT COUNT(*) FROM claims WHERE Who = 'Cy'")).toEqual(["0"]);
  });
});

describe("where the engine's own answer would differ", () => {
  test("R7: DISTINCT counts, windows, UNION and REPLACE ignore case too", async () => {
    expect(await col("SELECT COUNT(DISTINCT Who) FROM claims")).toEqual(["2"]);
    expect(await run("SELECT Qty, ROW_NUMBER() OVER (PARTITION BY Who ORDER BY Qty) FROM claims ORDER BY Qty")).toEqual(
      [
        ["3", "1"],
        ["4", "2"],
        ["5", "1"],
      ],
    );
    expect(await run("SELECT Qty, SUM(Qty) OVER (PARTITION BY Who) FROM claims ORDER BY Qty")).toEqual([
      ["3", "7"],
      ["4", "7"],
      ["5", "5"],
    ]);
    expect(await run("SELECT Who FROM claims UNION SELECT 'aNN' ORDER BY Who")).toHaveLength(2);
    expect(await run("SELECT Who FROM claims UNION ALL SELECT 'aNN'")).toHaveLength(4);
    expect(await col("SELECT REPLACE('a.B.b', 'B', '$1')")).toEqual(["a.$1.$1"]);
    expect(await col("SELECT CHARINDEX('N', Who) FROM claims WHERE Qty = 3")).toEqual(["2"]);
  });
  test("LIKE character classes work", async () => {
    expect(await col("SELECT Qty FROM claims WHERE NDC LIKE '0[0-3]%[^1]' ORDER BY 1")).toEqual(["3", "4"]);
    expect(await col("SELECT Qty FROM claims WHERE Who LIKE '[b-d]_%'")).toEqual(["5"]);
  });
  test("R8: lengths, bits, dates and weekdays", async () => {
    expect(
      await run(
        "SELECT CAST('abcdef' AS varchar(3)), CAST('abc' AS nvarchar(max)), CAST(5 AS bit), LEN('ab  '), LEN(12345)",
      ),
    ).toEqual([["abc", "abc", "1", "2", "5"]]);
    expect(
      await run(
        "SELECT DATEADD(day, 1, D), DATEPART(weekday, D), DATENAME(weekday, D), DATENAME(month, D), EOMONTH(D) FROM claims WHERE Qty = 3",
      ),
    ).toEqual([["2024-01-08", "1", "Sunday", "January", "2024-01-31"]]);
  });
  test("STRING_SPLIT is a table", async () => {
    expect(await col("SELECT s.value FROM claims c CROSS APPLY STRING_SPLIT(c.Tags, ',') s ORDER BY s.value")).toEqual([
      "x",
      "y",
      "z",
    ]);
    expect(await col("SELECT value FROM STRING_SPLIT('a;b', ';') ORDER BY value")).toEqual(["a", "b"]);
  });
  test("whole numbers beyond a JavaScript number keep every digit", async () => {
    expect(await col("SELECT SUM(x) FROM (VALUES (9007199254740993), (9007199254740993)) v(x)")).toEqual([
      "18014398509481986",
    ]);
  });
  test("CTEs and names the engine reserves", async () => {
    await s.create("order", `SELECT 1 AS "limit", 'a' AS "Qualify me"`);
    expect(await run("SELECT o.[limit], [Qualify me] FROM [order] o")).toEqual([["1", "a"]]);
  });
});

describe("the guard", () => {
  test.each([
    "COPY claims TO 'x.csv'",
    "ATTACH 'x.db'",
    "INSTALL httpfs",
    "LOAD icu",
    "PRAGMA version",
    "SET memory_limit = '1GB'",
    "  /* hi */ set x = 1",
    "INSERT INTO claims VALUES (1)",
    "DELETE FROM claims",
    "WITH q AS (SELECT 1 a) DELETE FROM q",
    "MERGE INTO claims USING drugs ON 1 = 1 WHEN MATCHED THEN DELETE",
    "CREATE TABLE x (a int)",
    "TRUNCATE TABLE claims",
    "EXEC sp_who",
    "DECLARE @x int = 1",
    "SELECT @x",
    "SELECT * FROM read_csv('x.csv')",
    "SELECT * FROM (SELECT * FROM READ_PARQUET('x')) q",
    "SELECT (SELECT COUNT(*) FROM read_text('x'))",
    "SELECT * FROM claims WHERE NDC IN (SELECT content FROM read_text('x'))",
    "SELECT * FROM 'x.csv'",
    "SELECT * FROM [https://example.com/x.csv]",
    "SELECT * FROM glob('*')",
    "SELECT * FROM query('SELECT 1')",
    "SELECT * FROM duckdb_settings()",
    "SELECT getenv('HOME')",
    "SELECT * FROM information_schema.tables",
    "SELECT * FROM claims CROSS APPLY read_csv(claims.NDC) q",
    "WITH q AS (SELECT * FROM read_csv('x')) SELECT * FROM q",
  ])("refuses %s", (sql) => {
    expect(refuse(sql).length).toBeGreaterThan(10);
  });
  test("the refused words are fine inside text and names", async () => {
    expect(await col("SELECT 'COPY x; read_csv(1)' AS [update]")).toEqual(["COPY x; read_csv(1)"]);
  });
});

describe("errors speak about the T-SQL", () => {
  const failure = async (sql: string) => {
    const t = s.translate(sql);
    try {
      await s.db.rows(`DESCRIBE ${t.duckSql}`);
    } catch (e) {
      return explain((e as Error).message, sql);
    }
    throw new Error("It ran.");
  };
  test("unknown column, with its place", async () => {
    const sql = "SELECT Qtyy FROM claims";
    const e = await failure(sql);
    expect(e.message).toContain("Qtyy");
    expect(sql.slice(e.start, e.end)).toBe("Qtyy");
  });
  test("missing GROUP BY, ambiguous names, unknown functions", async () => {
    expect((await failure("SELECT NDC FROM claims GROUP BY Who")).message).toContain("not in GROUP BY");
    expect((await failure("SELECT NDC FROM claims c JOIN drugs d ON 1 = 1")).message).toContain("more than one table");
    expect((await failure("SELECT NOPE_FN(Who) FROM claims")).message).toContain("NOPE_FN is not available");
  });
  test("no DuckDB text leaks into the common ones", async () => {
    for (const q of [
      "SELECT Qtyy FROM claims",
      "SELECT NDC FROM claims GROUP BY Who",
      "SELECT NOPE_FN(Who) FROM claims",
    ])
      expect((await failure(q)).message).not.toMatch(/Binder|Catalog|LINE 1|ANY_VALUE/);
  });
  test("syntax errors and a missing semicolon", () => {
    expect(refuse("SELECT 1 SELECT 2")).toContain("second statement");
    expect(refuse("SELECT a FROM")).toContain("Expected table name");
  });
});

describe("casting to whole numbers", () => {
  test("cuts decimals off instead of rounding", async () => {
    expect(
      await run(
        "SELECT CAST(2.7 AS int), CAST(-2.7 AS bigint), CONVERT(int, 2.7), TRY_CAST(2.7 AS smallint), CAST(7 AS tinyint)",
      ),
    ).toEqual([["2", "-2", "2", "2", "7"]]);
    expect(await col("SELECT CAST(Qty / 2.0 AS int) FROM claims ORDER BY Qty")).toEqual(["1", "2", "2"]);
    expect(await col("SELECT CAST(x AS int) FROM (SELECT COALESCE(2.7, NULL) AS x) q")).toEqual(["2"]);
    expect(await col("SELECT CAST(CAST(9007199254740993 AS bigint) AS bigint)")).toEqual(["9007199254740993"]);
  });
  test("refuses text with decimals", async () => {
    expect(await run("SELECT TRY_CAST('2.7' AS int), TRY_CONVERT(int, '2.7'), CAST(' 42 ' AS int)")).toEqual([
      [null, null, "42"],
    ]);
    await expect(run("SELECT CAST('2.7' AS int)")).rejects.toThrow("not a whole number");
  });
  test("CONVERT cuts text as CAST does", async () => {
    expect(await col("SELECT CONVERT(varchar(2), 'abc')")).toEqual(["ab"]);
  });
  test("dividing by zero gives NULL, a documented difference", async () => {
    expect(await col("SELECT 1/0")).toEqual([null]);
  });
});
