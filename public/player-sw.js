/*
 * Boardly TV player: offline fallback.
 *
 * Keeps a copy of the player page, its code, fonts and the current menu's pictures and videos on the TV, so a TV that
 * is switched on while the store's internet (or Boardly) is down still shows the last menu it had instead of an error.
 * Only the player uses it (registered with scope /player); the dashboard is never cached. Menu data itself is kept by
 * the page (the TV app's storage); this only makes the page and its files load without a connection.
 */
const PAGES = "boardly-player-page";
const FILES = "boardly-player-files";
const NAV_TIMEOUT_MS = 8000;

// Save the page and the code it loads right away: the visit that installs this helper loaded them before it took over.
self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil((async () => {
    try {
      const res = await fetch("/player", { cache: "no-store" });
      if (!res.ok) return;
      const html = await res.text();
      await (await caches.open(PAGES)).put("/player", new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }));
      const files = await caches.open(FILES);
      const code = [...new Set(html.match(/\/_next\/static\/[^"'\s)\\]+/g) || [])];
      await Promise.all(code.map(async (path) => {
        try { const r = await fetch(path); if (r.ok) await files.put(new URL(path, self.location.origin).href, r); } catch {}
      }));
    } catch { /* offline right now: saved on the next visit */ }
  })());
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const isFile = (url) =>
  url.origin === self.location.origin
    ? /^\/(_next\/static\/|fonts\/|api\/assets\/|favicon)/.test(url.pathname)
    : /^(fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(url.hostname);

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (req.mode === "navigate") {
    if (url.origin === self.location.origin && url.pathname.startsWith("/player")) e.respondWith(page(req));
    return;
  }
  // "?direct=1": straight from Boardly, as if this helper weren't here (the TV's video check compares the two)
  if (url.searchParams.has("direct")) return;
  if (isFile(url)) e.respondWith(file(req, url));
  // everything else (the TV's check-ins) goes to the network as usual; the page handles being offline
});

/** The page: the network first (so updates arrive), the saved copy when there's no answer. */
async function page(req) {
  const cache = await caches.open(PAGES);
  try {
    const res = await withTimeout(fetch(req), NAV_TIMEOUT_MS);
    if (res.ok) {
      const html = await res.clone().text();
      const before = await cache.match("/player").then((r) => r && r.text());
      await cache.put("/player", new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }));
      if (before && before !== html) pruneCode(html);
      return res;
    }
    // Boardly answered with an error page (suspended, restarting): the saved page is better
    return (await cache.match("/player")) || res;
  } catch {
    const saved = await cache.match("/player");
    if (saved) return saved;
    throw new Error("offline and no saved page");
  }
}

/** Code, fonts, pictures: they never change at the same address, so a saved copy is always right. */
async function file(req, url) {
  const cache = await caches.open(FILES);
  const key = url.href;
  const range = req.headers.get("range");
  let saved = await cache.match(key);
  if (!saved) {
    if (range) {
      // a video asking for part of itself: don't save the part; it is saved whole when the menu is kept (below)
      return fetch(req);
    }
    const res = await fetch(req);
    if (res.ok || res.type === "opaque") await cache.put(key, res.clone()).catch(() => {});
    return res;
  }
  return range ? partOf(saved, range) : saved;
}

/** Answer a Range request from a whole saved file (Android TV's video player asks for ranges). */
async function partOf(res, range) {
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  const blob = await res.blob();
  if (!m) return new Response(blob, { headers: res.headers });
  const size = blob.size;
  let start = m[1] === "" ? Math.max(0, size - Number(m[2])) : Number(m[1]);
  let end = m[1] !== "" && m[2] !== "" ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  const headers = new Headers(res.headers);
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(end - start + 1));
  return new Response(blob.slice(start, end + 1), { status: 206, headers });
}

/** A new version of the page: drop saved code files it no longer uses, so old versions don't pile up on the TV. */
async function pruneCode(html) {
  const used = new Set((html.match(/\/_next\/static\/[^"'\s)\\]+/g) || []).map((p) => new URL(p, self.location.origin).href));
  if (!used.size) return;
  const cache = await caches.open(FILES);
  for (const req of await cache.keys()) {
    const u = new URL(req.url);
    if (u.origin === self.location.origin && u.pathname.startsWith("/_next/static/") && !used.has(req.url)) await cache.delete(req);
  }
}

/**
 * The page tells us the pictures and videos of the menu it is showing: save each whole, and forget pictures no
 * longer on the menu.
 */
let assetQueue = Promise.resolve();
self.addEventListener("message", (e) => {
  const d = e.data;
  if (!d || d.type !== "keep-assets" || !Array.isArray(d.urls)) return;
  const run = async () => {
    const cache = await caches.open(FILES);
    const keep = new Set();
    for (const p of d.urls) {
      try {
        const u = new URL(p, self.location.origin);
        if (u.origin === self.location.origin && u.pathname.startsWith("/api/assets/")) keep.add(u.href);
      } catch { /* ignore malformed url */ }
    }
    // prune obsolete assets first to free storage on low-capacity TV sticks before caching new ones
    for (const req of await cache.keys()) {
      if (new URL(req.url).pathname.startsWith("/api/assets/") && !keep.has(req.url)) await cache.delete(req);
    }
    for (const href of keep) {
      if (await cache.match(href)) continue;
      try {
        const res = await fetch(href);
        if (res.ok && res.status === 200) await cache.put(href, res);
      } catch { /* offline: next time */ }
    }
  };
  assetQueue = assetQueue.then(run, run);
  e.waitUntil(assetQueue);
});

function withTimeout(p, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (err) => { clearTimeout(t); reject(err); });
  });
}
