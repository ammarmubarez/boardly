// Adds Mokafé's original menus to a running Boardly instance and puts them on the store's screens:
//   Screen 1 – Drinks  (assets/mokafe/reference/Astoria-TV1-Drinks-original.pdf)
//   Screen 2 – Food    (assets/mokafe/reference/Astoria-TV2-Food-original.pdf)
// and a suggested version of screen 1, not put on any TV ("Screen 1 – Drinks (cup sketch)": the same drinks board with
// a line sketch of Mokafé's cup and emblem faintly in the background, assets/mokafe/sketch/cup-sketch.svg).
// Both are rebuilt as editable boards in the original look (black, engraved titles, the original photos), with every
// price in a price table, so prices stay editable on the Prices pages and can differ per store. They are franchise
// menus, so any Mokafé store can show them; the store-sign green board stays available.
//
//   npm run mokafe:originals
//   STORE_NAME="Mokafé – Astoria" npm run mokafe:originals       which store's screens to set (default: see below)
//   UPDATE=1 npm run mokafe:originals                            rebuild menus that already exist (your edits to them are replaced)
//   BASE=https://menus.example.com ADMIN_EMAIL=you@x.com ADMIN_PASSWORD=... npm run mokafe:originals
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ORIGINAL_FILES, SKETCH_FILES, mokafeOriginalDrinks, mokafeOriginalFood, mokafeSuggestedHot } from "../src/lib/mokafe.ts";

const BASE = process.env.BASE || "http://localhost:3000";
const ADMIN = { email: process.env.ADMIN_EMAIL || "admin@boardly.local", password: process.env.ADMIN_PASSWORD || "admin1234" };
const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "mokafe");
const FILES = { ...Object.fromEntries(Object.entries(ORIGINAL_FILES).map(([k, f]) => [k, path.join(ASSETS, "original", f)])),
  ...Object.fromEntries(Object.entries(SKETCH_FILES).map(([k, f]) => [k, path.join(ASSETS, "sketch", f)])) };
const MENUS = [
  { name: "Screen 1 – Drinks", screen: "Screen 1 – Drinks", match: /\b1\b|drink/i, build: mokafeOriginalDrinks },
  { name: "Screen 2 – Food", screen: "Screen 2 – Food", match: /\b2\b|food/i, build: mokafeOriginalFood },
  // a suggestion: on no screen until someone picks it. It replaces an earlier, hot-drinks-only suggestion.
  { name: "Screen 1 – Drinks (cup sketch)", oldName: "Suggested – Hot Coffee", build: mokafeSuggestedHot },
];

let cookie = "";
async function call(method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { ...(body && !(body instanceof FormData) ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${data?.error ?? ""}`);
  return data;
}

await call("POST", "/api/auth/login", ADMIN);
const org = (await call("GET", "/api/orgs")).find((o) => o.name === "Mokafé Coffee House" || o.slug === "mokafe-coffee-house");
if (!org) { console.error("No Mokafé Coffee House franchise found. Run `npm run seed:mokafe` first."); process.exit(1); }

// ---- the two menus (franchise-wide)
const existing = (await call("GET", "/api/menus")).filter((m) => m.org_id === org.id && !m.location_id);
let assets = null;
async function upload() {
  const out = {};
  for (const [key, file] of Object.entries(FILES)) {
    const fd = new FormData();
    fd.append("file", new Blob([fs.readFileSync(file)], { type: "image/webp" }), `mokafe-${path.basename(file)}`);
    fd.append("orgId", org.id);
    out[key] = (await call("POST", "/api/assets", fd)).id;
  }
  return out;
}
const menuIds = [];
for (const m of MENUS) {
  let menu = existing.find((x) => x.name === m.name);
  const old = !menu && m.oldName ? existing.find((x) => x.name === m.oldName) : undefined;
  if (old) { menu = old; await call("PUT", `/api/menus/${old.id}`, { version: (await call("GET", `/api/menus/${old.id}`)).version, name: m.name }); }
  if (menu && !old && !process.env.UPDATE) { console.log(`"${m.name}" already exists — left as it is (UPDATE=1 rebuilds it).`); menuIds.push(menu.id); continue; }
  assets ??= await upload();
  if (!menu) menu = await call("POST", "/api/menus", { orgId: org.id, name: m.name, template: "blank" });
  const { version } = await call("GET", `/api/menus/${menu.id}`);
  await call("PUT", `/api/menus/${menu.id}`, { version, design: m.build(assets) });
  console.log(`${existing.includes(menu) ? "Rebuilt" : "Added"} "${m.name}"  ${BASE}/editor/${menu.id}`);
  menuIds.push(menu.id);
}

// ---- which store's screens: STORE_NAME, else the only store, else the one called "Mokafé"
const stores = await call("GET", `/api/locations?orgId=${org.id}`);
const store = process.env.STORE_NAME ? stores.find((s) => s.name === process.env.STORE_NAME)
  : stores.length === 1 ? stores[0] : stores.find((s) => s.name === "Mokafé");
if (!store) {
  console.log(`\nThe menus are ready for every Mokafé store. Pick the store whose screens should show them:\n${stores.map((s) => `  STORE_NAME="${s.name}" npm run mokafe:originals`).join("\n")}`);
  process.exit(0);
}

// screen 1 is the screen named like "1"/"Drinks" (else the first), screen 2 like "2"/"Food" (else the second);
// missing screens are added, ready for a TV to connect
const used = new Set();
for (const [i, m] of MENUS.entries()) {
  if (!m.screen) continue;
  let screen = store.screens.find((s) => !used.has(s.id) && m.match.test(s.name)) ?? store.screens.filter((s) => !used.has(s.id))[0];
  if (screen) {
    await call("PATCH", `/api/screens/${screen.id}`, { menuId: menuIds[i] });
    console.log(`${store.name} · "${screen.name}" now shows "${m.name}"`);
  } else {
    screen = await call("POST", `/api/locations/${store.id}/screens`, { name: m.screen, menuId: menuIds[i] });
    console.log(`${store.name} · added screen "${m.screen}" showing "${m.name}" (connect a TV to it with the store code)`);
  }
  used.add(screen.id);
}
console.log(`\nStore page: ${BASE}/admin/locations/${store.id}`);
