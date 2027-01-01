import { expect, test } from "@playwright/test";
import { BIG, cell, CLAIMS, download, DRUGS, load, menu, open, run, status, table, write } from "./app.ts";

test("the sample data loads, runs and makes a table", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Try it with sample data" }).click();
  for (const [name, rows] of Object.entries({
    owners: "17",
    hospitals: "17",
    clinics: "101",
    pharmacies: "17",
    npi_registry: "19",
  }))
    await expect(table(page, name).locator(".count")).toHaveText(rows);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("F5");
  await expect(status(page)).toHaveText("18 rows");
  await expect(table(page, "#sites").locator(".count")).toHaveText("135");
  await expect(cell(page, 0, 0)).toHaveText("CVS Health");
  await page.getByRole("tab", { name: /^Result 2/ }).click();
  await expect(page.getByTestId("grid")).toContainText("02135");
});

test("the sample query opens in a new tab when the current one has text", async ({ page }) => {
  await open(page);
  await write(page, "SELECT 1");
  await page.keyboard.press("Control+Shift+p");
  await page.getByRole("combobox").fill("load the sample data");
  await page.keyboard.press("Enter");
  await expect(page.locator(".cm-content")).toContainText("Who owns what in Boston");
  await page.getByRole("tab", { name: "Query 1" }).click();
  await expect(page.locator(".cm-content")).toHaveText("SELECT 1");
});

test("the Examples menu loads the sample once and opens each query", async ({ page }) => {
  await open(page);
  const pick = async (name: string) => {
    await page.getByRole("button", { name: "Examples" }).click();
    await page.getByRole("menuitem", { name }).click();
  };
  await pick("Match NPIs");
  await expect(table(page, "npi_registry")).toBeVisible();
  await pick("Old records");
  await expect(page.locator(".cm-content")).toContainText("DATEDIFF");
  await page.keyboard.press("F5");
  await expect(status(page)).toHaveText("19 rows");
  await expect(cell(page, 0, 3)).toHaveText("2011-10-07");
  await expect(page.locator("[data-table]")).toHaveCount(5);
});

test("a query saved by name is in the Examples menu after a reload, until it is deleted", async ({ page }) => {
  await open(page);
  const examples = page.getByRole("button", { name: "Examples" });
  const save = async (sql: string) => {
    await write(page, sql);
    await examples.click();
    await page.getByRole("menuitem", { name: "Save this query" }).click();
    await page.getByLabel("Name").fill("My count");
    await expect(page.locator(".buttons button:visible")).toHaveText(["Cancel", "Save query"]);
    await page.getByRole("button", { name: "Save query" }).click();
  };
  await save("SELECT 1");
  await expect(page.getByRole("tab", { name: "My count" })).toBeVisible();
  await save("SELECT 2");
  await page.getByRole("button", { name: "Replace" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await write(page, "SELECT 3");
  await examples.click();
  await page.getByRole("menuitem", { name: "My count" }).click();
  await expect(page.locator(".cm-content")).toHaveText("SELECT 2");
  await examples.click();
  await page.getByRole("menuitem", { name: "Saved queries" }).click();
  await page.getByRole("button", { name: "Delete My count" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Queries you save are listed here")).toBeVisible();
  await page.keyboard.press("Escape");
  await examples.click();
  await expect(page.getByRole("menuitem", { name: "My count" })).toHaveCount(0);
});

test("a running query can be cancelled and the app keeps working", async ({ page }) => {
  await open(page);
  await load(page, BIG);
  await write(page, "SELECT COUNT(*) FROM big a CROSS JOIN big b WHERE a.Id * b.Id % 7 = 3;");
  await page.keyboard.press("Control+Enter");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Run/ })).toBeVisible();
  await expect(page.getByLabel("Messages", { exact: true })).toContainText(/cancel/i);
  await run(page, "SELECT COUNT(*) FROM big;");
  await expect(cell(page, 0, 0)).toHaveText("50000");
});

test("restarting the engine loads the files again", async ({ page }) => {
  await open(page);
  await load(page, CLAIMS);
  await run(page, "SELECT * INTO #t FROM claims;");
  await page.keyboard.press("Control+Shift+p");
  await page.getByRole("combobox").fill("restart engine");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/Engine restarted/)).toBeVisible();
  await expect(table(page, "claims").locator(".count")).toHaveText("5");
  await expect(table(page, "#t")).toHaveCount(0);
});

