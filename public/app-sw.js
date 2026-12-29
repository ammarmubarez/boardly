/*
 * Boardly dashboard: a friendly "no internet" page.
 *
 * An app opened from the iPad's Home Screen has no address bar or reload button, so a failed page would leave someone
 * stuck. When a dashboard page can't be reached this shows /offline.html, which goes on by itself once the connection is
 * back. Nothing else is kept: no store, menu or sign-in data. The TV player has its own helper (player-sw.js).
 */
const CACHE = "boardly-app-1";
self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.add(new Request("/offline.html", { cache: "reload" }))));
});
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("boardly-app-") && k !== CACHE) await caches.delete(k);
})()));
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.mode !== "navigate" || req.method !== "GET") return;
  if (!/^\/(admin|editor|login|password)?(\/|$)/.test(new URL(req.url).pathname)) return;
  e.respondWith(fetch(req).catch(async (err) => (await caches.match("/offline.html")) || Promise.reject(err)));
});
