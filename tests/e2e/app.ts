import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";

export interface TestFile {
  readonly name: string;
  readonly text: string;
}

/** Opens the app without the browser's file dialogs, which no test can drive, so it picks and downloads as Android does. */
export async function open(page: Page): Promise<void> {
  await page.addInitScript(() => {
    for (const name of ["showOpenFilePicker", "showSaveFilePicker"]) Reflect.deleteProperty(window, name);
  });
  await page.goto("/");
  await expect(page.getByRole("contentinfo").getByRole("status")).toHaveText("Ready", { timeout: 40_000 });
}

/** Drops files on the page in one go. */
export async function drop(page: Page, files: readonly TestFile[]): Promise<void> {
  await page.evaluate((all) => {
    const data = new DataTransfer();
    for (const f of all) data.items.add(new File([f.text], f.name, { type: "text/csv" }));
    const target = document.querySelector(".cm-content")!;
    for (const type of ["dragenter", "dragover", "drop"])
      target.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
  }, files);
}

export const table = (page: Page, name: string) => page.locator(`[data-table="${name}"]`);

/** Loads files and waits for their row counts, header line excluded. */
export async function load(page: Page, ...files: TestFile[]): Promise<void> {
  await drop(page, files);
  for (const f of files) {
    const rows = f.text.trimEnd().split("\n").length - 1;
    await expect(table(page, f.name.replace(/\.csv$/, "")).locator(".count")).toHaveText(rows.toLocaleString("en-US"));
  }
}

export async function write(page: Page, sql: string): Promise<void> {
  const editor = page.locator(".cm-content");
  await editor.focus();
  await page.keyboard.press("Control+a");
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    document
      .querySelector(".cm-content")!
      .dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, sql);
}

/** Replaces the query and runs it to the end. */
export async function run(page: Page, sql: string): Promise<void> {
  await write(page, sql);
  await page.getByRole("button", { name: /^Run/ }).click();
  await expect(page.getByRole("button", { name: /^Run/ })).toBeVisible({ timeout: 40_000 });
}

export const cell = (page: Page, row: number, col: number) => page.locator(`#cell-${row}-${col}`);
export const status = (page: Page) => page.getByRole("contentinfo").getByRole("status");

/** Runs an action that downloads and returns the file's name and text. */
export async function download(page: Page, action: () => Promise<void>): Promise<TestFile> {
  const [d] = await Promise.all([page.waitForEvent("download"), action()]);
  return { name: d.suggestedFilename(), text: await readFile(await d.path(), "utf8") };
}

export async function menu(page: Page, tableName: string, item: string): Promise<void> {
  await page.getByRole("button", { name: `Actions for ${tableName}`, exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

const rows = (n: number, row: (i: number) => string) => Array.from({ length: n }, (_, i) => row(i)).join("\n");
export const CLAIMS: TestFile = {
  name: "claims.csv",
  text: `ClaimId,NDC,Qty\n1,00002323230,30\n2,00002323230,60\n3,00093721410,10\n4,00093721410,20\n5,55111068405,5\n`,
};
export const DRUGS: TestFile = { name: "drugs.csv", text: "NDC,DrugName\n00002323230,Alpha\n55111068405,Gamma\n" };
export const BIG: TestFile = { name: "big.csv", text: `Id,Code\n${rows(50_000, (i) => `${i + 1},C${i % 7}`)}\n` };
export const LATE_ZERO: TestFile = {
  name: "late.csv",
  text: `Id,Code\n${rows(50_000, (i) => `${i},${10_000 + i}`)}\n50000,00123\n`,
};