test("only the selected statement runs, and an error is marked where it is", async ({ page }) => {
  await open(page);
  await load(page, CLAIMS);
  await write(page, "SELECT Nope FROM claims;\nSELECT 7 AS Seven;");
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Shift+Home");
  await page.keyboard.press("F5");
  await expect(cell(page, 0, 0)).toHaveText("7");
  await page.keyboard.press("Control+End");
  await page.keyboard.press("F5");
  await expect(page.getByRole("alert")).toContainText("Nope");
  await expect(page.locator(".cm-lintRange-error")).toHaveText("Nope");
});

test("a refused statement names the reason", async ({ page }) => {
  await open(page);
  await load(page, CLAIMS);
  await run(page, "UPDATE claims SET Qty = 0;");
  await expect(page.getByRole("alert")).toContainText(/UPDATE/);
  await expect(table(page, "claims").locator(".count")).toHaveText("5");
});

test("sorting covers the complete result, not only the rows shown", async ({ page }) => {
  await open(page);
  await load(page, BIG);
  await run(page, "SELECT Id FROM big;");
  const head = page.getByRole("columnheader", { name: "Id" });
  await head.getByRole("button").click();
  await expect(head).toHaveAttribute("aria-sort", "ascending");
  await head.getByRole("button").click();
  await expect(head).toHaveAttribute("aria-sort", "descending");
  await expect(cell(page, 0, 0)).toHaveText("50000");
});

test("a result becomes a table", async ({ page }) => {
  await open(page);
  await load(page, BIG);
  await run(page, "SELECT * FROM big WHERE Id > 100;");
  await page.getByRole("button", { name: "Save as table" }).click();
  await page.getByLabel("Table name").fill("claims table");
  await expect(page.getByText("Use letters, digits and _")).toBeVisible();
  await page.getByLabel("Table name").fill("#kept");
  await page.getByRole("button", { name: "Create table" }).click();
  await expect(table(page, "#kept").locator(".count")).toHaveText("49,900");
});

test("a type can be changed, after a count of what would not convert", async ({ page }) => {
  await open(page);
  await load(page, { name: "mixed.csv", text: "Id,Amount\n1,10\n2,n/a\n3,30\n" });
  await menu(page, "mixed", "Import options and types…");
  await page.getByLabel("Type of Amount").selectOption("bigint");
  await expect(page.getByText("1 of 3 values do not convert and become NULL, such as ‘n/a’.")).toBeVisible();
  await page.getByRole("button", { name: "Read the file again" }).click();
  await run(page, "SELECT SUM(Amount) AS S, COUNT(*) AS N FROM mixed;");
  await expect(cell(page, 0, 0)).toHaveText("40");
  await expect(cell(page, 0, 1)).toHaveText("3");
});

