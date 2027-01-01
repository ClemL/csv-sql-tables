import { expect, test } from "@playwright/test";
import { cell, CLAIMS, download, open, run, table } from "./app.ts";

test("9. on a phone a file is picked, queried and downloaded", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Tables", exact: true }).tap();
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("navigation", { name: "Tables" }).getByRole("button", { name: "Add files" }).tap(),
  ]);
  await chooser.setFiles({
    name: "claims.csv",
    mimeType: "text/comma-separated-values",
    buffer: Buffer.from(CLAIMS.text),
  });
  await expect(table(page, "claims").locator(".count")).toHaveText("5");
  await page.goBack();
  await expect(page.locator(".scrim")).toHaveCount(0);
  await run(page, "SELECT NDC, SUM(Qty) AS Q FROM claims GROUP BY NDC ORDER BY NDC;");
  await expect(cell(page, 0, 0)).toHaveText("00002323230");
  const saved = await download(page, () => page.getByRole("button", { name: "Save CSV", exact: true }).tap());
  expect(saved.text).toContain("00002323230,90");
});
