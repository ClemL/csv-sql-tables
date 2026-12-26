import { expect, test } from "@playwright/test";
import { cell, CLAIMS, load, open, run } from "./app.ts";

test.use({ serviceWorkers: "allow" });

test("8. after the first visit the app loads and runs a query offline", async ({ page, context }) => {
  await open(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("contentinfo").getByRole("status")).toHaveText("Ready");
  await load(page, CLAIMS);
  await run(page, "SELECT SUM(Qty) AS S FROM claims;");
  await expect(cell(page, 0, 0)).toHaveText("125");
});
