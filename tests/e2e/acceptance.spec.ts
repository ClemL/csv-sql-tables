// The acceptance tests of SPEC.md, section 10, in its order. Test 8 is in pwa.spec.ts and test 9 in android.spec.ts.
import { expect, test } from "@playwright/test";
import { BIG, cell, CLAIMS, download, drop, DRUGS, LATE_ZERO, load, open, run, status, table } from "./app.ts";

test("1. twenty files dropped at once all appear with their row counts", async ({ page }) => {
  await open(page);
  const files = Array.from({ length: 20 }, (_, i) => ({
    name: `file_${i + 1}.csv`,
    text: `Id,Name\n${Array.from({ length: (i + 1) * 13 }, (_, r) => `${r},N${r}`).join("\n")}\n`,
  }));
  await load(page, ...files);
  await expect(page.locator("[data-table]")).toHaveCount(20);
});

test("2. an NDC survives import, SELECT INTO, export and another import", async ({ page }) => {
  await open(page);
  await load(page, CLAIMS);
  await run(page, "SELECT NDC, Qty INTO #copy FROM claims WHERE ClaimId = 1;");
  const saved = await download(page, () => page.getByRole("button", { name: "Save #copy as CSV" }).click());
  expect(saved).toEqual({
    name: "copy.csv",
    text: expect.stringMatching(/^(\uFEFF)?NDC,Qty\r?\n00002323230,30\r?\n$/),
  });
  await load(page, { ...saved, name: "again.csv" });
  await run(page, "SELECT NDC FROM again;");
  await expect(cell(page, 0, 0)).toHaveText("00002323230");
});

test("3. a column that looks numeric for 50,000 rows and then holds 00123 stays text", async ({ page }) => {
  await open(page);
  await load(page, LATE_ZERO);
  await table(page, "late").getByRole("button", { expanded: false }).first().click();
  await expect(page.getByRole("button", { name: "Code text" })).toBeVisible();
  await run(page, "SELECT Code FROM late WHERE Id = 50000;");
  await expect(cell(page, 0, 0)).toHaveText("00123");
});

test("4. three malformed rows are reported and nothing loads until the user decides", async ({ page }) => {
  await open(page);
  await drop(page, [{ name: "bad.csv", text: "a,b\n1,2\n3\n4,5\n6,7,8\n9,10\n11\n" }]);
  const question = page.getByRole("dialog", { name: "bad.csv: 3 malformed rows" });
  await expect(question).toContainText("Lines 3, 5, 7");
  await expect(table(page, "bad")).toHaveCount(0);
  await question.getByRole("button", { name: "Load without these rows" }).click();
  await expect(table(page, "bad").locator(".count")).toHaveText("3");
});

test("5. the #totals script runs unmodified and #totals saves as a CSV", async ({ page }) => {
  await open(page);
  await load(page, CLAIMS, DRUGS);
  await run(
    page,
    `DROP TABLE IF EXISTS #totals;

SELECT c.NDC, d.DrugName, COUNT(*) AS Claims, SUM(c.Qty) AS TotalQty
INTO #totals
FROM [dbo].[claims] c
LEFT JOIN drugs d ON d.NDC = c.NDC
GROUP BY c.NDC, d.DrugName
HAVING COUNT(*) > 1;

SELECT TOP 10 NDC + ' - ' + ISNULL(DrugName, 'Unknown') AS Label, TotalQty
FROM #totals
ORDER BY TotalQty DESC;`,
  );
  await expect(cell(page, 0, 0)).toHaveText("00002323230 - Alpha");
  await expect(cell(page, 0, 1)).toHaveText("90");
  await expect(cell(page, 1, 0)).toHaveText("00093721410 - Unknown");
  await expect(table(page, "#totals").locator(".dirty")).toBeVisible();
  const saved = await download(page, () => page.getByRole("button", { name: "Save #totals as CSV" }).click());
  expect(saved.name).toBe("totals.csv");
  expect(saved.text).toContain("00002323230,Alpha,2,90");
  await expect(table(page, "#totals").locator(".dirty")).toHaveCount(0);
});

test("6. an export holds all 50,000 rows although the grid shows 10,000", async ({ page }) => {
  await open(page);
  await load(page, BIG);
  await run(page, "SELECT * FROM big;");
  await expect(status(page)).toHaveText("10,000+ rows");
  const saved = await download(page, () => page.getByRole("button", { name: "Save CSV", exact: true }).click());
  expect(saved.text.trimEnd().split("\n")).toHaveLength(50_001);
});

test("7. importing, querying and exporting contact no other origin, and the policy blocks any that try", async ({
  page,
  baseURL,
}) => {
  const away: string[] = [];
  const problems: string[] = [];
  page.on("request", (r) => {
    if (!/^(blob|data):/.test(r.url()) && new URL(r.url()).origin !== baseURL) away.push(r.url());
  });
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(e.message));
  await open(page);
  await load(page, CLAIMS, DRUGS);
  // Dates, JSON-like text and regular expressions are what DuckDB would otherwise download extensions for.
  await run(
    page,
    `SELECT GETDATE() AS Now, DATEDIFF(day, '2026-01-01', '2026-02-01') AS Days, FORMAT(CAST('2026-03-04' AS date), 'yyyy-MM-dd') AS F
FROM drugs WHERE DrugName LIKE '[a-c]%';`,
  );
  await expect(cell(page, 0, 1)).toHaveText("31");
  await download(page, () => page.getByRole("button", { name: "Save CSV", exact: true }).click());
  expect(away).toEqual([]);
  expect(problems).toEqual([]);
  const blocked = await page.evaluate(() =>
    fetch("https://example.com/").then(
      () => false,
      () => true,
    ),
  );
  expect(blocked).toBe(true);
  expect(problems.join()).toContain("Content Security Policy");
});
