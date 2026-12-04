// End-to-end API check. Run against a live server:  BASE=http://localhost:3000 node scripts/e2e.mjs
// Assumes the default dev admin (admin@boardly.local / admin1234) or ADMIN_EMAIL / ADMIN_PASSWORD env vars.
const BASE = process.env.BASE || "http://localhost:3000";
const ADMIN = { email: process.env.ADMIN_EMAIL || "admin@boardly.local", password: process.env.ADMIN_PASSWORD || "admin1234" };

let passed = 0;
function check(name, cond, extra = "") {
  if (!cond) {
    console.error(`FAIL  ${name} ${extra}`);
    process.exitCode = 1;
  } else {
    passed++;
    console.log(`ok    ${name}`);
  }
}

class Client {
  cookie = "";
  async req(method, path, body, headers = {}) {
    const res = await fetch(BASE + path, {
      method,
      headers: { ...(body && !(body instanceof FormData) ? { "content-type": "application/json" } : {}), ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
      body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
      redirect: "manual",
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    let data = null;
    try { data = await res.json(); } catch {}
    return { status: res.status, data };
  }
  login(creds) { return this.req("POST", "/api/auth/login", creds); }
}

const suffix = Math.random().toString(36).slice(2, 7);

// --- platform admin sets up a franchise with two stores ---
const admin = new Client();
check("admin login", (await admin.login(ADMIN)).status === 200);
check("bad password rejected", (await new Client().login({ ...ADMIN, password: "nope-nope" })).status === 401);

const org = (await admin.req("POST", "/api/orgs", { name: `Test Pizza ${suffix}`, ownerEmail: `owner-${suffix}@test.dev`, ownerName: "Owner", ownerPassword: "password123" })).data;
check("create franchise", !!org?.id);
const locA = (await admin.req("POST", "/api/locations", { orgId: org.id, name: "Downtown", city: "Austin", state: "TX" })).data;
const locB = (await admin.req("POST", "/api/locations", { orgId: org.id, name: "Airport", city: "Austin", state: "TX" })).data;
check("create stores with 8-digit codes", /^\d{8}$/.test(locA?.enroll_code) && /^\d{8}$/.test(locB?.enroll_code) && locA.enroll_code !== locB.enroll_code);

// a second, unrelated franchise to test tenant isolation
const otherOrg = (await admin.req("POST", "/api/orgs", { name: `Other Cafe ${suffix}`, ownerEmail: `other-${suffix}@test.dev`, ownerPassword: "password123" })).data;
const otherLoc = (await admin.req("POST", "/api/locations", { orgId: otherOrg.id, name: "Cafe One" })).data;

// --- franchise-wide menu created by the platform admin on the owner's behalf ---
const menu = (await admin.req("POST", "/api/menus", { orgId: org.id, name: "Franchise Menu", template: "pizzeria" })).data;
check("create franchise-wide menu from template", !!menu?.id);
const full = (await admin.req("GET", `/api/menus/${menu.id}`)).data;
check("template has slides", full.design.slides.length >= 1 && full.version === 1);

// --- franchise owner sees both stores, not the other franchise ---
const owner = new Client();
check("owner login", (await owner.login({ email: `owner-${suffix}@test.dev`, password: "password123" })).status === 200);
check("owner can read own menu", (await owner.req("GET", `/api/menus/${menu.id}`)).status === 200);
check("owner blocked from other franchise's store", (await owner.req("PATCH", `/api/locations/${otherLoc.id}`, { name: "hax" })).status === 404);
check("owner can't create org", (await owner.req("POST", "/api/orgs", { name: "x" })).status === 403);
const ownerLoc = (await owner.req("POST", "/api/locations", { name: "Mall" })).data;
check("owner adds own store", !!ownerLoc?.id && ownerLoc.org_id === org.id);

// default menu on each store (franchise-wide menu is allowed at both)
check("assign franchise menu as default", (await owner.req("PATCH", `/api/locations/${locA.id}`, { defaultMenuId: menu.id })).status === 200);
check("can't assign another org's menu", (await admin.req("PATCH", `/api/locations/${otherLoc.id}`, { defaultMenuId: menu.id })).status === 400);

// --- TV enrolls with the code ---
const tv = new Client();
check("wrong code rejected", (await tv.req("POST", "/api/device/enroll", { code: "00000000" })).status === 404);
const enr = await tv.req("POST", "/api/device/enroll", { code: locA.enroll_code.slice(0, 4) + " " + locA.enroll_code.slice(4), info: { model: "onn 4K" } });
check("TV enrolls with formatted code", enr.status === 201 && !!enr.data.token, JSON.stringify(enr.data));
const auth = { authorization: `Bearer ${enr.data.token}` };
const cfg = await tv.req("GET", "/api/device/config", null, auth);
check("TV gets franchise menu via store default", cfg.status === 200 && cfg.data.design?.slides?.length >= 1 && cfg.data.locationName === "Downtown");
const cfg2 = await tv.req("GET", `/api/device/config?etag=${encodeURIComponent(cfg.data.etag)}`, null, auth);
check("unchanged etag -> no payload", cfg2.data.unchanged === true && !cfg2.data.design);
check("bad token -> 401", (await tv.req("GET", "/api/device/config", null, { authorization: "Bearer nope" })).status === 401);

// --- menu edit propagates, with optimistic locking ---
const d = full.design;
d.slides[0].elements.push({ id: "t1", type: "text", x: 10, y: 10, w: 300, h: 60, text: "NEW", fontSize: 40, fontWeight: 700, fontFamily: "Arial", color: "#fff", align: "left" });
const saved = await owner.req("PUT", `/api/menus/${menu.id}`, { version: 1, design: d });
check("owner saves menu", saved.status === 200 && saved.data.version === 2);
const tbl = { id: "tb1", type: "table", x: 0, y: 0, w: 600, h: 200, title: "Hot", columns: [{ label: "12 oz", group: "HOT" }], rows: [{ name: "Latte", prices: ["4"] }],
  fontFamily: "Arial", titleSize: 28, itemSize: 24, colWidth: 75, uppercase: true, titleColor: "#fff", titleGlow: "", headerColor: "#fff", color: "#fff", priceColor: "#fff" };
check("price table element saves", (await owner.req("PUT", `/api/menus/${menu.id}`, { version: 2, design: { slides: [{ ...d.slides[0], elements: [...d.slides[0].elements, tbl] }] } })).status === 200);
check("stale save -> 409", (await admin.req("PUT", `/api/menus/${menu.id}`, { version: 1, design: d })).status === 409);
check("bad design rejected", (await owner.req("PUT", `/api/menus/${menu.id}`, { version: 3, design: { slides: [{ nope: 1 }] } })).status === 400);
const cfg3 = await tv.req("GET", `/api/device/config?etag=${encodeURIComponent(cfg.data.etag)}`, null, auth);
check("TV sees updated menu", cfg3.data.design?.slides[0].elements.some((e) => e.id === "t1"));

// --- per-screen override ---
const storeMenu = (await owner.req("POST", "/api/menus", { name: "Downtown Only", locationId: locA.id, template: "cafe" })).data;
check("store-specific menu", !!storeMenu?.id);
check("store menu not usable at another store", (await owner.req("PATCH", `/api/locations/${locB.id}`, { defaultMenuId: storeMenu.id })).status === 400);
check("screen override", (await owner.req("PATCH", `/api/screens/${enr.data.screenId}`, { menuId: storeMenu.id, name: "Front counter" })).status === 200);
const cfg4 = await tv.req("GET", "/api/device/config", null, auth);
check("TV now shows override", cfg4.data.screenName === "Front counter" && cfg4.data.etag.startsWith(storeMenu.id));

// --- store manager sees only their store ---
check("owner creates store manager", (await owner.req("POST", "/api/users", { role: "location_manager", locationId: locB.id, email: `mgr-${suffix}@test.dev`, password: "password123" })).status === 201);
const mgr = new Client();
await mgr.login({ email: `mgr-${suffix}@test.dev`, password: "password123" });
check("manager blocked from other store", (await mgr.req("PATCH", `/api/locations/${locA.id}`, { name: "x" })).status === 404);
check("manager can edit own store", (await mgr.req("PATCH", `/api/locations/${locB.id}`, { name: "Airport T2" })).status === 200);
check("manager can't delete store", (await mgr.req("DELETE", `/api/locations/${locB.id}`)).status === 403);
check("manager can't open the franchise-wide menu", (await mgr.req("GET", `/api/menus/${menu.id}`)).status === 404);

// --- one login per person: temporary passwords, team management, tenant limits ---
const page = async (c, path) => { const r = await fetch(BASE + path, { headers: { cookie: c.cookie }, redirect: "manual" }); return { status: r.status, to: r.headers.get("location") ?? "" }; };
check("new login must choose a password before using the dashboard", (await page(mgr, "/admin")).to.includes("/password"));
check("the choose-a-password page opens", (await page(mgr, "/password")).status === 200);
check("wrong temporary password refused", (await mgr.req("POST", "/api/account/password", { current: "nope-nope", next: "manager-pass-1" })).status === 400);
check("too-short new password refused", (await mgr.req("POST", "/api/account/password", { current: "password123", next: "short" })).status === 400);
check("manager chooses own password", (await mgr.req("POST", "/api/account/password", { current: "password123", next: "manager-pass-1" })).status === 200);
check("dashboard opens after choosing a password", (await page(mgr, `/admin/locations/${locB.id}`)).status === 200);
check("temporary password stops working", (await new Client().login({ email: `mgr-${suffix}@test.dev`, password: "password123" })).status === 401);
check("store manager can't add logins", (await mgr.req("POST", "/api/users", { role: "location_manager", locationId: locB.id, email: `x-${suffix}@test.dev`, password: "password123" })).status === 403);
check("store manager has no Team page", (await page(mgr, "/admin/team")).status !== 200);
check("owner can add a co-owner", (await owner.req("POST", "/api/users", { role: "org_owner", email: `co-${suffix}@test.dev`, password: "password123" })).status === 201);
check("same email can't get two logins", (await owner.req("POST", "/api/users", { role: "location_manager", locationId: locA.id, email: `MGR-${suffix}@test.dev`, password: "password123" })).status === 409);
const tmp = (await owner.req("POST", "/api/users", { role: "location_manager", locationId: locA.id, email: `tmp-${suffix}@test.dev`, name: "Temp", password: "password123" })).data;
check("owner adds a manager for another store", !!tmp?.id);
const other = new Client();
await other.login({ email: `other-${suffix}@test.dev`, password: "password123" });
check("another franchise's owner can't touch this login", (await other.req("PATCH", `/api/users/${tmp.id}`, { name: "hax" })).status === 404
  && (await other.req("DELETE", `/api/users/${tmp.id}`)).status === 404);
check("store manager can't change another login", (await mgr.req("PATCH", `/api/users/${tmp.id}`, { name: "hax" })).status === 404);
check("can't move a manager to another franchise's store", (await owner.req("PATCH", `/api/users/${tmp.id}`, { role: "location_manager", locationId: otherLoc.id })).status === 404);
const tmpC = new Client();
await tmpC.login({ email: `tmp-${suffix}@test.dev`, password: "password123" });
await tmpC.req("POST", "/api/account/password", { current: "password123", next: "temp-pass-12" });
check("owner moves a manager to another store", (await owner.req("PATCH", `/api/users/${tmp.id}`, { role: "location_manager", locationId: locB.id })).status === 200);
check("moving someone signs them out", (await tmpC.req("PATCH", `/api/locations/${locB.id}`, { name: "Airport T2" })).status === 401);
await tmpC.login({ email: `tmp-${suffix}@test.dev`, password: "temp-pass-12" });
check("after moving, they reach the new store", (await tmpC.req("PATCH", `/api/locations/${locB.id}`, { name: "Airport T2" })).status === 200);
check("and not the old one", (await tmpC.req("PATCH", `/api/locations/${locA.id}`, { name: "x" })).status === 404);
check("owner resets a password", (await owner.req("PATCH", `/api/users/${tmp.id}`, { password: "fresh-temp-1" })).status === 200);
check("reset signs them out", (await tmpC.req("PATCH", `/api/locations/${locB.id}`, { name: "Airport T2" })).status === 401);
check("old password stops working after a reset", (await tmpC.login({ email: `tmp-${suffix}@test.dev`, password: "temp-pass-12" })).status === 401);
check("reset password is temporary again", (await tmpC.login({ email: `tmp-${suffix}@test.dev`, password: "fresh-temp-1" })).status === 200 && (await page(tmpC, "/admin")).to.includes("/password"));
check("owner removes a login", (await owner.req("DELETE", `/api/users/${tmp.id}`)).status === 200);
check("removed login is signed out and can't sign in", (await tmpC.req("PATCH", `/api/locations/${locB.id}`, { name: "Airport T2" })).status === 401
  && (await new Client().login({ email: `tmp-${suffix}@test.dev`, password: "fresh-temp-1" })).status === 401);
await owner.req("POST", "/api/account/password", { current: "password123", next: "owner-pass-12" });
check("Team page opens for the owner", (await page(owner, "/admin/team")).status === 200);

// --- assets ---
// --- prices: one place for every store's prices ---
const LATTE = "hot|latte|hot 12 oz"; // category|item|size of the price table saved above
check("store B shows the franchise menu", (await owner.req("PATCH", `/api/locations/${locB.id}`, { defaultMenuId: menu.id })).status === 200);
const tvB = new Client();
const enrB = await tvB.req("POST", "/api/device/enroll", { code: locB.enroll_code });
const authTvB = { authorization: `Bearer ${enrB.data.token}` };
const before = (await tvB.req("GET", "/api/device/config", null, authTvB)).data;
const latteIn = (cfgData) => cfgData.design.slides[0].elements.find((e) => e.id === "tb1").rows[0].prices[0];
const book = (await owner.req("GET", `/api/prices?org=${org.id}`)).data;
check("price book lists the table's prices", book.menus.find((m) => m.id === menu.id)?.entries.some((e) => e.key === LATTE && e.price === "4"));
check("franchise prices leave out menus made for one store", !book.menus.some((m) => m.storeId));
check("manager can't open franchise prices", (await mgr.req("GET", `/api/prices?org=${org.id}`)).status === 404);
const bookB = (await mgr.req("GET", `/api/prices?org=${org.id}&store=${locB.id}`)).data;
check("store prices: manager sees their store, its TV's menu first", bookB?.store?.id === locB.id && bookB.menus[0]?.id === menu.id && bookB.menus[0].onTv);
check("manager can't open another store's prices", (await mgr.req("GET", `/api/prices?org=${org.id}&store=${locA.id}`)).status === 404);
check("manager can't change the franchise price", (await mgr.req("PUT", "/api/prices", { menuId: menu.id, version: 3, base: { [LATTE]: "9" } })).status === 404);
check("manager sets their store's own price", (await mgr.req("PUT", "/api/prices", { menuId: menu.id, stores: { [locB.id]: { [LATTE]: "4.75" } } })).status === 200);
check("manager can't set another store's price", (await mgr.req("PUT", "/api/prices", { menuId: menu.id, stores: { [locA.id]: { [LATTE]: "1" } } })).status === 404);
check("unknown item rejected", (await owner.req("PUT", "/api/prices", { menuId: menu.id, stores: { [locB.id]: { "nope|nope|": "1" } } })).status === 400);
const after = (await tvB.req("GET", `/api/device/config?etag=${encodeURIComponent(before.etag)}`, null, authTvB)).data;
check("store price reaches that store's TV", !after.unchanged && latteIn(after) === "4.75" && latteIn(before) === "4");
const ownerBase = await owner.req("PUT", "/api/prices", { menuId: menu.id, version: 3, base: { [LATTE]: "4.25" } });
check("owner changes the franchise price", ownerBase.status === 200 && ownerBase.data.version === 4);
check("stale price save -> 409", (await owner.req("PUT", "/api/prices", { menuId: menu.id, version: 3, base: { [LATTE]: "5" } })).status === 409);
check("store's own price still wins", latteIn((await tvB.req("GET", "/api/device/config", null, authTvB)).data) === "4.75");
check("clearing a store price falls back to the menu", (await owner.req("PUT", "/api/prices", { menuId: menu.id, stores: { [locB.id]: { [LATTE]: null } } })).status === 200
  && latteIn((await tvB.req("GET", "/api/device/config", null, authTvB)).data) === "4.25");
const menu4 = (await owner.req("GET", `/api/menus/${menu.id}`)).data;
const board = { id: "h1", type: "html", x: 0, y: 0, w: 1920, h: 1080, html: "<h1>Mochas {{price:m1}}</h1>", prices: [{ id: "m1", category: "Hot", name: "Mocha", size: "12 oz", price: "5" }] };
check("html board saves", (await owner.req("PUT", `/api/menus/${menu.id}`, { version: menu4.version, design: { slides: [{ ...menu4.design.slides[0], elements: [...menu4.design.slides[0].elements, board] }] } })).status === 200);
check("html board prices are in the price book", (await owner.req("GET", `/api/prices?org=${org.id}`)).data.menus.find((m) => m.id === menu.id).entries.some((e) => e.key === "hot|mocha|12 oz" && e.price === "5"));
// --- AI assistant: each franchise brings its own key ---
const ai = await owner.req("GET", `/api/ai/settings?orgId=${org.id}`);
check("owner sees the franchise's AI settings (no key yet)", ai.status === 200 && ai.data.own === null);
check("assistant answers 503 when the franchise has no key and the server has none", ai.data.server !== null || (await owner.req("POST", "/api/ai/prices", { orgId: org.id, instruction: "x" })).status === 503);
check("store manager can't see or change the AI key", (await mgr.req("GET", `/api/ai/settings?orgId=${org.id}`)).status === 403
  && (await mgr.req("PUT", "/api/ai/settings", { orgId: org.id, provider: "openai", model: "x", key: "sk-aaaaaaaaaaaaaaaaaaaaaaaa" })).status === 403);
const storeAi = await owner.req("GET", `/api/ai/settings?orgId=${org.id}&storeId=${locB.id}`);
check("a store without its own key has no assistant, never the franchise's or the server's", storeAi.status === 200 && storeAi.data.own === null && storeAi.data.server === null);
const storeAsk = await mgr.req("POST", "/api/ai/prices", { orgId: org.id, storeId: locB.id, instruction: "raise lattes" });
check("store's Prices assistant says the store needs its own key", storeAsk.status === 503 && storeAsk.data.error.includes("Airport T2"));
check("store manager can't see their store's AI key", (await mgr.req("GET", `/api/ai/settings?orgId=${org.id}&storeId=${locB.id}`)).status === 403);
check("a key can't be set for a store outside the franchise", (await owner.req("PUT", "/api/ai/settings", { orgId: org.id, storeId: "00000000-0000-0000-0000-000000000000", provider: "openai", model: "x", key: "sk-aaaaaaaaaaaaaaaaaaaaaaaa" })).status === 404);
check("AI settings refuse an unknown provider", (await owner.req("PUT", "/api/ai/settings", { orgId: org.id, provider: "other", model: "x" })).status === 400);
check("AI settings refuse something that isn't a key", (await owner.req("PUT", "/api/ai/settings", { orgId: org.id, provider: "openai", model: "gpt-5", key: "short" })).status === 400);
check("checking models needs a key", (await owner.req("POST", "/api/ai/models", { orgId: org.id, provider: "gemini" })).status === 400);

const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
const fd = new FormData();
fd.append("file", new Blob([png], { type: "image/png" }), "dot.png");
const up = await owner.req("POST", "/api/assets", fd);
check("upload image", up.status === 201 && !!up.data.id);
const got = await fetch(BASE + up.data.url);
check("serve image", got.status === 200 && got.headers.get("content-type") === "image/png");
const rng = await fetch(BASE + up.data.url, { headers: { range: "bytes=0-3" } });
check("range request -> 206", rng.status === 206 && (await rng.arrayBuffer()).byteLength === 4);
const badFd = new FormData();
badFd.append("file", new Blob(["<script>"], { type: "text/html" }), "x.html");
check("reject html upload", (await owner.req("POST", "/api/assets", badFd)).status === 400);

// --- removing a screen revokes the TV ---
check("remove screen", (await owner.req("DELETE", `/api/screens/${enr.data.screenId}`)).status === 200);
check("revoked TV gets 401", (await tv.req("GET", "/api/device/config", null, auth)).status === 401);

// --- rotate code ---
const rot = await owner.req("POST", `/api/locations/${locA.id}/rotate-code`);
check("rotate code", /^\d{8}$/.test(rot.data?.enroll_code) && rot.data.enroll_code !== locA.enroll_code);
check("old code stops working", (await tv.req("POST", "/api/device/enroll", { code: locA.enroll_code })).status === 404);


// --- several screens in one store ---
const multi = (await owner.req("POST", "/api/locations", { name: "Multi-screen store" })).data;
const tv1 = (await owner.req("POST", `/api/locations/${multi.id}/screens`, { name: "TV 1 – Drinks", menuId: menu.id })).data;
const tv2 = (await owner.req("POST", `/api/locations/${multi.id}/screens`, { name: "TV 2 – Food" })).data;
check("define screens ahead of pairing", !!tv1?.id && !!tv2?.id && tv1.menu_id === menu.id);
check("screen menu must be usable at the store", (await owner.req("POST", `/api/locations/${multi.id}/screens`, { name: "x", menuId: storeMenu.id })).status === 400);
check("manager of another store can't add screens", (await mgr.req("POST", `/api/locations/${multi.id}/screens`, { name: "x" })).status === 404);

const devA = new Client(), devB = new Client();
const pickA = await devA.req("POST", "/api/device/enroll", { code: multi.enroll_code });
check("code with defined screens -> asks which screen", pickA.status === 200 && !pickA.data.token && pickA.data.choose?.length === 2);
check("bad screen id rejected", (await devA.req("POST", "/api/device/enroll", { code: multi.enroll_code, screenId: "nope" })).status === 400);
const claimA = await devA.req("POST", "/api/device/enroll", { code: multi.enroll_code, screenId: tv1.id });
check("TV claims TV 1", claimA.status === 201 && claimA.data.screenName === "TV 1 – Drinks");
const authA = { authorization: `Bearer ${claimA.data.token}` };
check("claimed TV shows its own menu", (await devA.req("GET", "/api/device/config", null, authA)).data.design?.slides?.length >= 1);
check("a screen can't be claimed twice", (await devB.req("POST", "/api/device/enroll", { code: multi.enroll_code, screenId: tv1.id })).status === 409);
const pickB = await devB.req("POST", "/api/device/enroll", { code: multi.enroll_code });
check("claimed screen is no longer offered", pickB.data.choose?.length === 1 && pickB.data.choose[0].id === tv2.id);
const claimB = await devB.req("POST", "/api/device/enroll", { code: multi.enroll_code, screenId: tv2.id });
const authB = { authorization: `Bearer ${claimB.data.token}` };
check("second TV claims TV 2 (no menu yet)", claimB.status === 201 && (await devB.req("GET", "/api/device/config", null, authB)).data.design === null);
const extra = await new Client().req("POST", "/api/device/enroll", { code: multi.enroll_code });
check("all screens taken -> a new screen is created", extra.status === 201 && extra.data.screenName === "Screen 3");

check("can't identify an unpaired screen", (await owner.req("POST", `/api/screens/${(await owner.req("POST", `/api/locations/${multi.id}/screens`, { name: "Spare" })).data.id}/identify`)).status === 409);
check("manager of another store can't identify", (await mgr.req("POST", `/api/screens/${tv1.id}/identify`)).status === 404);
check("identify a screen", (await owner.req("POST", `/api/screens/${tv1.id}/identify`)).status === 200);
const idA = (await devA.req("GET", "/api/device/config", null, authA)).data, idB = (await devB.req("GET", "/api/device/config", null, authB)).data;
check("only the identified TV is told to show its name", typeof idA.identifyId === "string" && idA.identifyId.length > 0 && idB.identifyId === null);

check("disconnect keeps the screen", (await owner.req("POST", `/api/screens/${tv1.id}/disconnect`)).status === 200);
check("disconnected TV is signed out", (await devA.req("GET", "/api/device/config", null, authA)).status === 401);
const again = await new Client().req("POST", "/api/device/enroll", { code: multi.enroll_code });
check("a replacement TV can take the freed screen", again.data.choose?.some((c) => c.id === tv1.id));
const swap = await new Client().req("POST", "/api/device/enroll", { code: multi.enroll_code, screenId: tv1.id });
check("replacement keeps the screen's menu", swap.status === 201 && (await new Client().req("GET", "/api/device/config", null, { authorization: `Bearer ${swap.data.token}` })).data.design?.slides?.length >= 1);

// a TV installs the app without signing in (Downloader → <site>/tv)
const apk = await fetch(BASE + "/tv");
const apkBytes = new Uint8Array(await apk.arrayBuffer());
check("TV app downloads without signing in", apk.status === 200 && apk.headers.get("content-type") === "application/vnd.android.package-archive"
  && apkBytes[0] === 0x50 && apkBytes[1] === 0x4b && apkBytes.length > 100_000);

console.log(`\n${passed} checks passed${process.exitCode ? ", with FAILURES" : ""}`);