test("the grid selects, counts and copies cells", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page);
  await load(page, CLAIMS);
  await run(page, "SELECT NDC, Qty FROM claims ORDER BY ClaimId;");
  await cell(page, 0, 0).click();
  await cell(page, 1, 1).click({ modifiers: ["Shift"] });
  await expect(page.getByTestId("stats")).toContainText("Count 4");
  await page.keyboard.press("Control+c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("00002323230\t30\n00002323230\t60");
  await cell(page, 0, 1).click();
  await cell(page, 4, 1).click({ modifiers: ["Shift"] });
  await expect(page.getByTestId("stats")).toContainText("Sum 125");
  await cell(page, 0, 0).click();
  await cell(page, 1, 0).click({ modifiers: ["Shift"] });
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await page.getByRole("menuitem", { name: "As an IN" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("'00002323230'");
});

test("query tabs, history and display settings are there after a reload; data is not", async ({ page }) => {
  await open(page);
  await load(page, CLAIMS);
  await run(page, "SELECT COUNT(*) AS Kept FROM claims;");
  await page.getByRole("button", { name: "New query tab" }).click();
  await write(page, "-- second tab");
  await page.getByRole("button", { name: "Display settings" }).click();
  await page.getByRole("dialog").getByText("OLED").click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "oled");
  await expect(page.locator(".cm-content")).toHaveText("-- second tab");
  await expect(page.locator("[data-table]")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Last files" })).toContainText("claims.csv was open last time.");
  await page.getByRole("button", { name: "History" }).click();
  await expect(page.getByText("SELECT COUNT(*) AS Kept FROM claims;")).toBeVisible();
});

test("leaving with an unsaved table asks first", async ({ page }) => {
  await open(page);
  await load(page, CLAIMS);
  await run(page, "SELECT * INTO #t FROM claims;");
  const asked = page.waitForEvent("dialog");
  const closing = page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await closing;
  await download(page, () => page.getByRole("button", { name: "Save #t as CSV" }).click());
  let again = false;
  page.on("dialog", () => (again = true));
  await page.reload();
  expect(again).toBe(false);
});

test("saving over a loaded file asks first, and remembered files reopen", async ({ page }) => {
  // Real file handles from the browser's private storage stand in for the dialogs.
  await page.addInitScript(() => {
    const handle = async () => (await navigator.storage.getDirectory()).getFileHandle("claims.csv", { create: true });
    Object.assign(window, { showOpenFilePicker: async () => [await handle()], showSaveFilePicker: handle });
  });
  await page.goto("/");
  await expect(status(page)).toHaveText("Ready");
  const stored = () =>
    page.evaluate(async () => {
      const dir = await navigator.storage.getDirectory();
      return (await (await dir.getFileHandle("claims.csv")).getFile()).text();
    });
  await page.evaluate(async (text) => {
    const dir = await navigator.storage.getDirectory();
    const out = await (await dir.getFileHandle("claims.csv", { create: true })).createWritable();
    await out.write(text);
    await out.close();
  }, CLAIMS.text);
  await page.getByRole("button", { name: "Add files" }).click();
  await expect(table(page, "claims").locator(".count")).toHaveText("5");
  await run(page, "SELECT TOP 1 * FROM claims ORDER BY ClaimId;");
  await page.getByRole("button", { name: "Save CSV", exact: true }).click();
  const question = page.getByRole("dialog", { name: "Overwrite claims.csv?" });
  await question.getByRole("button", { name: "Cancel" }).click();
  expect(await stored()).toBe(CLAIMS.text);
  await page.reload();
  await page.getByRole("button", { name: "Reopen last files" }).click();
  await expect(table(page, "claims").locator(".count")).toHaveText("5");
});

test("completion offers tables, and columns after an alias", async ({ page }) => {
  await open(page);
  await load(page, CLAIMS, DRUGS);
  await write(page, "SELECT  FROM drugs d");
  await page.keyboard.press("Home");
  for (let i = 0; i < 7; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.type("d.Dr");
  const list = page.locator(".cm-tooltip-autocomplete");
  await expect(list).toContainText("DrugName");
  await page.waitForTimeout(150);
  await page.keyboard.press("Enter");
  await expect(page.locator(".cm-content")).toHaveText("SELECT d.DrugName FROM drugs d");
});

test("the translated SQL is shown on request", async ({ page }) => {
  await open(page);
  await load(page, CLAIMS);
  await page.getByLabel("Show translated SQL").check();
  await run(page, "SELECT TOP 2 ISNULL(NDC, '') AS N FROM dbo.claims;");
  await page.getByRole("tab", { name: "Translated SQL" }).click();
  await expect(page.getByLabel("Translated SQL", { exact: true })).toContainText("LIMIT 2");
});

test("keys open the palette, the shortcuts and the last tab closes to a new one", async ({ page }) => {
  await open(page);
  await page.keyboard.press("F1");
  await expect(page.getByRole("dialog", { name: /shortcuts/i })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await write(page, "SELECT 1");
  await page.getByRole("button", { name: "Close Query 1" }).click();
  await page.getByRole("button", { name: "Close tab" }).click();
  await expect(page.locator(".cm-content")).not.toContainText("SELECT 1");
});
