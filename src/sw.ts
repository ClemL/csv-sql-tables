// Service worker: keeps the app's own files, both Wasm modules included, so later visits work offline. It fetches
// nothing else and never sees a CSV. It never activates a new version on its own (src/pwa/register.ts).
/// <reference lib="webworker" />
export {}; // A module, so that `self` can be declared below.

interface Entry {
  readonly url: string;
  readonly revision: string | null;
}
declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Entry[] };

const CACHE = "select-into-app";
const entries = self.__WB_MANIFEST;
const scope = self.registration.scope;
/** Files without a hash in their name carry their revision in the key, so versions do not collide. */
const keyOf = (e: Entry) => {
  const u = new URL(e.url, scope);
  if (e.revision) u.searchParams.set("__rev", e.revision);
  return u.href;
};
const keys = new Map(entries.map((e) => [new URL(e.url, scope).href, keyOf(e)]));
const shell = keys.get(new URL("index.html", scope).href);

async function keep(cache: Cache, key: string, e: Entry, mode: RequestCache): Promise<void> {
  const res = await fetch(new URL(e.url, scope), { cache: mode });
  if (!res.ok) throw new Error(`Could not cache ${e.url}: ${res.status}`);
  // A redirected response cannot answer a navigation, so it is copied into a plain one.
  await cache.put(key, res.redirected ? new Response(await res.blob(), { headers: res.headers }) : res);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const have = new Set((await cache.keys()).map((r) => r.url));
      for (const e of entries) {
        const key = keyOf(e);
        if (have.has(key)) continue;
        // Hashed files may come from the browser's cache: the page has just downloaded the large ones. While the page is
        // still writing one there, reading it can fail, which would cancel the whole installation, so it is fetched again.
        await keep(cache, key, e, e.revision ? "reload" : "default").catch(() => keep(cache, key, e, "no-store"));
      }
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set(entries.map(keyOf));
      const cache = await caches.open(CACHE);
      for (const r of await cache.keys()) if (!keep.has(r.url)) await cache.delete(r);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if ((event.data as { type?: string } | null)?.type === "SKIP_WAITING") void self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  url.search = "";
  const key = request.mode === "navigate" ? shell : keys.get(url.href);
  if (key) event.respondWith(caches.match(key, { cacheName: CACHE }).then((hit) => hit ?? fetch(request)));
});
