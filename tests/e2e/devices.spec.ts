// The owner's screens, in CSS pixels. If Display settings, "This screen", reports others on a real device, correct these.
import { expect, test } from "@playwright/test";
import { cell, CLAIMS, load, open, run } from "./app.ts";

const SCREENS = {
  "OnePlus Open, folded": [425, 946],
  "OnePlus Open, unfolded": [864, 930],
  "Galaxy Tab S Ultra, portrait": [924, 1480],
  "Galaxy Tab S Ultra, landscape": [1480, 924],
} as const;

for (const [name, [width, height]] of Object.entries(SCREENS))
  for (const textSize of ["100", "130"])
    test(`${name} at text size ${textSize}: everything fits`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.addInitScript((size) => {
        if (size !== "100") localStorage.setItem("select-into:textSize", JSON.stringify(size));
      }, textSize);
      await open(page);
      const narrow = width < 700;
      if (narrow) await expect(page.getByRole("navigation", { name: "Tables" })).toBeHidden();
      await load(page, CLAIMS);
      await run(page, "SELECT * FROM claims ORDER BY ClaimId;");
      await expect(cell(page, 0, 0)).toBeVisible();
      const overflow = await page.evaluate(() => {
        const wide = document.documentElement.scrollWidth - window.innerWidth;
        const cut = [...document.querySelectorAll<HTMLElement>("button, input, select")]
          .filter((e) => e.checkVisibility() && !e.closest(".grid, .table-scroll, .tables, [role=tablist]"))
          .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 || e.getBoundingClientRect().left < -1)
          .map((e) => e.getAttribute("aria-label") ?? e.textContent);
        return { wide, cut };
      });
      expect(overflow).toEqual({ wide: 0, cut: [] });
      for (const [button, close] of [
        ["Display settings", "Escape"],
        ["Help", "Escape"],
        ["Changelog", "Escape"],
      ] as const) {
        await page.getByRole("button", { name: button, exact: true }).click();
        const box = (await page.getByRole("dialog").boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
        await page.keyboard.press(close);
      }
    });
