// Excel workbooks, variables, warnings and the column profile, as a user meets them.
import { expect, test, type Page } from "@playwright/test";
import { cell, CLAIMS, download, load, menu, open, run, status, table } from "./app.ts";

async function add(page: Page, ...names: string[]) {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "Add files" }).click(),
  ]);
  await chooser.setFiles(names.map((n) => `tests/fixtures/${n}`));
}

test("a workbook becomes a table for each visible sheet, starting at the row with the names", async ({ page }) => {
  await open(page);
  await add(page, "book.xlsx");
  await page.getByRole("button", { name: "Start at row 4" }).click();
  await expect(table(page, "book_Price_list").locator(".count")).toHaveText("4");
  await expect(table(page, "book_Owners").locator(".count")).toHaveText("2");
  await expect(page.getByText("hidden sheet not loaded: Secret")).toBeVisible();
  await expect(page.locator("[data-table]")).toHaveCount(2);
  await run(page, "SELECT NDC, [Unit cost] FROM book_Price_list WHERE NDC = '00002323230';");
  await expect(cell(page, 0, 0)).toHaveText("00002323230");
  await expect(cell(page, 0, 1)).toHaveText("0.123456");
});

test("the starting row and the types of a sheet can be changed", async ({ page }) => {
  await open(page);
  await add(page, "book.xlsx");
  await page.getByRole("button", { name: "Start at row 1" }).click();
  await expect(table(page, "book_Price_list").locator(".count")).toHaveText("7");
  await menu(page, "book_Price_list", "Import options and types…");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Delimiter")).toHaveCount(0);
  const row = dialog.getByLabel("Table starts at row");
  await row.fill("99");
  await expect(dialog.getByText("The first row is between 1 and 8.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Read the file again" })).toBeDisabled();
  await row.fill("4");
  await dialog.getByRole("button", { name: "Read the file again" }).click();
  await expect(table(page, "book_Price_list").locator(".count")).toHaveText("4");
  await menu(page, "book_Price_list", "Import options and types…");
  await page.getByLabel("Type of Qty").selectOption("decimal");
  await expect(page.getByText("All 3 values convert.")).toBeVisible();
});

test("remembered sheets come back once each, without asking again", async ({ page }) => {
  await open(page);
  await add(page, "book.xlsx");
  await page.getByRole("button", { name: "Start at row 4" }).click();
  await expect(table(page, "book_Owners")).toBeVisible();
  await page.reload();
  await expect(status(page)).toHaveText("Ready");
  await expect(page.getByText("book.xlsx was open last time.")).toBeVisible();
  await page.getByRole("button", { name: "Reopen last files" }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "Choose files" }).click(),
  ]);
  await chooser.setFiles("tests/fixtures/book.xlsx");
  await expect(table(page, "book_Price_list").locator(".count")).toHaveText("4");
  await expect(table(page, "book_Owners").locator(".count")).toHaveText("2");
  await expect(page.locator("[data-table]")).toHaveCount(2);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a script with variables runs, and its warnings are counted on the Messages tab", async ({ page }) => {
  await open(page);
  await load(page, CLAIMS);
  await run(page, "DECLARE @min int = 10\nSELECT AVG(Qty) AS a, SUM(Qty) / SUM(0) AS z FROM claims WHERE Qty > @min");
  await expect(cell(page, 0, 0)).toHaveText(/^36\.6/);
  await page.getByRole("tab", { name: "Messages (2 warnings)" }).click();
  await expect(page.getByLabel("Messages", { exact: true })).toContainText("@min is 10.");
  await expect(page.getByText("May differ from SQL Server:")).toHaveCount(2);
  await run(page, "SELECT Qty FROM claims");
  await expect(page.getByRole("tab", { name: "Messages", exact: true })).toBeVisible();
});

test("profiling a table gives a row for each column, which can be saved", async ({ page }) => {
  await open(page);
  await load(page, CLAIMS);
  await menu(page, "claims", "Profile columns");
  await expect(page.getByRole("tab", { name: "Profile of claims" })).toBeVisible();
  await expect(cell(page, 1, 1)).toHaveText("NDC");
  await expect(cell(page, 1, 8)).toContainText("00002323230 (2), 00093721410 (2)");
  const saved = await download(page, () => page.getByRole("button", { name: "Save CSV", exact: true }).click());
  expect(saved.text.split("\n")[0]).toBe(
    "No,ColumnName,DataType,Filled,Blank,DistinctValues,Lowest,Highest,MostCommon",
  );
});
