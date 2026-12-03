// Applies Mokafé's green branding to the Mokafé menus already in a running Boardly instance:
// category titles become cream-on-forest-green badges like the store signs (no glow: it looked blurry on TVs),
// and the logo gets a periodic green shine.
// Safe to run more than once. Your own colour changes to other elements are left alone.
//
//   npm run mokafe:green
//   BASE=https://menus.example.com ADMIN_EMAIL=you@x.com ADMIN_PASSWORD=... npm run mokafe:green
import { LOGO_SHINE, MOKAFE_GREEN, TITLE } from "../src/lib/mokafe.ts";

const BASE = process.env.BASE || "http://localhost:3000";
const ADMIN = { email: process.env.ADMIN_EMAIL || "admin@boardly.local", password: process.env.ADMIN_PASSWORD || "admin1234" };
// earlier looks this script replaces: the original blue, then a lime green with a glow
const OLD_TITLES = ["#6f93e6", "#8dbf45"], OLD_GLOWS = ["#2f4fd0", "#4f7d14"], OLD_SHINES = ["#7fb83a"];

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
      if (e.type === "table" && e.title && (OLD_TITLES.includes(e.titleColor) || OLD_GLOWS.includes(e.titleGlow))) {
        titles++;
        return { ...e, titleColor: TITLE, titleGlow: "", titleBg: MOKAFE_GREEN };
      }
      if (e.type === "image" && e.shine && OLD_SHINES.includes(e.shine.color)) { logos++; return { ...e, shine: { ...LOGO_SHINE } }; }
      // the logo is the image across the top-left of the board
      if (e.type === "image" && !e.shine && e.y < 200 && e.h <= 220 && e.x < 400) { logos++; return { ...e, shine: { ...LOGO_SHINE } }; }
      return e;
    }),
  }));
  if (!titles && !logos) { console.log(`  ${m.name}: already green, nothing to change`); continue; }
  await call("PUT", `/api/menus/${m.id}`, { version: m.version, design: { ...m.design, slides } });
  console.log(`  ${m.name}: ${titles} category title${titles === 1 ? "" : "s"} now green sign badges${logos ? ", logo shine updated" : ""}`);
}
console.log(`Done. TVs pick up the change within a minute.`);
