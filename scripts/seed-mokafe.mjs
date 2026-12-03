// Creates Mokafé Coffee House in a running Boardly instance: franchise, store, uploaded brand images,
// the TV 1 drinks menu, and sets that menu as the store's default.
//
//   npm run seed:mokafe
//   BASE=https://menus.example.com ADMIN_EMAIL=you@x.com ADMIN_PASSWORD=... npm run seed:mokafe
//
// Optional: STORE_NAME="Mokafé – Dearborn"  OWNER_EMAIL=owner@x.com OWNER_PASSWORD=min-8-chars
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mokafeDesign } from "../src/lib/mokafe.ts";

const BASE = process.env.BASE || "http://localhost:3000";
const ADMIN = { email: process.env.ADMIN_EMAIL || "admin@boardly.local", password: process.env.ADMIN_PASSWORD || "admin1234" };
const STORE_NAME = process.env.STORE_NAME || "Mokafé";
const ORG_NAME = "Mokafé Coffee House";
const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "mokafe");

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

const existing = (await call("GET", "/api/orgs")).find((o) => o.name === "Mokafé Coffee House" || o.slug === "mokafe-coffee-house");
if (existing) {
  console.error(`"${ORG_NAME}" already exists (${BASE}/admin/orgs/${existing.id}). Edit its menu in the editor, or delete the franchise first to re-seed.`);
  process.exit(1);
}

const org = await call("POST", "/api/orgs", {
  name: ORG_NAME,
  ...(process.env.OWNER_EMAIL ? { ownerEmail: process.env.OWNER_EMAIL, ownerPassword: process.env.OWNER_PASSWORD, ownerName: "Mokafé owner" } : {}),
});
const store = await call("POST", "/api/locations", { orgId: org.id, name: STORE_NAME });

async function upload(file) {
  const fd = new FormData();
  fd.append("file", new Blob([fs.readFileSync(path.join(ASSETS, file))], { type: "image/png" }), file);
  fd.append("orgId", org.id);
  return (await call("POST", "/api/assets", fd)).id;
}
const assets = {
  logo: await upload("logo-outline-light.png"),
  cups: await upload("photo-cups.png"),
  refresher: await upload("photo-refresher.png"),
};

const menu = await call("POST", "/api/menus", { orgId: org.id, locationId: store.id, name: "TV 1 – Drinks", template: "blank" });
await call("PUT", `/api/menus/${menu.id}`, { version: 1, design: mokafeDesign(assets) });
// A screen slot for the drinks board. The store has no default menu, so extra TVs added later
// don't accidentally show the drinks menu; the TV picks "TV 1 – Drinks" when it connects.
await call("POST", `/api/locations/${store.id}/screens`, { name: "TV 1 – Drinks", menuId: menu.id });

console.log(`
Created ${ORG_NAME} / ${STORE_NAME}
  Store page : ${BASE}/admin/locations/${store.id}
  Menu editor: ${BASE}/editor/${menu.id}
  Store code : ${store.enroll_code.slice(0, 4)} ${store.enroll_code.slice(4)}   (type this on the TV)
`);
