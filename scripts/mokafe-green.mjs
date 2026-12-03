// Applies Mokafé's green branding to the Mokafé menus already in a running Boardly instance:
// category titles turn green (with a deep-green glow) and the logo gets a periodic green shine.
// Safe to run more than once. Your own colour changes to other elements are left alone.
//
//   npm run mokafe:green
//   BASE=https://menus.example.com ADMIN_EMAIL=you@x.com ADMIN_PASSWORD=... npm run mokafe:green
import { GLOW, LOGO_SHINE, TITLE } from "../src/lib/mokafe.ts";

const BASE = process.env.BASE || "http://localhost:3000";
const ADMIN = { email: process.env.ADMIN_EMAIL || "admin@boardly.local", password: process.env.ADMIN_PASSWORD || "admin1234" };
const OLD_TITLE = "#6f93e6", OLD_GLOW = "#2f4fd0"; // the original blue

let cookie = "";
async function call(method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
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

const menus = (await call("GET", "/api/menus")).filter((m) => m.org_id === org.id);
for (const summary of menus) {
  const m = await call("GET", `/api/menus/${summary.id}`);
  let titles = 0, logos = 0;
  const slides = m.design.slides.map((s) => ({
    ...s,
    elements: s.elements.map((e) => {
      if (e.type === "table" && (e.titleColor === OLD_TITLE || e.titleGlow === OLD_GLOW)) {
        titles++;
        return { ...e, titleColor: e.titleColor === OLD_TITLE ? TITLE : e.titleColor, titleGlow: e.titleGlow === OLD_GLOW ? GLOW : e.titleGlow };
      }
      // the logo is the image across the top-left of the board
      if (e.type === "image" && !e.shine && e.y < 200 && e.h <= 220 && e.x < 400) { logos++; return { ...e, shine: { ...LOGO_SHINE } }; }
      return e;
    }),
  }));
  if (!titles && !logos) { console.log(`  ${m.name}: already green, nothing to change`); continue; }
  await call("PUT", `/api/menus/${m.id}`, { version: m.version, design: { ...m.design, slides } });
  console.log(`  ${m.name}: ${titles} category title${titles === 1 ? "" : "s"} turned green${logos ? ", logo shine added" : ""}`);
}
console.log(`Done. TVs pick up the change within a minute.`);
