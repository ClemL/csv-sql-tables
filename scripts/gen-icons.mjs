// Draws the PNG icons from public/favicon.svg with Playwright's Chromium: npm run icons
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const svg = readFileSync("public/favicon.svg", "utf8");
const executablePath = process.env.CHROMIUM_PATH || undefined;
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const page = await browser.newPage();
const draw = async (name, size, { pad = 0, square = false } = {}) => {
  await page.setViewportSize({ width: size, height: size });
  const art = square ? svg.replace('rx="14"', "") : svg;
  const bg = pad ? "#0969da" : "transparent";
  await page.setContent(
    `<style>*{margin:0}body{background:${bg};display:grid;place-items:center;height:100vh}svg{width:${size * (1 - pad)}px;height:${size * (1 - pad)}px;display:block}</style>${art}`,
  );
  await page.screenshot({ path: `public/${name}.png`, omitBackground: true });
};
await draw("icon-192", 192);
await draw("icon-512", 512);
await draw("icon-maskable-512", 512, { pad: 0.2, square: true });
await draw("apple-touch-icon", 180, { square: true });
await browser.close();
