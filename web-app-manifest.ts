import type { ManifestOptions } from "vite-plugin-pwa";

export const WEB_APP_MANIFEST: Partial<ManifestOptions> = {
  id: "/",
  name: "SelectInto",
  short_name: "SelectInto",
  description: "Query CSV and Excel files with T-SQL. Everything stays on this device.",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: "#ffffff",
  theme_color: "#0969da",
  icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
  // The installed app can open these from the file manager.
  file_handlers: [
    {
      action: "/",
      accept: {
        "text/csv": [".csv"],
        "text/tab-separated-values": [".tsv"],
        "text/plain": [".txt", ".dat"],
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
        "application/vnd.ms-excel.sheet.macroEnabled.12": [".xlsm"],
      },
    },
  ],
  launch_handler: { client_mode: "focus-existing" },
};
