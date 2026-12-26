/// <reference types="vitest/config" />
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { SECURITY_HEADERS } from "./security-headers.ts";
import { WEB_APP_MANIFEST } from "./web-app-manifest.ts";

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };

export default defineConfig({
  // Shown in the status bar and the changelog.
  define: { __APP_VERSION__: JSON.stringify(version), __BUILT_AT__: JSON.stringify(new Date().toISOString()) },
  plugins: [
    react(),
    // A hand-written service worker (src/sw.ts) with the build's file list injected. The two Wasm files are in it, so
    // the app works offline after the first visit.
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      injectRegister: false,
      registerType: "prompt",
      manifest: WEB_APP_MANIFEST,
      injectManifest: {
        rollupFormat: "iife",
        globPatterns: ["**/*.{js,css,html,svg,png,webmanifest,wasm}"],
        maximumFileSizeToCacheInBytes: 48 * 1024 * 1024,
      },
      devOptions: { enabled: false },
    }),
  ],
  optimizeDeps: { exclude: ["@polyglot-sql/sdk"] },
  build: { target: "es2022", sourcemap: false, chunkSizeWarningLimit: 1200 },
  // `npm run preview` serves the production headers, so the browser tests run under the real policy.
  preview: { headers: { ...SECURITY_HEADERS } },
  test: { include: ["tests/{unit,sql}/**/*.test.ts"], environment: "node", testTimeout: 30_000 },
});
