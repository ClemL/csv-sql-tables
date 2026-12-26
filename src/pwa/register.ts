// The service worker, with updates that wait for the user: a new version reloads the page, which closes every table.
import { useApp } from "../state/store.ts";

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const start = async () => {
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => null);
    // Private windows and some policies refuse service workers; the app still works online.
    if (!reg) return;
    const offer = (w: ServiceWorker | null) => {
      if (w && navigator.serviceWorker.controller) useApp.setState({ update: w });
    };
    offer(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w?.addEventListener("statechange", () => w.state === "installed" && offer(w));
    });
    // The first worker also takes control; only one the user asked for reloads.
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (useApp.getState().update) location.reload();
    });
  };
  if (document.readyState === "complete") void start();
  else window.addEventListener("load", () => void start(), { once: true });
}
