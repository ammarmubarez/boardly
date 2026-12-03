// Gives the Mokafé menus already in a running Boardly instance the current Mokafé look: the board itself is the
// forest green of the store signs with white lettering, the drink photos sit on it without their black boxes,
// green sparkles drift slowly behind everything, and the logo has a periodic white shine.
// Safe to run more than once. Colours you changed yourself are left alone.
//
//   npm run mokafe:green
//   BASE=https://menus.example.com ADMIN_EMAIL=you@x.com ADMIN_PASSWORD=... npm run mokafe:green
import { BG, HEADER, LOGO_SHINE, RULE, SPARKLES, TEXT, TITLE } from "../src/lib/mokafe.ts";

const BASE = process.env.BASE || "http://localhost:3000";
const ADMIN = { email: process.env.ADMIN_EMAIL || "admin@boardly.local", password: process.env.ADMIN_PASSWORD || "admin1234" };
// Earlier looks this script replaces: navy board with blue titles, then lime titles with a glow, then cream-on-green badges.
const OLD = {
  backgrounds: ["#060c18"],
  titles: ["#6f93e6", "#8dbf45", "#f4f1e6"],
  text: ["#e0e8f8"],
  rules: ["#c4cad5"],
  shines: ["#7fb83a", "#4f9a66"],
};
const was = (list, v) => typeof v === "string" && list.includes(v.toLowerCase());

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
  let changed = 0;
  // a logo shine saved before the sweep/pause settings: give it the current, slower timing (keeping its colour)
  const retime = (e) => (e.type === "image" && e.shine && e.shine.sweep === undefined
    ? (changed++, { ...e, shine: { ...LOGO_SHINE, color: was(OLD.shines, e.shine.color) ? LOGO_SHINE.color : e.shine.color } }) : e);
  const slides = m.design.slides.map((s) => {
    if (!was(OLD.backgrounds, s.background)) return { ...s, elements: s.elements.map(retime) }; // already on the green board
    changed++;
    return {
      ...s, background: BG, effect: s.effect ?? { ...SPARKLES },
      elements: s.elements.map((e) => {
        if (e.type === "table") {
          return {
            ...e, titleGlow: "", titleBg: "",
            titleColor: was(OLD.titles, e.titleColor) ? TITLE : e.titleColor,
            headerColor: was(OLD.text, e.headerColor) ? HEADER : e.headerColor,
            color: was(OLD.text, e.color) ? TEXT : e.color,
            priceColor: was(OLD.text, e.priceColor) ? TITLE : e.priceColor,
          };
        }
        if (e.type === "text" && was(OLD.text, e.color)) return { ...e, color: TEXT };
        if (e.type === "shape" && was(OLD.rules, e.fill)) return { ...e, fill: RULE };
        if (e.type === "image") {
          // the logo is the image across the top-left of the board; every other picture is a photo shot on black
          const logo = !!e.shine || (e.y < 200 && e.h <= 220 && e.x < 400);
          if (!logo) return { ...e, blend: "screen" };
          return !e.shine || was(OLD.shines, e.shine.color) ? { ...e, shine: { ...LOGO_SHINE } } : e;
        }
        return e;
      }),
    };
  });
  if (!changed) { console.log(`  ${m.name}: already up to date, nothing to change`); continue; }
  await call("PUT", `/api/menus/${m.id}`, { version: m.version, design: { ...m.design, slides } });
  console.log(`  ${m.name}: updated to the current Mokafé look`);
}
console.log(`Done. TVs pick up the change within a minute.`);
