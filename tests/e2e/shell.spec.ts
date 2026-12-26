/** The menus, dialogs and settings this app shares with the owner's others. */
import { expect, type Page, test } from "@playwright/test";
import { open } from "./app.ts";

const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const more = (page: Page) => page.getByRole("button", { name: "More actions", exact: true });

test("the More actions menu runs a command, and Back closes it", async ({ page }) => {
  await open(page);
  await more(page).click();
  const menu = page.getByRole("menu", { name: "More actions" });
  await expect(menu.getByRole("menuitem", { name: /^Save the result as CSV/ })).toBeDisabled();
  await page.goBack();
  await expect(menu).toHaveCount(0);
  await more(page).click();
  await menu.getByRole("menuitem", { name: "Show translated SQL" }).click();
  await expect(page.getByRole("checkbox", { name: "Show translated SQL" })).toBeChecked();
});

test("the version opens the changelog, which Larger enlarges", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Changelog" }).click();
  const log = dialog(page, "Changelog");
  await expect(log.locator(".build-info")).toHaveText(
    /SelectInto · v\d+\.\d+\.\d+ · built .+ E[SD]T · GitHub · Vercel/,
  );
  await expect(log.getByRole("listitem")).not.toHaveCount(0);
  const before = (await log.boundingBox())!;
  await log.getByRole("button", { name: "Larger" }).click();
  await expect(log.getByRole("button", { name: "Larger" })).toHaveAttribute("aria-pressed", "true");
  expect((await log.boundingBox())!.width).toBeGreaterThan(before.width);
  await page.keyboard.press("Escape");
  await expect(log).toHaveCount(0);
});

test("every display setting is a command, and Reset stores nothing", async ({ page }) => {
  await open(page);
  const run = async (query: string) => {
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: "Search commands" }).fill(query);
    await page.keyboard.press("Enter");
    await expect(dialog(page, "Command palette")).toHaveCount(0);
  };
  const html = page.locator("html");
  await run("density cozy");
  await expect(html).toHaveAttribute("data-density", "cozy");
  await run("text size 115");
  await expect(html).toHaveAttribute("data-text", "115");
  await run("button size small");
  await expect(html).toHaveAttribute("data-buttons", "small");
  await run("header compact");
  await expect(html).toHaveAttribute("data-header", "compact");
  await run("reset display");
  for (const name of ["density", "text", "buttons", "header"])
    await expect(html).not.toHaveAttribute(`data-${name}`, /./);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /density|Size|header/.test(k)))).toEqual([]);
});

test("the browser's bar follows the theme, and Display settings offers to install the app", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("select-into:theme", '"paper"'));
  await open(page);
  const bar = () =>
    page.evaluate(() => [
      document.querySelector("meta[name=theme-color]")!.getAttribute("content"),
      getComputedStyle(document.documentElement).getPropertyValue("--panel").trim(),
    ]);
  const [paper, panel] = await bar();
  expect(paper).toBe(panel);
  await page.getByRole("button", { name: "Display settings" }).click();
  await dialog(page, "Display settings").getByRole("button", { name: "OLED" }).click();
  const [oled, black] = await bar();
  expect(oled).toBe(black);
  expect(oled).not.toBe(paper);
  await expect(page.getByRole("group", { name: "Install as an app" })).toBeVisible();
});
