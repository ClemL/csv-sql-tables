import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { registerServiceWorker } from "./pwa/register.ts";
import { syncThemeColor } from "./state/display.ts";
import { flushTabs, importFiles, mayLeave, startApp } from "./state/store.ts";
import "./ui/palette.css";
import "./ui/looks.css";
import "./ui/chrome.css";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
syncThemeColor();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", syncThemeColor);
void startApp();
registerServiceWorker();

window.addEventListener("beforeunload", (e) => {
  flushTabs();
  // The browser words the question itself; it only needs to know there is one.
  if (!mayLeave()) e.preventDefault();
});
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flushTabs());

// Files opened with the installed app from the file manager.
interface LaunchQueue {
  setConsumer(fn: (params: { files: readonly FileSystemHandle[] }) => void): void;
}
(window as unknown as { launchQueue?: LaunchQueue }).launchQueue?.setConsumer(({ files }) => {
  const handles = files.filter((h): h is FileSystemFileHandle => h.kind === "file");
  void Promise.all(handles.map(async (handle) => ({ handle, file: await handle.getFile() }))).then((f) =>
    importFiles(f),
  );
});
