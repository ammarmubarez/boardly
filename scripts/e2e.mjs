// End-to-end API check. Run against a live server:  BASE=http://localhost:3000 node scripts/e2e.mjs
// Assumes the default dev admin (admin@boardly.local / admin1234) or ADMIN_EMAIL / ADMIN_PASSWORD env vars.
const BASE = process.env.BASE || "http://localhost:3000";
const ADMIN = { email: process.env.ADMIN_EMAIL || "admin@boardly.local", password: process.env.ADMIN_PASSWORD || "admin1234" };

let passed = 0;
const chosen = new Set(); // who has chosen their own password (Client.own)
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
    // a small cookie jar: the session cookie and the look (light / dark) cookie both come back
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";"); const name = pair.split("=")[0];
      const jar = new Map(this.cookie ? this.cookie.split("; ").map((x) => [x.split("=")[0], x]) : []);
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(c)) jar.delete(name); else jar.set(name, pair);
      this.cookie = [...jar.values()].join("; ");
    }
    let data = null;
    try { data = await res.json(); } catch {}
    return { status: res.status, data };
  }
  login(creds) { return this.req("POST", "/api/auth/login", creds); }
  /** a person's login, made with a temporary password: nothing works until they choose their own, so do that the first time */
  async own({ email, password }) {
    const mine = `${password}-own`;
    if (chosen.has(email)) return this.login({ email, password: mine });
    const r = await this.login({ email, password });
    chosen.add(email);
    await this.req("POST", "/api/account/password", { current: password, next: mine });
    return r;
  }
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
check("owner login", (await owner.own({ email: `owner-${suffix}@test.dev`, password: "password123" })).status === 200);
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
check("new login: nothing works until they choose a password", (await mgr.req("PATCH", `/api/locations/${locB.id}`, { name: "Airport T2" })).status === 403);

// --- one login per person: temporary passwords, team management, tenant limits ---
const page = async (c, path) => { const r = await fetch(BASE + path, { headers: { cookie: c.cookie }, redirect: "manual" }); return { status: r.status, to: r.headers.get("location") ?? "" }; };
check("new login must choose a password before using the dashboard", (await page(mgr, "/admin")).to.includes("/password"));
check("the choose-a-password page opens", (await page(mgr, "/password")).status === 200);
check("wrong temporary password refused", (await mgr.req("POST", "/api/account/password", { current: "nope-nope", next: "manager-pass-1" })).status === 400);
check("too-short new password refused", (await mgr.req("POST", "/api/account/password", { current: "password123", next: "short" })).status === 400);
check("manager chooses own password", (await mgr.req("POST", "/api/account/password", { current: "password123", next: "manager-pass-1" })).status === 200);
check("manager blocked from other store", (await mgr.req("PATCH", `/api/locations/${locA.id}`, { name: "x" })).status === 404);
check("manager can edit own store", (await mgr.req("PATCH", `/api/locations/${locB.id}`, { name: "Airport T2" })).status === 200);
check("manager can't delete store", (await mgr.req("DELETE", `/api/locations/${locB.id}`)).status === 403);
check("manager can't open the franchise-wide menu", (await mgr.req("GET", `/api/menus/${menu.id}`)).status === 404);
check("dashboard opens after choosing a password", (await page(mgr, `/admin/locations/${locB.id}`)).status === 200);
{
  const r = await fetch(`${BASE}/admin/locations/${locB.id}/menus`, { headers: { cookie: mgr.cookie } });
  const html = await r.text();
  check("store menus page lists the store's menus as cards, with New menu", r.status === 200 && html.includes(menu.name) && !html.includes(storeMenu.name) && html.includes("New menu"));
  check("store manager can't open another store's menus page", (await page(mgr, `/admin/locations/${locA.id}/menus`)).status === 404);
}
check("temporary password stops working", (await new Client().login({ email: `mgr-${suffix}@test.dev`, password: "password123" })).status === 401);
check("store manager can't add logins", (await mgr.req("POST", "/api/users", { role: "location_manager", locationId: locB.id, email: `x-${suffix}@test.dev`, password: "password123" })).status === 403);
check("store manager has no Team page", (await page(mgr, "/admin/team")).status !== 200);
// --- TV simulator: open to every login; its TVs are real screens, marked Simulated (left out of Analytics) ---
check("store manager can open the TV simulator", (await page(mgr, "/admin/simulator")).status === 200);
{
  const simTv = new Client();
  const simUa = "Mozilla/5.0 (Linux; Android 12; onn. 4K Streaming Box Build/SIM; wv) BoardlySim AppleWebKit/537.36";
  const e = await simTv.req("POST", "/api/device/enroll", { code: locB.enroll_code, screenId: "new", name: "Sim TV", info: { ua: simUa, w: 960, h: 540 } });
  check("a simulated TV pairs with a store code", e.status === 201 && !!e.data?.token, JSON.stringify(e.data));
  const c = await simTv.req("GET", "/api/device/config", null, { authorization: `Bearer ${e.data.token}`, "x-boardly-app": "5 0.5.0" });
  check("a simulated TV gets its config", c.status === 200 || c.status === 304);
  const html = await (await fetch(`${BASE}/admin/locations/${locB.id}`, { headers: { cookie: mgr.cookie } })).text();
  check("store page marks the simulated TV", html.includes("Simulated") && html.includes("onn. 4K Streaming Box"));
  const scr = (await mgr.req("GET", `/api/locations`)).data.find((l) => l.id === locB.id)?.screens.find((x) => x.name === "Sim TV");
  if (scr) await mgr.req("DELETE", `/api/screens/${scr.id}`);
}
check("owner can add a co-owner", (await owner.req("POST", "/api/users", { role: "org_owner", email: `co-${suffix}@test.dev`, password: "password123" })).status === 201);
check("same email can't get two logins", (await owner.req("POST", "/api/users", { role: "location_manager", locationId: locA.id, email: `MGR-${suffix}@test.dev`, password: "password123" })).status === 409);
const tmp = (await owner.req("POST", "/api/users", { role: "location_manager", locationId: locA.id, email: `tmp-${suffix}@test.dev`, name: "Temp", password: "password123" })).data;
check("owner adds a manager for another store", !!tmp?.id);
const other = new Client();
await other.own({ email: `other-${suffix}@test.dev`, password: "password123" });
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
await owner.req("POST", "/api/account/password", { current: "password123-own", next: "owner-pass-12" });
check("Team page opens for the owner", (await page(owner, "/admin/team")).status === 200);

// --- the franchise page belongs to the franchise: its owner opens it (with its AI tab), nobody else's owner does ---
check("owner opens their franchise page", (await page(owner, `/admin/orgs/${org.id}`)).status === 200);
check("owner opens their franchise's AI tab", (await page(owner, `/admin/orgs/${org.id}/ai`)).status === 200);
check("owner can't open another franchise's page", (await page(owner, `/admin/orgs/${otherOrg.id}`)).status === 404);
{
  const full = async (c, path) => { const r = await fetch(BASE + path, { headers: { cookie: c.cookie }, redirect: "manual" }); return { status: r.status, text: await r.text() }; };
  const stores = await full(owner, "/admin/locations"), menus = await full(owner, `/admin/locations/${locA.id}/menus`), set = await full(owner, `/admin/locations/${locB.id}/settings`);
  check("owner's Stores page lists their stores only", stores.status === 200 && stores.text.includes(locA.name) && stores.text.includes(locB.name) && !stores.text.includes(otherOrg.name));
  check("a store's Menus tab has its own menus and the shared ones, not another store's", menus.status === 200 && menus.text.includes(storeMenu.name) && menus.text.includes(menu.name) && menus.text.includes("New menu")
    && !(await full(owner, `/admin/locations/${locB.id}/menus`)).text.includes(storeMenu.name));
  // the pages that used to be the whole franchise's
  check("old Menus, Prices and Files addresses go to the stores", (await page(owner, "/admin/menus")).to.endsWith("/admin/locations") && (await page(owner, `/admin/orgs/${org.id}/files`)).to.endsWith("/admin/locations")
    && (await page(owner, `/admin/prices?store=${locB.id}`)).to.endsWith(`/admin/locations/${locB.id}/prices`) && (await page(mgr, "/admin/menus")).to.endsWith(`/admin/locations/${locB.id}/menus`));
  check("a store's Files tab: owners, and managers who may manage files", (await page(owner, `/admin/locations/${locB.id}/files`)).status === 200 && (await page(mgr, `/admin/locations/${locB.id}/files`)).status === 404);
  check("a store's Settings tab leads to Point of sale and AI", set.status === 200 && set.text.includes(`/admin/locations/${locB.id}/pos`) && set.text.includes(`/admin/locations/${locB.id}/ai`));
  check("a manager opens only their own store's Settings", (await page(mgr, `/admin/locations/${locB.id}/settings`)).status === 200 && (await page(mgr, `/admin/locations/${locA.id}/settings`)).status === 404);
  check("the Franchises page is the Boardly team's", (await page(owner, "/admin/franchises")).status === 404 && (await page(admin, "/admin/franchises")).status === 200);
  {
    const list = await full(admin, "/admin/franchises"), one = await full(admin, `/admin/franchises?open=${otherOrg.id}`), ownSide = await full(owner, "/admin/locations"), peek = await full(owner, `/admin/locations?franchise=${otherOrg.id}`);
    const side = (t) => t.slice(t.indexOf('id="nav-list"'), t.indexOf("</nav>", t.indexOf('id="nav-list"')));
    check("Franchises lists the companies, their stores folded away", list.text.includes(org.name) && list.text.includes(otherOrg.name) && !list.text.includes(`href="/admin/locations/${locB.id}"`) && !list.text.includes(`href="/admin/locations/${otherLoc.id}"`));
    check("the old list of a franchise's stores opens its branch", (await page(admin, `/admin/locations?franchise=${otherOrg.id}`)).to.endsWith(`/admin/franchises?open=${otherOrg.id}`));
    check("opening a franchise shows its stores under it, and no other's", one.text.includes(`href="/admin/locations/${otherLoc.id}"`) && !one.text.includes(`href="/admin/locations/${locB.id}"`));
    check("the Boardly team has Franchises in the sidebar, an owner has Stores", side(list.text).includes("Franchises") && !side(list.text).includes("Stores") && side(ownSide.text).includes("Stores") && !side(ownSide.text).includes("Franchises"));
    check("an owner can't list another franchise's stores by its address", peek.text.includes(locB.name) && !peek.text.includes(otherLoc.name));
  }
  // the switcher's cookie never opens a franchise the login may not see
  check("the franchise switcher can't open another franchise", (await full({ cookie: `${owner.cookie}; boardly_org=${otherOrg.id}` }, "/admin")).text.includes(org.name)
    && !(await full({ cookie: `${owner.cookie}; boardly_org=${otherOrg.id}` }, "/admin")).text.includes(otherOrg.name));
  {
    const every = await full(admin, "/admin/franchises?open=all"), own = await full(owner, "/admin/locations?franchise=all");
    check("Stores can be searched and filtered", stores.text.includes("Search stores") && ["Location", "TVs"].every((l) => stores.text.includes(`aria-label="${l}"`)));
    check("the Boardly team can open every franchise at once, and filter them", every.text.includes(`href="/admin/locations/${locB.id}"`) && every.text.includes(`href="/admin/locations/${otherLoc.id}"`) && every.text.includes('aria-label="Location"'));
    check("an owner only ever lists their own", own.text.includes(locB.name) && !own.text.includes(otherLoc.name));
  }
  check("an admin works in the franchise they switched to", (await page({ cookie: `${admin.cookie}; boardly_org=${org.id}` }, "/admin/locations")).to.endsWith(`/admin/franchises?open=${org.id}`));
}
check("old AI page goes to the franchise's AI tab", (await page(owner, "/admin/ai")).to.endsWith(`/admin/orgs/${org.id}/ai`));
check("store manager can't open the franchise page", (await page(mgr, `/admin/orgs/${org.id}`)).status === 404);
check("owner renames their franchise", (await owner.req("PATCH", `/api/orgs/${org.id}`, { name: `Test Pizza Co ${suffix}` })).data?.name === `Test Pizza Co ${suffix}`);
check("owner can't rename another franchise", (await owner.req("PATCH", `/api/orgs/${otherOrg.id}`, { name: "hax" })).status === 404);
check("store manager can't rename the franchise", (await mgr.req("PATCH", `/api/orgs/${org.id}`, { name: "hax" })).status === 403);

// --- your own profile & settings ---
check("profile & settings page opens", (await page(owner, "/admin/settings")).status === 200);
const prof = await owner.req("PATCH", "/api/account", { name: "Olive Owner", avatarColor: "violet", theme: "dark" });
check("save name, badge colour and dark mode", prof.status === 200 && prof.data.name === "Olive Owner" && prof.data.avatar_color === "violet" && prof.data.theme === "dark");
check("unknown theme refused", (await owner.req("PATCH", "/api/account", { theme: "neon" })).status === 400);
const look = await owner.req("PATCH", "/api/account", { appearance: { accent: "green", density: "compact" } });
check("save display settings (accent colour, density)", look.status === 200 && look.data.appearance?.accent === "green" && look.data.appearance?.density === "compact" && look.data.appearance?.text === "default");
const look2 = await owner.req("PATCH", "/api/account", { appearance: { text: "larger" } });
check("changing one display setting keeps the others", look2.data.appearance?.accent === "green" && look2.data.appearance?.text === "larger");
check("unknown accent colour refused", (await owner.req("PATCH", "/api/account", { appearance: { accent: "neon" } })).status === 400);
check("unknown badge colour refused", (await owner.req("PATCH", "/api/account", { avatarColor: "plaid" })).status === 400);
check("email change needs the current password", (await owner.req("PATCH", "/api/account", { email: `owner2-${suffix}@test.dev`, currentPassword: "wrong-one" })).status === 400);
check("can't take someone else's email", (await owner.req("PATCH", "/api/account", { email: `other-${suffix}@test.dev`, currentPassword: "owner-pass-12" })).status !== 200);
const themedLogin = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `owner-${suffix}@test.dev`, password: "owner-pass-12" }) });
check("signing in brings back your look", (themedLogin.headers.get("set-cookie") ?? "").includes("boardly_theme=dark"));
check("signing in brings back your display settings", (themedLogin.headers.get("set-cookie") ?? "").includes("boardly_look=green.compact.standard.larger"));
check("sign out other devices", (await owner.req("DELETE", "/api/account/sessions")).status === 200 && (await owner.req("GET", "/api/account/sessions")).data?.others === 0);
check("still signed in here after signing out the others", (await page(owner, "/admin/settings")).status === 200);
await owner.req("PATCH", "/api/account", { theme: "system" });

// --- a franchise in one step: owner login, first stores and a shared menu ---
const quick = await admin.req("POST", "/api/orgs", {
  name: `Quick Cafe ${suffix}`, ownerEmail: `quick-${suffix}@test.dev`, ownerPassword: "abcd-efgh-jkmn", template: "cafe",
  stores: [{ name: "North", city: "Dallas" }, { name: "  " }, { name: "South" }],
});
check("create franchise with its first stores", quick.status === 201 && quick.data.stores?.length === 2 && quick.data.stores.every((x) => /^\d{8}$/.test(x.enroll_code)), JSON.stringify(quick.data));
const quickStores = (await admin.req("GET", `/api/locations?orgId=${quick.data.id}`)).data;
check("first stores show the franchise menu", !!quick.data.menuId && quickStores.length === 2 && quickStores.every((x) => x.default_menu_id === quick.data.menuId));
const quickOwner = new Client();
check("the new owner signs in with the temporary password", (await quickOwner.login({ email: `quick-${suffix}@test.dev`, password: "abcd-efgh-jkmn" })).status === 200);
const taken = await admin.req("POST", "/api/orgs", { name: `Dup ${suffix}`, ownerEmail: `quick-${suffix}@test.dev`, ownerPassword: "abcd-efgh-jkmn", stores: [{ name: "X" }] });
check("a taken owner email creates nothing", taken.status === 409 && !(await admin.req("GET", "/api/orgs")).data.some((o) => o.name === `Dup ${suffix}`));
check("deleting the quick franchise", (await admin.req("DELETE", `/api/orgs/${quick.data.id}`)).status === 200);

// --- assets ---
// --- prices: one place for every store's prices ---
const LATTE = "hot|latte|hot 12 oz"; // category|item|size of the price table saved above
check("store B shows the franchise menu", (await owner.req("PATCH", `/api/locations/${locB.id}`, { defaultMenuId: menu.id })).status === 200);
const tvB = new Client();
const enrB = await tvB.req("POST", "/api/device/enroll", { code: locB.enroll_code });
const authTvB = { authorization: `Bearer ${enrB.data.token}` };
const before = (await tvB.req("GET", "/api/device/config", null, authTvB)).data;
const latteIn = (cfgData) => cfgData.design.slides[0].elements.find((e) => e.id === "tb1").rows[0].prices[0];
const setPrices = (who, ...changes) => who.req("PUT", "/api/prices", { org: org.id, changes: changes.map(([store, price, was]) => ({ key: LATTE, store, price, ...(was ? { was } : {}) })) });
const latteOf = async (who, store) => (await who.req("GET", `/api/prices?org=${org.id}${store ? `&store=${store}` : ""}`)).data.items?.find((it) => it.key === LATTE);
const tvLatte = async () => latteIn((await tvB.req("GET", "/api/device/config", null, authTvB)).data);
const everyPrice = (await owner.req("GET", `/api/prices?org=${org.id}`)).data;
check("the price list has the table's price, once", everyPrice.items.filter((it) => it.key === LATTE).length === 1 && (await latteOf(owner)).price === "4");
check("manager can't open franchise prices", (await mgr.req("GET", `/api/prices?org=${org.id}`)).status === 404);
const listB = (await mgr.req("GET", `/api/prices?org=${org.id}&store=${locB.id}`)).data;
check("store prices: manager sees their store only, and what's on its TV", listB?.store?.id === locB.id && listB.stores.length === 1 && listB.items.find((it) => it.key === LATTE)?.onTv === true);
check("manager can't open another store's prices", (await mgr.req("GET", `/api/prices?org=${org.id}&store=${locA.id}`)).status === 404);
check("manager can't change the franchise price", (await setPrices(mgr, [null, "9"])).status === 404);
check("manager sets their store's own price", (await setPrices(mgr, [locB.id, "4.75"])).status === 200);
check("manager can't set another store's price", (await setPrices(mgr, [locA.id, "1"])).status === 404);
check("manager can't mix in the franchise price", (await setPrices(mgr, [locB.id, "4.75"], [null, "9"])).status === 404);
check("unknown item rejected", (await owner.req("PUT", "/api/prices", { org: org.id, changes: [{ key: "nope|nope|", store: locB.id, price: "1" }] })).status === 400);
check("a franchise price can't be emptied", (await setPrices(owner, [null, ""])).status === 400);
const after = (await tvB.req("GET", `/api/device/config?etag=${encodeURIComponent(before.etag)}`, null, authTvB)).data;
check("store price reaches that store's TV", !after.unchanged && latteIn(after) === "4.75" && latteIn(before) === "4");
check("the list says which store differs", (await latteOf(owner)).own[locB.id] === "4.75" && !(await latteOf(owner)).own[locA.id]);
check("owner changes the franchise price", (await setPrices(owner, [null, "4.25", "4"])).status === 200 && (await latteOf(owner)).price === "4.25");
check("stale price save -> 409", (await setPrices(owner, [null, "5", "4"])).status === 409);
check("store's own price still wins", (await tvLatte()) === "4.75");
check("clearing a store price falls back to the menu", (await setPrices(owner, [locB.id, null])).status === 200 && (await tvLatte()) === "4.25");
// a store with its own copy of the menu: the same item, so the same price until it's told otherwise
const copyShop = (await owner.req("POST", "/api/locations", { name: "Copy Shop", menu: { copyFrom: menu.id, name: "Copy" } })).data;
const enrC = await new Client().req("POST", "/api/device/enroll", { code: copyShop.enroll_code });
const copyLatte = async () => latteIn((await new Client().req("GET", "/api/device/config", null, { authorization: `Bearer ${enrC.data.token}` })).data);
check("a store's own copy of a menu isn't listed as another item", (await owner.req("GET", `/api/prices?org=${org.id}`)).data.items.filter((it) => it.key === LATTE).length === 1);
check("a franchise price reaches stores with their own copy of the menu", (await setPrices(owner, [null, "4.50"])).status === 200 && (await copyLatte()) === "4.50" && (await tvLatte()) === "4.50");
check("one of those stores can charge something else", (await setPrices(owner, [copyShop.id, "5.50"])).status === 200 && (await copyLatte()) === "5.50" && (await tvLatte()) === "4.50" && (await latteOf(owner)).own[copyShop.id] === "5.50");
check("and keeps it when the franchise price changes", (await setPrices(owner, [null, "4.25"])).status === 200 && (await copyLatte()) === "5.50" && (await tvLatte()) === "4.25");
check("until it goes back to the franchise price", (await setPrices(owner, [copyShop.id, null])).status === 200 && (await copyLatte()) === "4.25");
{
  // a store's new price, saved for every store
  const every = (who, how, price, store = locB.id) => who.req("PUT", "/api/prices", { org: org.id, everywhere: how, changes: [{ key: LATTE, store, price }] });
  await setPrices(owner, [copyShop.id, "5.50"]); await setPrices(owner, [locB.id, "4.10"]);
  check("a store's price saved at every store keeps the ones that differ", (await every(owner, "same", "4.60")).status === 200 && (await tvLatte()) === "4.60" && (await copyLatte()) === "5.50"
    && (await latteOf(owner)).price === "4.60" && !(await latteOf(owner)).own[locB.id]);
  check("or changes those too", (await every(owner, "all", "4.25")).status === 200 && (await tvLatte()) === "4.25" && (await copyLatte()) === "4.25" && !Object.keys((await latteOf(owner)).own).length);
  check("a manager can't save at every store", (await every(mgr, "same", "9")).status === 404);
}
{
  // a store's own copy of a shared menu
  await setPrices(owner, [locB.id, "4.75"]);
  const copy = (who, id, storeId, more) => who.req("POST", `/api/menus/${id}/copy`, { storeId, ...more });
  const here = (await owner.req("GET", `/api/locations?orgId=${org.id}`)).data.find((l) => l.id === locB.id).name; // renamed above
  const made = await copy(mgr, menu.id, locB.id, { swap: true });
  const own = (await owner.req("GET", `/api/menus/${made.data.id}`)).data;
  const defaultOf = async () => (await owner.req("GET", `/api/locations?orgId=${org.id}`)).data.find((l) => l.id === locB.id).default_menu_id;
  check("a manager makes their store's own copy of a shared menu", made.status === 201 && own.location_id === locB.id && own.name.endsWith(` – ${here}`), JSON.stringify(made.data));
  check("which takes its place at the store, with the store's prices", (await defaultOf()) === own.id && (await tvLatte()) === "4.75" && latteIn({ design: own.design }) === "4.75");
  check("other stores keep the shared one", latteIn({ design: (await owner.req("GET", `/api/menus/${menu.id}`)).data.design }) === "4.25");
  check("a manager can't copy into another store, or another store's menu", (await copy(mgr, menu.id, locA.id)).status === 404 && (await copy(mgr, storeMenu.id, locB.id)).status === 404);
  check("a copy with edits made on an old version is refused", (await copy(owner, menu.id, locB.id, { version: 0 })).status === 409);
  check("no copying to another franchise's store", (await copy(owner, menu.id, otherLoc.id)).status === 404);
  const again = await copy(owner, own.id, locA.id);
  check("a store's menu copied to another store is named for that store", again.status === 201 && again.data.name.endsWith(locA.name) && !again.data.name.includes(here), again.data?.name);
  await owner.req("PATCH", `/api/locations/${locB.id}`, { defaultMenuId: menu.id });
  await owner.req("DELETE", `/api/menus/${own.id}`); await owner.req("DELETE", `/api/menus/${again.data.id}`);
  await setPrices(owner, [locB.id, null]);
}
check("the extra store is deleted", (await owner.req("DELETE", `/api/locations/${copyShop.id}`)).status === 200);
const menu4 = (await owner.req("GET", `/api/menus/${menu.id}`)).data;
const board = { id: "h1", type: "html", x: 0, y: 0, w: 1920, h: 1080, html: "<h1>Mochas {{price:m1}}</h1>", prices: [{ id: "m1", category: "Hot", name: "Mocha", size: "12 oz", price: "5" }] };
check("html board saves", (await owner.req("PUT", `/api/menus/${menu.id}`, { version: menu4.version, design: { slides: [{ ...menu4.design.slides[0], elements: [...menu4.design.slides[0].elements, board] }] } })).status === 200);
check("html board prices are in the price book", (await owner.req("GET", `/api/prices?org=${org.id}`)).data.items.some((e) => e.key === "hot|mocha|12 oz" && e.price === "5"));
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
{
  const movFd = new FormData();
  movFd.append("file", new Blob([png], { type: "video/quicktime" }), "promo.mov");
  const mov = await owner.req("POST", "/api/assets", movFd);
  check("a .mov video is accepted and served as MP4", mov.status === 201 && mov.data.mime === "video/mp4"
    && (await fetch(BASE + mov.data.url)).headers.get("content-type") === "video/mp4", JSON.stringify(mov.data));
  const noType = new FormData();
  noType.append("file", new Blob([png], { type: "" }), "clip.MOV");
  check("a .mov sent without a type is accepted too", (await owner.req("POST", "/api/assets", noType)).data?.mime === "video/mp4");
  // a big video comes a piece (4 MB) at a time, so the server never holds it whole
  {
    const PART = 4 * 1024 * 1024, size = 2 * PART + 12345;
    const bytes = new Uint8Array(size); for (let i = 0; i < size; i++) bytes[i] = (i * 7 + (i >> 12)) & 255;
    const start = await owner.req("POST", "/api/assets", { orgId: org.id, filename: "Loop 3.mov", type: "video/quicktime", size });
    check("a piece-by-piece upload starts", start.status === 201 && start.data.part === PART && start.data.mime === "video/mp4", JSON.stringify(start.data));
    const id = start.data.id;
    const put = (n, body) => fetch(`${BASE}/api/assets/${id}?n=${n}`, { method: "PUT", body, headers: { cookie: owner.cookie, "content-type": "application/octet-stream" } });
    check("an unfinished upload isn't served", (await fetch(`${BASE}/api/assets/${id}`)).status === 404);
    check("a piece of the wrong size is refused", (await put(0, bytes.subarray(0, 100))).status === 400);
    check("a piece from someone outside the franchise is refused", (await fetch(`${BASE}/api/assets/${id}?n=0`, { method: "PUT", body: bytes.subarray(0, PART) })).status === 401);
    const r2 = await (await put(2, bytes.subarray(2 * PART))).json();
    const r0 = await (await put(0, bytes.subarray(0, PART))).json();
    const r1 = await (await put(1, bytes.subarray(PART, 2 * PART))).json();
    check("pieces can come in any order; the last one finishes it", !r2.done && !r0.done && r1.done === true, JSON.stringify([r2, r0, r1]));
    const whole = new Uint8Array(await (await fetch(`${BASE}/api/assets/${id}`)).arrayBuffer());
    check("the whole file comes back as sent", whole.length === size && whole.every((b, i) => b === bytes[i]));
    const across = await fetch(`${BASE}/api/assets/${id}`, { headers: { range: `bytes=${PART - 10}-${PART + 9}` } });
    const ab = new Uint8Array(await across.arrayBuffer());
    check("a range across two pieces is right", across.status === 206 && ab.length === 20 && ab.every((b, i) => b === bytes[PART - 10 + i]));
    const open = await fetch(`${BASE}/api/assets/${id}`, { headers: { range: "bytes=100-" } });
    check("an open range gets at most the rest of its piece", open.status === 206 && open.headers.get("content-range") === `bytes 100-${PART - 1}/${size}` && (await open.arrayBuffer()).byteLength === PART - 100);
    const next = await fetch(`${BASE}/api/assets/${id}`, { headers: { range: `bytes=${PART}-` } });
    const nb = new Uint8Array(await next.arrayBuffer());
    check("the next ask gets the next whole piece", next.status === 206 && nb.length === PART && nb.every((b, i) => b === bytes[PART + i]));
    const again = new Uint8Array(await (await fetch(`${BASE}/api/assets/${id}`, { headers: { range: `bytes=${PART + 5}-${PART + 14}` } })).arrayBuffer());
    check("a part of a piece kept in memory is right", again.length === 10 && again.every((b, i) => b === bytes[PART + 5 + i]));
    check("a finished upload can't be changed", (await put(0, bytes.subarray(0, PART))).status === 409);
    const lib = await owner.req("GET", `/api/assets?orgId=${org.id}`);
    check("the franchise's files list it", lib.status === 200 && lib.data[0]?.id === id && lib.data[0].filename === "Loop 3.mov");
    // the Files tab: delete takes the file off the menus that show it
    {
      const fm = (await owner.req("POST", "/api/menus", { orgId: org.id, name: "Files test", template: "blank" })).data;
      const d = { slides: [
        { id: "f1", duration: 10, background: "#000", elements: [{ id: "v", type: "video", x: 0, y: 0, w: 1920, h: 1080, assetId: id, fit: "contain" }] },
        { id: "f2", duration: 10, background: "#000", elements: [{ id: "t", type: "text", x: 0, y: 0, w: 400, h: 100, text: "Hi", fontSize: 40, fontWeight: 700, fontFamily: "Inter", color: "#fff", align: "left" },
          { id: "v2", type: "video", x: 0, y: 0, w: 400, h: 300, assetId: id, fit: "contain" }] }] };
      await owner.req("PUT", `/api/menus/${fm.id}`, { version: fm.version ?? 1, design: d });
      const page = await fetch(`${BASE}/admin/locations/${locB.id}/files`, { headers: { cookie: owner.cookie } });
      const html = await page.text();
      check("the Files tab lists the file and the menu it's on", page.status === 200 && html.includes("Loop 3.mov") && html.includes("Files test"));
      check("a store manager can't delete the franchise's files", (await mgr.req("DELETE", `/api/assets/${id}`)).status === 403);
      // …but can delete the files uploaded for their own store, unless other stores' menus show them
      {
        const mine = async (name) => {
          const s = await mgr.req("POST", "/api/assets", { orgId: org.id, filename: name, type: "image/png", size: 10 });
          await fetch(`${BASE}/api/assets/${s.data.id}?n=0`, { method: "PUT", body: new Uint8Array(10), headers: { cookie: mgr.cookie } });
          return s.data.id;
        };
        const pic = (aid) => ({ slides: [{ id: "p", duration: 10, background: "#000", elements: [{ id: "i", type: "image", x: 0, y: 0, w: 400, h: 300, assetId: aid, fit: "contain" }] }] });
        const [unused, onOwn, onOther] = [await mine("unused.png"), await mine("own.png"), await mine("other.png")];
        const mlib = (await mgr.req("GET", `/api/assets?orgId=${org.id}`)).data;
        check("the library says which files a store manager may delete",
          mlib.find((f) => f.id === unused)?.canDelete === true && mlib.find((f) => f.id === id)?.canDelete === false);
        check("an owner may delete any of them", (await owner.req("GET", `/api/assets?orgId=${org.id}`)).data.every((f) => f.canDelete === true));
        check("a store manager deletes a file uploaded for their store", (await mgr.req("DELETE", `/api/assets/${unused}`)).status === 200
          && (await fetch(`${BASE}/api/assets/${unused}`)).status === 404);
        const ownMenu = (await mgr.req("POST", "/api/menus", { orgId: org.id, name: "Mgr pics", template: "blank" })).data;
        await mgr.req("PUT", `/api/menus/${ownMenu.id}`, { version: ownMenu.version ?? 1, design: pic(onOwn) });
        const del2 = await mgr.req("DELETE", `/api/assets/${onOwn}`);
        const ownAfter = (await mgr.req("GET", `/api/menus/${ownMenu.id}`)).data;
        check("…and it comes off their store's menu, with the menu's new version", del2.status === 200 && del2.data.versions?.[ownMenu.id] === ownAfter.version
          && !JSON.stringify(ownAfter.design).includes(onOwn), JSON.stringify(del2.data));
        const otherMenu = (await owner.req("POST", "/api/menus", { orgId: org.id, locationId: locA.id, name: "Other pics", template: "blank" })).data;
        await owner.req("PUT", `/api/menus/${otherMenu.id}`, { version: otherMenu.version ?? 1, design: pic(onOther) });
        check("a store manager can't delete their file once another store's menu shows it", (await mgr.req("DELETE", `/api/assets/${onOther}`)).status === 403);
        await owner.req("DELETE", `/api/menus/${otherMenu.id}`); await mgr.req("DELETE", `/api/menus/${ownMenu.id}`);
        await owner.req("DELETE", `/api/assets/${onOther}`);
      }
      check("a file a menu shows is kept when only unused ones are cleared", (await owner.req("DELETE", `/api/assets/${id}?unused=1`)).data.kept === true && (await fetch(`${BASE}/api/assets/${id}`, { method: "HEAD" })).status === 200);
      const del = await owner.req("DELETE", `/api/assets/${id}`);
      const after = (await owner.req("GET", `/api/menus/${fm.id}`)).data;
      check("deleting a file takes it off its menus", del.status === 200 && del.data.menus?.includes("Files test")
        && after.design.slides.length === 1 && after.design.slides[0].elements.map((e) => e.id).join() === "t", JSON.stringify(after.design.slides));
      check("a deleted file is gone", (await fetch(`${BASE}/api/assets/${id}`)).status === 404);
      const forStore = await owner.req("POST", "/api/assets", { orgId: org.id, locationId: locB.id, filename: "store.png", type: "image/png", size: 10 });
      await fetch(`${BASE}/api/assets/${forStore.data.id}?n=0`, { method: "PUT", body: new Uint8Array(10), headers: { cookie: owner.cookie } });
      const home = await (await fetch(`${BASE}/admin/analytics/supabase`, { headers: { cookie: admin.cookie } })).text();
      check("analytics shows the database's storage and each franchise's files", home.includes("Everything Boardly keeps is in one database") && home.includes("Pictures and videos by franchise and store"));
    }
    check("a file over 150 MB is refused before it's sent", (await owner.req("POST", "/api/assets", { orgId: org.id, filename: "huge.mov", type: "video/quicktime", size: 151 * 1024 * 1024 })).status === 400);
  }
  const vm = (await owner.req("POST", "/api/menus", { orgId: org.id, name: "Videos", template: "blank" })).data;
  const vdesign = { transition: { style: "fade-black", seconds: 1.5 }, motion: "slow-zoom", slides: [
    { id: "v1", duration: 1200, background: "#000", transition: { style: "push-up" }, elements: [{ id: "e1", type: "video", x: 0, y: 0, w: 1920, h: 1080, assetId: mov.data.id, fit: "contain", once: true, seconds: 1199.5 }] }] };
  check("a video menu with transitions saves (20-minute slide)", (await owner.req("PUT", `/api/menus/${vm.id}`, { version: vm.version ?? 1, design: vdesign })).status === 200);
  check("an unknown transition is refused", (await owner.req("PUT", `/api/menus/${vm.id}`, { version: (vm.version ?? 1) + 1, design: { ...vdesign, transition: { style: "spin" } } })).status === 400);
  await owner.req("DELETE", `/api/menus/${vm.id}`);
}

// --- the franchise's logo screen: the store default of its stores, and of new ones ---
{
  const logoUrl = `/api/orgs/${org.id}/logo-screen`;
  const before = (await owner.req("GET", "/api/locations")).data.filter((l) => l.org_id === org.id);
  const pv = await owner.req("GET", `${logoUrl}?logo=${up.data.id}`);
  check("logo: a preview from an uploaded picture", pv.status === 200 && pv.data.slides?.[0]?.elements?.[0]?.logo === true && !!pv.data.slides[0].elements[0].shine);
  check("logo: a store manager can't set it", (await mgr.req("POST", logoUrl, { logo: up.data.id, everyStore: true })).status === 403);
  check("logo: another franchise's picture is refused", (await other.req("GET", `/api/orgs/${org.id}/logo-screen?logo=${up.data.id}`)).status === 404);
  const made = await owner.req("POST", logoUrl, { logo: up.data.id, art: null, everyStore: true });
  const stores = (await owner.req("GET", "/api/locations")).data.filter((l) => l.org_id === org.id);
  check("logo: made, and every store shows it by default", made.status === 200 && stores.length > 0 && stores.every((l) => l.default_menu_id === made.data.menuId), JSON.stringify(made.data));
  const fresh = (await owner.req("POST", "/api/locations", { name: "Logo test store" })).data;
  check("logo: a new store starts on it", fresh.default_menu_id === made.data.menuId);
  const again = await owner.req("POST", logoUrl, { logo: up.data.id, everyStore: false });
  check("logo: remaking it keeps the same menu", again.data.menuId === made.data.menuId);
  const mine = async () => (await owner.req("GET", "/api/locations")).data.filter((l) => l.org_id === org.id);
  check("logo: a store manager can't switch it", (await mgr.req("POST", logoUrl, { use: "boardly" })).status === 403);
  const back = await owner.req("POST", logoUrl, { use: "boardly" });
  const plain = (await owner.req("POST", "/api/locations", { name: "Boardly logo store" })).data;
  check("logo: back to Boardly's, also for new stores", back.status === 200 && back.data.stores === (await mine()).length - 1 && plain.default_menu_id === null && (await mine()).every((l) => l.default_menu_id === null), JSON.stringify(back.data));
  await owner.req("POST", logoUrl, { use: "own" });
  check("logo: its own again, as it was", (await mine()).every((l) => l.default_menu_id === made.data.menuId));
  await owner.req("DELETE", `/api/locations/${plain.id}`);
  await owner.req("DELETE", `/api/locations/${fresh.id}`);
  for (const l of before) await owner.req("PATCH", `/api/locations/${l.id}`, { defaultMenuId: l.default_menu_id });
}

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
check("second TV claims TV 2 (no menu of its own: the franchise's logo screen)", claimB.status === 201 && (await devB.req("GET", "/api/device/config", null, authB)).data.design?.slides?.[0]?.elements?.[0]?.logo === true);
const extra = await new Client().req("POST", "/api/device/enroll", { code: multi.enroll_code });
check("all screens taken -> a new screen is created", extra.status === 201 && extra.data.screenName === "Screen 3");

check("can't identify an unpaired screen", (await owner.req("POST", `/api/screens/${(await owner.req("POST", `/api/locations/${multi.id}/screens`, { name: "Spare" })).data.id}/identify`)).status === 409);
check("manager of another store can't identify", (await mgr.req("POST", `/api/screens/${tv1.id}/identify`)).status === 404);
check("identify a screen", (await owner.req("POST", `/api/screens/${tv1.id}/identify`)).status === 200);
const idA = (await devA.req("GET", "/api/device/config", null, authA)).data, idB = (await devB.req("GET", "/api/device/config", null, authB)).data;
check("only the identified TV is told to show its name", typeof idA.identifyId === "string" && idA.identifyId.length > 0 && idB.identifyId === null);

// --- "Restart the TV" and "See the screen" ---
check("restart: another franchise can't", (await other.req("POST", `/api/screens/${tv1.id}/restart`)).status === 404);
check("restart: the owner asks the TV to restart", (await owner.req("POST", `/api/screens/${tv1.id}/restart`)).status === 200);
const rA = (await devA.req("GET", "/api/device/config", null, authA)).data, rB = (await devB.req("GET", "/api/device/config", null, authB)).data;
check("restart: only that TV is told to", typeof rA.restartId === "string" && rA.restartId.length > 0 && rB.restartId === null);
check("see the screen: another franchise can't", (await other.req("POST", `/api/screens/${tv1.id}/snapshot`)).status === 404
  && (await other.req("GET", `/api/screens/${tv1.id}/snapshot`)).status === 404);
const asked = await owner.req("POST", `/api/screens/${tv1.id}/snapshot`);
check("see the screen: the owner asks the TV", asked.status === 200 && !!asked.data.requestedAt);
const sA = (await devA.req("GET", "/api/device/config", null, authA)).data;
check("see the screen: the TV is told at its check-in", typeof sA.snapshotId === "string" && sA.snapshotId.length > 0);
check("see the screen: only a JPEG picture is taken", (await devA.req("POST", "/api/device/snapshot", { image: "data:image/png;base64,iVBORw0KGgo=" }, authA)).status === 400
  && (await devA.req("POST", "/api/device/snapshot", { image: "data:image/jpeg;base64," + Buffer.from("not a jpeg").toString("base64") }, authA)).status === 400);
const menuIdA = sA.etag.split(":")[0];
check("see the screen: an older TV says which slide it shows", (await devA.req("POST", "/api/device/snapshot", { menuId: menuIdA, etag: sA.etag, slide: 0, slides: 1, state: "menu" }, authA)).status === 200);
const drawn = (await owner.req("GET", `/api/screens/${tv1.id}/snapshot`)).data.snapshot;
check("see the screen: the dashboard gets that slide's design to draw", drawn?.image === null && drawn.state === "menu" && drawn.design?.slides?.length >= 1 && !!drawn.menuName);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
check("see the screen: a TV app 0.7 sends a picture", (await devA.req("POST", "/api/device/snapshot", { image: "data:image/jpeg;base64," + jpeg.toString("base64"), menuId: menuIdA, etag: sA.etag, slide: 0, slides: 1, state: "menu" }, authA)).status === 200);
const pic = (await owner.req("GET", `/api/screens/${tv1.id}/snapshot`)).data.snapshot;
const img = pic?.image ? await fetch(BASE + pic.image, { headers: { cookie: owner.cookie } }) : null;
check("see the screen: the picture is shown on the dashboard", !!img && img.status === 200 && img.headers.get("content-type") === "image/jpeg" && Buffer.from(await img.arrayBuffer()).equals(jpeg));
check("see the screen: another franchise can't see the picture", (await other.req("GET", `/api/screens/${tv1.id}/snapshot/image`)).status === 404);

// --- each TV's diagnostic log ---
const evs = [{ id: "a-test-1", t: Date.now() - 60_000, k: "box_boot", m: "without shutting down first: a power cut, or it was unplugged", src: "app" },
  { id: "p-test-1", t: Date.now() - 30_000, k: "checkin_failed", m: "no internet" }, { id: "bad", t: Date.now(), k: "Not A Kind!" }];
check("diag: a TV needs its token", (await new Client().req("POST", "/api/device/diag", { events: evs })).status === 401);
const sentDiag = await devA.req("POST", "/api/device/diag", { events: evs, vitals: { wifiDbm: -71, net: "wifi", app: "0.8.0", nested: { no: 1 } } }, authA);
check("diag: the TV's events are kept (bad ones left out)", sentDiag.status === 200 && sentDiag.data.added === 2, JSON.stringify(sentDiag.data));
check("diag: sent twice, kept once", (await devA.req("POST", "/api/device/diag", { events: evs }, authA)).data.added === 0);
const dlog = await owner.req("GET", `/api/screens/${tv1.id}/diag`);
check("diag: the dashboard reads the log and readings", dlog.status === 200 && dlog.data.events.some((e) => e.kind === "box_boot" && e.source === "app")
  && dlog.data.vitals?.wifiDbm === -71 && !("nested" in dlog.data.vitals), JSON.stringify(dlog.data).slice(0, 300));
check("diag: dashboard requests are in the log", dlog.data.events.some((e) => e.kind === "requested" && /Restart the TV/.test(e.message)));
check("diag: another franchise can't read it", (await other.req("GET", `/api/screens/${tv1.id}/diag`)).status === 404);

// --- portrait TVs and menus spread over several TVs ---
const tall = await owner.req("POST", "/api/menus", { name: "Tall board", format: "portrait" });
check("format: a portrait menu", tall.status === 201 && (await owner.req("GET", `/api/menus/${tall.data.id}`)).data.design?.screen?.orientation === "portrait");
const wide = await owner.req("POST", "/api/menus", { name: "Wall of 3", format: "landscape-3" });
check("format: a menu across 3 TVs", wide.status === 201 && (await owner.req("GET", `/api/menus/${wide.data.id}`)).data.design?.screen?.across === 3);
check("format: an unknown one is refused", (await owner.req("POST", "/api/menus", { name: "X", format: "sideways-9" })).status === 400);
const wideFull = (await owner.req("GET", `/api/menus/${wide.data.id}`)).data;
check("format: a bad screen setting isn't saved", (await owner.req("PUT", `/api/menus/${wide.data.id}`, { version: wideFull.version, design: { ...wideFull.design, screen: { across: 9 } } })).status === 400);
check("mount: only straight or on its side", (await owner.req("PATCH", `/api/screens/${tv1.id}`, { rotation: 45 })).status === 400
  && (await owner.req("PATCH", `/api/screens/${tv1.id}`, { part: 7 })).status === 400);
check("mount: another franchise can't", (await other.req("PATCH", `/api/screens/${tv1.id}`, { rotation: 90 })).status === 404);
check("mount: on its side, showing part 2", (await owner.req("PATCH", `/api/screens/${tv1.id}`, { rotation: 270, part: 1, menuId: wide.data.id })).status === 200);
const mounted = (await devA.req("GET", "/api/device/config", null, authA)).data;
check("mount: the TV is told how it's mounted and which part to show", mounted.rotation === 270 && mounted.part === 1 && mounted.design?.screen?.across === 3);
check("mount: back to normal", (await owner.req("PATCH", `/api/screens/${tv1.id}`, { rotation: 0, part: null, menuId: menu.id })).status === 200);
const unmounted = (await devA.req("GET", "/api/device/config", null, authA)).data;
check("mount: the TV goes back to its whole menu", unmounted.rotation === 0 && unmounted.part === null);

// --- point of sale (Square): who may connect and change it (no Square account needed) ---
check("pos: a store manager can't connect Square", (await mgr.req("POST", `/api/orgs/${org.id}/pos`, { accessToken: "x" })).status === 403);
check("pos: another franchise can't", (await other.req("POST", `/api/orgs/${org.id}/pos`, { accessToken: "x" })).status === 404);
check("pos: an access token is required", (await owner.req("POST", `/api/orgs/${org.id}/pos`, { accessToken: "" })).status === 400);
const cl = (b) => owner.req("POST", `/api/orgs/${org.id}/pos`, { provider: "clover", accessToken: "tok", merchantId: "9ABCDEF1GHJK2", ...b });
check("clover: a merchant ID is needed", (await cl({ merchantId: "nope" })).status === 400);
check("clover: a known region", (await cl({ region: "mars" })).status === 400);
check("clover: only this franchise's stores", /this franchise's stores/.test((await cl({ storeId: "00000000-0000-0000-0000-000000000000" })).data?.error ?? ""));
check("clover: a store manager can't connect it", (await mgr.req("POST", `/api/orgs/${org.id}/pos`, { provider: "clover", accessToken: "t", merchantId: "9ABCDEF1GHJK2" })).status === 403);
const noConn = "00000000-0000-0000-0000-000000000000";
check("pos: unknown account", (await owner.req("POST", `/api/pos/${noConn}/sync`)).status === 404
  && (await owner.req("PUT", `/api/pos/${noConn}/links`, { key: "x", variation: null })).status === 404
  && (await owner.req("PUT", `/api/pos/${noConn}/stores`, { storeId: locA.id, locationId: null })).status === 404
  && (await owner.req("PATCH", `/api/pos/${noConn}`, { cardFee: 4 })).status === 404
  && (await owner.req("DELETE", `/api/pos/${noConn}`)).status === 404);
check("pos: a store manager can't change cash prices", (await mgr.req("PATCH", `/api/pos/${noConn}`, { cardFee: 4 })).status !== 200);
check("pos: how often it's checked is the owner's too", (await owner.req("PATCH", `/api/pos/${noConn}`, { syncMinutes: 2 })).status === 404
  && (await mgr.req("PATCH", `/api/pos/${noConn}`, { syncMinutes: 2 })).status !== 200);
// --- what happens on the TVs when a register changes, with a pretend Clover (the server's CLOVER_BASE_URL points at it) ---
if (/^http:\/\/localhost:\d+$/.test(process.env.CLOVER_BASE_URL ?? "")) {
  let n = 0;
  const item = (name, price, cat, more = {}) => ({ id: `P${++n}`, name, price, priceType: "FIXED", available: true, hidden: false, modifiedTime: Date.now(), categories: { elements: [{ name: cat }] }, ...more });
  // a pizza shop: nothing like a café's menu
  let shop = [item("Cheese Pizza Small", 1200, "Pizza"), item("Cheese Pizza Large", 1800, "Pizza"), item("Pepperoni Pizza Small", 1400, "Pizza"), item("Pepperoni Pizza Large", 2000, "Pizza"),
    item("Garlic Knots", 600, "Sides"), item("Mozzarella Sticks", 900, "Sides"), item("Onion Rings", 700, "Sides"), item("Gift Card", 2500, "Other")];
  const { createServer } = await import("node:http");
  const clover = createServer((q, r) => {
    const u = new URL(q.url, "http://x"), from = Number(u.searchParams.get("offset") ?? 0);
    r.setHeader("content-type", "application/json");
    r.end(JSON.stringify(/\/items$/.test(u.pathname) ? { elements: shop.slice(from, from + 100) } : /groups$/.test(u.pathname) ? { elements: [] } : { id: "9ABCDEF1GHJK2", name: "Pizza Test" }));
  });
  await new Promise((ok) => clover.listen(Number(new URL(process.env.CLOVER_BASE_URL).port), ok));
  try {
    const store = (await owner.req("POST", "/api/locations", { name: "Register store" })).data;
    const at = (await owner.req("GET", "/api/locations")).data.find((l) => l.id === store.id);
    const list = (id, title, x, columns, rows) => ({ id, type: "table", x, y: 60, w: 700, h: 400, title, columns, rows, fontFamily: "Inter", titleSize: 40, itemSize: 28, colWidth: 110, uppercase: false, titleColor: "#fff", titleGlow: "", headerColor: "#fff", color: "#fff", priceColor: "#fff" });
    const made = (await owner.req("POST", "/api/menus", { orgId: org.id, name: "Register menu", locationId: store.id, template: "blank" })).data;
    const m0 = (await owner.req("GET", `/api/menus/${made.id}`)).data;
    const design = { ...m0.design, slides: [{ ...m0.design.slides[0], elements: [
      list("tp", "Pizza", 60, [{ label: "Small" }, { label: "Large" }], [{ name: "Cheese Pizza", prices: ["12.00", "18.00"] }, { name: "Pepperoni Pizza", prices: ["14.00", "20.00"] }]),
      list("ts", "Sides", 900, [{ label: "" }], [{ name: "Garlic Knots", prices: ["6.00"] }, { name: "Mozzarella Sticks", prices: ["9.00"] }, { name: "Onion Rings", prices: ["7.00"] }])] }] };
    const put = await owner.req("PUT", `/api/menus/${made.id}`, { version: m0.version, design });
    await owner.req("PATCH", `/api/locations/${store.id}`, { defaultMenuId: made.id });
    const box = (await new Client().req("POST", "/api/device/enroll", { code: at.enroll_code })).data;
    const shown = async () => { const d = (await new Client().req("GET", "/api/device/config", undefined, { authorization: `Bearer ${box.token}` })).data;
      return { etag: d.etag, rows: Object.fromEntries((d.design?.slides ?? []).flatMap((s) => s.elements.filter((e) => e.type === "table").flatMap((e) => e.rows.map((r) => [r.name, r.prices.join("|")])))) }; };
    const conn = await owner.req("POST", `/api/orgs/${org.id}/pos`, { provider: "clover", accessToken: "tok", merchantId: "9ABCDEF1GHJK2", region: "na", storeId: store.id });
    const id = conn.data?.id, api = `/api/pos/${id}`, sync = async () => (await owner.req("POST", `${api}/sync`)).data;
    check("register: a different menu connects, its boards as they were", put.status === 200 && conn.status === 200 && (await shown()).rows["Cheese Pizza"] === "12.00|18.00", JSON.stringify([put.data, conn.data]));
    await owner.req("POST", `${api}/links`, { confirm: "suggested" });
    const links = (await owner.req("GET", `${api}/links`)).data.counts;
    check("register: every size and side finds its item", links.linked >= 7 && links.suggested === 0, JSON.stringify(links));
    await sync();

    const was = await shown();
    shop.find((i) => i.name === "Onion Rings").available = false;
    let r = await sync(), now = await shown();
    check("register: sold out comes off the TVs", !("Onion Rings" in now.rows) && now.etag !== was.etag && r.changed.some((c) => c.what === "hidden"), JSON.stringify(r));
    shop.find((i) => i.name === "Onion Rings").available = true;
    r = await sync();
    check("register: and comes back", (await shown()).rows["Onion Rings"] === "7.00", JSON.stringify(r));
    const knots = shop.find((i) => i.name === "Garlic Knots");
    shop = shop.filter((i) => i !== knots); await sync();
    check("register: removed comes off the TVs, not off the menu", !("Garlic Knots" in (await shown()).rows) && JSON.stringify((await owner.req("GET", `/api/menus/${made.id}`)).data.design).includes("Garlic Knots"));
    const keys = ["sides|garlic knots|"];
    check("register: shown anyway, if the owner says so", (await owner.req("PUT", `${api}/off`, { store: store.id, keys, hidden: false })).status === 200 && (await shown()).rows["Garlic Knots"] === "6.00");
    shop.push(item("Garlic Knots", 650, "Sides")); await sync();
    check("register: made again, its price follows the new one", (await shown()).rows["Garlic Knots"] === "6.50", JSON.stringify((await shown()).rows));
    const all = shop; shop = []; r = await sync();
    check("register: an empty answer changes nothing", !!r.error && Object.keys((await shown()).rows).length === 5, JSON.stringify(r)); shop = all;
    shop.find((i) => i.name === "Mozzarella Sticks").name = "Mozz Sticks"; shop.find((i) => i.name === "Mozz Sticks").price = 950; await sync();
    check("register: renamed, its price still follows", (await shown()).rows["Mozzarella Sticks"] === "9.50");

    const wings = [item("Hawaiian Pizza Small", 1500, "Pizza"), item("Hawaiian Pizza Large", 2100, "Pizza")]; shop.push(...wings); await sync();
    const offer = (await owner.req("POST", `${api}/items`, { store: store.id, offer: [wings[0].id] })).data;
    const it = offer.items?.[0], add = it && [{ id: it.id, section: it.guess, name: it.names[it.guess] }];
    check("register: a new item is offered for the section it belongs in", offer.sections?.find((s) => s.id === it?.guess)?.title === "Pizza" && !("Hawaiian Pizza" in (await shown()).rows), JSON.stringify(it));
    check("register: a preview changes nothing", (await owner.req("POST", `${api}/items`, { store: store.id, preview: add })).data?.lines?.[0]?.ok === true && !("Hawaiian Pizza" in (await shown()).rows));
    const added = await owner.req("POST", `${api}/items`, { store: store.id, add, only: false });
    check("register: added with each price under its size", added.status === 200 && (await shown()).rows["Hawaiian Pizza"] === "15.00|21.00", JSON.stringify([added.data, (await shown()).rows]));
    wings[1].price = 2200; await sync();
    check("register: and its price follows from then on", (await shown()).rows["Hawaiian Pizza"] === "15.00|22.00");
    const entry = (await owner.req("GET", "/api/activity")).data.items.find((a) => a.action === "menu.additems");
    const undone = await owner.req("POST", `/api/activity/${entry?.id}/undo`), left = await shown();
    check("register: undoing it keeps the edits made just before", undone.status === 200 && !("Hawaiian Pizza" in left.rows) && "Cheese Pizza" in left.rows, JSON.stringify([undone.data, left.rows]));

    check("register: new items can add themselves", (await owner.req("PATCH", api, { whenNew: "add" })).status === 200); await sync();
    now = await shown();
    check("register: … where they clearly belong", now.rows["Hawaiian Pizza"] === "15.00|22.00" && !("Gift Card" in now.rows), JSON.stringify(now.rows));
    check("register: only known choices", (await owner.req("PATCH", api, { whenGone: "zap" })).status === 400 && (await owner.req("POST", `${api}/items`, { store: store.id, add: [] })).status === 400
      && (await owner.req("PATCH", `${api}/items`, { ids: ["x"] })).status === 400 && (await owner.req("PUT", `${api}/off`, { store: store.id, keys: [], hidden: true })).status === 400);
    const refused = [await mgr.req("POST", `${api}/items`, { store: store.id, offer: [] }), await other.req("PUT", `${api}/off`, { store: store.id, keys, hidden: true }),
      await owner.req("POST", `${api}/items`, { store: otherLoc.id, offer: [wings[0].id] }), await owner.req("PUT", `${api}/off`, { store: otherLoc.id, keys, hidden: true })].map((x) => x.status);
    check("register: not for a manager, another franchise or another store", refused.every((x) => [400, 403, 404].includes(x)), refused.join());
    for (const tab of ["new", "menus", "settings"]) check(`register: the Point of sale page's “${tab}” tab opens`, (await page(owner, `/admin/locations/${store.id}/pos?tab=${tab}`)).status === 200);

    // a menu made from the register's items: each price is its item's from the start, whatever it's called later
    const reg = async (c, menu) => await c.req("GET", `/api/menus/${menu}/register`), dish = (r, name) => r.dishes.find((d) => d.name === name);
    const fresh = (await owner.req("POST", "/api/menus", { orgId: org.id, name: "From the register", locationId: store.id, template: "blank" })).data;
    const known = (await reg(owner, fresh.id)).data?.register, sides = known?.dishes.filter((d) => d.category === "Sides") ?? [];
    check("register: the editor gets its items by category", known?.provider === "Clover" && sides.length === 3 && dish(known, "Cheese Pizza")?.cells.length === 2 && dish(known, "Cheese Pizza").on === false, JSON.stringify(known)?.slice(0, 400));
    check("register: … only for people who can open the menu", (await reg(other, fresh.id)).status === 404 && (await reg(mgr, fresh.id)).status >= 400);
    const save = async (edit) => { const m = (await owner.req("GET", `/api/menus/${fresh.id}`)).data; edit(m.design); return owner.req("PUT", `/api/menus/${fresh.id}`, { version: m.version, design: m.design }); };
    const money = (c) => (c.cents / 100).toFixed(2), follows = async () => Object.values((await reg(owner, fresh.id)).data.register.follows).map((f) => f.id).sort().join();
    const pizzas = ["Cheese Pizza", "Pepperoni Pizza"].map((n) => dish(known, n));
    const first = await save((d) => { d.slides[0].elements = [
      { ...list("fp", "Our Pizzas", 60, [{ id: "c1", label: "Small" }, { id: "c2", label: "Large" }], pizzas.map((p, i) => ({ id: `r${i}`, name: p.name, prices: p.cells.map(money), pos: p.cells.map((c) => c.id) }))), titleFont: "'Pacifico', cursive", panel: { fill: "#222222", pad: 24 } },
      { ...list("fs", "Bites", 900, [{ id: "c1", label: "" }], sides.map((p, i) => ({ id: `r${i}`, name: p.name, prices: p.cells.map(money), pos: p.cells.map((c) => c.id) }))), takes: "Sides" }]; });
    const ids = [...pizzas, ...sides].flatMap((p) => p.cells.map((c) => c.id)).sort().join(), stored = JSON.stringify((await owner.req("GET", `/api/menus/${fresh.id}`)).data.design);
    check("register: picked items are linked by saving the menu", first.status === 200 && (await follows()) === ids && !stored.includes('"pos"') && stored.includes("titleFont") && stored.includes('"panel"'), JSON.stringify([first.data, await follows(), ids]).slice(0, 500));
    const renamed = await save((d) => { const [t] = d.slides[0].elements; t.title = "Pies"; t.columns[0].label = "12\""; t.rows[0].name = "The Margherita"; t.rows.reverse(); });
    check("register: another name, title, size or place keeps the link", renamed.status === 200 && (await follows()) === ids && renamed.data.kept?.some((k) => k.name === "The Margherita"), JSON.stringify(renamed.data.kept));
    await owner.req("PATCH", `/api/locations/${store.id}`, { defaultMenuId: fresh.id });
    shop.find((i) => i.name === "Cheese Pizza Small").price = 1250; await sync();
    check("register: … and its price still changes", (await shown()).rows["The Margherita"] === "12.50|18.00", JSON.stringify((await shown()).rows));
    await owner.req("PATCH", api, { whenNew: "ask" });
    shop.push(item("Truffle Fries", 850, "Sides"), item("Gift Mug", 1500, "Other")); await sync();
    now = await shown();
    check("register: a section takes its category's new items, and only those", now.rows["Truffle Fries"] === "8.50" && !("Gift Mug" in now.rows), JSON.stringify(now.rows));
    const wizard = await (await fetch(`${BASE}/admin/locations/${store.id}/import?from=pos`, { headers: { cookie: owner.cookie } })).text();
    check("register: a menu can start from its items", wizard.includes("New menu from Clover") && wizard.includes("Pizza") && !wizard.includes("Paste a menu list"));

    // the assistant and the register, with a pretend Claude (the server's ANTHROPIC_API_URL points at it)
    if (/^http:\/\/localhost:\d+$/.test(process.env.ANTHROPIC_API_URL ?? "")) {
      let turns = [], asked = [];
      const claude = createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)); q.on("end", () => {
        if (!q.url.startsWith("/v1/messages")) { r.setHeader("content-type", "application/json"); return r.end(JSON.stringify({ data: [{ type: "model", id: "claude-test", display_name: "Test", created_at: "2026-01-01T00:00:00Z" }], has_more: false, first_id: null, last_id: null })); }
        asked.push(JSON.parse(b));
        const t = turns.shift() ?? { text: "Finished." }, say = (e) => r.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
        r.setHeader("content-type", "text/event-stream");
        say({ type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "claude-test", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } } });
        const blocks = t.text ? [[{ type: "text", text: "" }, { type: "text_delta", text: t.text }]] : t.calls.map(([name, input], i) => [{ type: "tool_use", id: `t${asked.length}${i}`, name, input: {} }, { type: "input_json_delta", partial_json: JSON.stringify(input) }]);
        blocks.forEach(([start, delta], index) => { say({ type: "content_block_start", index, content_block: start }); say({ type: "content_block_delta", index, delta }); say({ type: "content_block_stop", index }); });
        say({ type: "message_delta", delta: { stop_reason: t.calls ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } }); say({ type: "message_stop" }); r.end();
      }); });
      await new Promise((ok) => claude.listen(Number(new URL(process.env.ANTHROPIC_API_URL).port), ok));
      try {
        const key = await owner.req("PUT", "/api/ai/settings", { orgId: org.id, storeId: store.id, provider: "anthropic", model: "claude-test", key: "sk-test-aaaaaaaaaaaaaaaaaaaaaaaa" });
        const before = (await owner.req("GET", `/api/menus/${fresh.id}`)).data.design, t0 = before.slides[0].elements[0];
        const ask = async (design, ...script) => { turns = [...script]; asked = [];
          const answer = await fetch(`${BASE}/api/ai/design`, { method: "POST", headers: { cookie: owner.cookie, "content-type": "application/json" }, body: JSON.stringify({ menuId: fresh.id, design, request: "add our pizzas in cursive" }) });
          return (await answer.text()).trim().split("\n").map((l) => JSON.parse(l)).find((e) => e.t !== "status" && e.t !== "text" && e.t !== "ping"); };
        const got = await ask(before, { calls: [["add_register_section", { slide: 0, category: "pizza", design: "cursive" }]] });
        const sec = got?.design?.slides.flatMap((x) => x.elements).find((e) => e.takes === "Pizza"), said = JSON.stringify(asked[0]?.messages ?? "");
        check("assistant: adds a category with real items, prices and links", key.status === 200 && sec?.titleFont?.includes("Pacifico") && sec.rows.length === 1 && sec.rows[0].name === "Hawaiian Pizza" && sec.rows[0].prices.join() === "15.00,22.00" && sec.rows[0].pos.join() === wings.map((w) => w.id).join(), JSON.stringify([key.data, got, asked[1]?.messages?.at(-1)]).slice(0, 700));
        check("assistant: knows the register's categories", said.includes("<register") && said.includes("Pizza: 3 item(s), 2 on this menu"), said.slice(-400));
        check("assistant: a section brings no background of its own", sec && !sec.panel && !sec.titleBg);
        const again = await ask(before, { calls: [["update_element", { slide: 0, id: t0.id, changes: { rows: t0.rows.map((r, i) => ({ name: i ? r.name : "Spicy One", prices: r.prices })) } }], ["add_register_section", { slide: 0, category: "Wine" }]] });
        check("assistant: a name it changes keeps its line, and it can't make up a category", again?.design?.slides[0].elements[0].rows.map((r) => r.id).join() === t0.rows.map((r) => r.id).join() && JSON.stringify(asked[1]).includes("category must be one of"));
        await owner.req("DELETE", "/api/ai/settings", { orgId: org.id, storeId: store.id });
      } finally { claude.close(); }
    }
    await owner.req("PATCH", `/api/locations/${store.id}`, { defaultMenuId: made.id });
    await owner.req("DELETE", `${api}?store=${store.id}`);
    now = await shown();
    check("register: disconnected, the boards stay", now.rows["Cheese Pizza"] === "12.50|18.00", JSON.stringify(now.rows));
  } finally { clover.close(); }
}
{
  const full = async (c, path) => { const r = await fetch(BASE + path, { headers: { cookie: c.cookie }, redirect: "manual" }); return { status: r.status, text: await r.text() }; };
  const own = await full(owner, `/admin/locations/${locB.id}/pos`), man = await full(mgr, `/admin/locations/${locB.id}/pos`);
  check("pos: each store has a Point of sale tab the owner connects from", own.status === 200 && own.text.includes("Connect Clover") && own.text.includes("Connect Square"), String(own.status));
  check("pos: the store's manager sees it but can't connect", man.status === 200 && !man.text.includes("Connect Clover"));
  check("pos: not another store's manager", (await page(mgr, `/admin/locations/${locA.id}/pos`)).status === 404);
  check("pos: the franchise-level tab is gone", (await page(owner, `/admin/orgs/${org.id}/pos`)).status === 307);
  check("pos: link counts and Confirm all, only for a real account", (await owner.req("GET", `/api/pos/${noConn}/links`)).status === 404
    && (await owner.req("POST", `/api/pos/${noConn}/links`, { confirm: "suggested" })).status === 404);

  // --- importing a store's current menu ---
  const imp = await full(owner, `/admin/locations/${locB.id}/import`);
  check("import: the owner opens the wizard, with every way in", imp.status === 200 && imp.text.includes("Import their current menu")
    && imp.text.includes("Paste a menu list") && imp.text.includes("Paste a design (HTML)"), String(imp.status));
  check("import: without AI it says so and points to the other ways", storeAi.data.server !== null || imp.text.includes("Reading pictures needs AI"));
  check("import: the Menus tab links to it", (await full(owner, `/admin/locations/${locB.id}/menus`)).text.includes(`/admin/locations/${locB.id}/import`));
  check("import: the store's manager can import, not into another store", (await page(mgr, `/admin/locations/${locB.id}/import`)).status === 200
    && (await page(mgr, `/admin/locations/${locA.id}/import`)).status === 404);
  const shot = { mediaType: "image/png", data: Buffer.from(png).toString("base64") };
  check("import: reading needs a login", (await new Client().req("POST", "/api/import/read", { locationId: locB.id, image: shot })).status === 401);
  check("import: not another franchise's store", (await other.req("POST", "/api/import/read", { locationId: locB.id, image: shot })).status === 404);
  check("import: only a picture is read", (await owner.req("POST", "/api/import/read", { locationId: locB.id, image: { mediaType: "text/html", data: "PGI+" } })).status === 400);
  const noAiRead = await owner.req("POST", "/api/import/read", { locationId: locB.id, image: shot });
  check("import: a store without AI is told so", storeAi.data.server !== null || (noAiRead.status === 503 && noAiRead.data.error.includes("Airport T2")), JSON.stringify(noAiRead));
}

// --- offline alerts: opening hours, the franchise's setting, people's own emails ---
const week = [null, [420, 1260], [420, 1260], [420, 1260], [420, 1260], [420, 1320], [480, 1080]];
check("hours: a store's manager sets its opening hours", (await mgr.req("PUT", `/api/locations/${locB.id}/hours`, { hours: week })).status === 200);
check("hours: not another store's", (await mgr.req("PUT", `/api/locations/${locA.id}/hours`, { hours: week })).status === 404
  && (await other.req("PUT", `/api/locations/${locB.id}/hours`, { hours: week })).status === 404);
check("hours: nonsense refused", (await owner.req("PUT", `/api/locations/${locB.id}/hours`, { hours: [[0, 5000]] })).status === 400);
const hist = (await owner.req("GET", `/api/activity?store=${locB.id}`)).data;
check("hours: the change is in the store's history", JSON.stringify(hist).includes("store.hours"));
check("alerts: a manager can't change the franchise's setting", (await mgr.req("PATCH", `/api/orgs/${org.id}/alerts`, { on: false, minutes: 10 })).status === 403);
check("alerts: only the offered times", (await owner.req("PATCH", `/api/orgs/${org.id}/alerts`, { on: true, minutes: 7 })).status === 400);
const al = await owner.req("PATCH", `/api/orgs/${org.id}/alerts`, { on: true, minutes: 15 });
check("alerts: the owner sets them to 15 minutes", al.status === 200 && al.data.minutes === 15 && al.data.on === true);
check("alerts: another franchise can't", (await other.req("PATCH", `/api/orgs/${org.id}/alerts`, { on: false, minutes: 10 })).status === 404);
check("alerts: a person turns their emails off", (await mgr.req("PATCH", "/api/account", { alertEmails: false })).status === 200
  && (await mgr.req("PATCH", "/api/account", { alertEmails: "no" })).status === 400);
check("alerts: only the platform admin runs the check by hand", (await owner.req("POST", "/api/alerts/check")).status === 403
  && (await admin.req("POST", "/api/alerts/check")).status === 200);
const storeHtml = await (await fetch(`${BASE}/admin/locations/${locB.id}/settings`, { headers: { cookie: owner.cookie } })).text();
check("alerts: the store's settings show its opening hours", storeHtml.includes("Opening hours") && storeHtml.includes("Mon–Thu 7:00 AM – 9:00 PM"));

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

// --- History: who changed what, seen by the owner and the store's manager, and undone ---
{
  const hist = async (c, qs = "") => (await c.req("GET", `/api/activity${qs}`)).data?.items ?? [];
  const find = (items, pred) => items.find(pred);

  // a manager edits their store's menu and the store's phone number
  const mMenu = (await mgr.req("POST", "/api/menus", { name: "Airport Specials", template: "cafe" })).data;
  const mFull = (await mgr.req("GET", `/api/menus/${mMenu.id}`)).data;
  check("history: manager saves own menu", (await mgr.req("PUT", `/api/menus/${mMenu.id}`, { version: mFull.version, name: "Airport Deals", design: mFull.design })).status === 200);
  check("history: manager edits the store", (await mgr.req("PATCH", `/api/locations/${locB.id}`, { phone: "555-0101" })).status === 200);

  const ownerSees = await hist(owner, `?store=${locB.id}`);
  const edit = find(ownerSees, (a) => a.action === "menu.edit" && a.target_id === mMenu.id);
  check("history: owner sees the manager's menu change, with who and what", !!edit && edit.user_id && !!edit.location_name && edit.details.some((d) => d.from === "Airport Specials" && d.to === "Airport Deals"), JSON.stringify(edit));
  const mgrSees = await hist(mgr);
  check("history: manager sees their own changes", mgrSees.some((a) => a.id === edit?.id) && mgrSees.some((a) => a.action === "store.edit"));
  check("history: manager doesn't see other stores", mgrSees.every((a) => a.location_id === locB.id));
  const otherOwner = new Client();
  await otherOwner.own({ email: `other-${suffix}@test.dev`, password: "password123" });
  check("history: another franchise's owner can't see or undo it", !(await hist(otherOwner)).some((a) => a.org_id === org.id)
    && (await otherOwner.req("POST", `/api/activity/${edit.id}/undo`)).status === 404);
  check("history: filter by person and kind", (await hist(owner, `?kind=store&store=${locB.id}`)).every((a) => a.action.startsWith("store."))
    && (await hist(owner, `?user=${edit.user_id}`)).every((a) => a.user_id === edit.user_id));

  // the owner undoes the manager's store edit; the manager undoes their own menu edit
  const storeEdit = find(await hist(owner, `?store=${locB.id}&kind=store`), (a) => a.action === "store.edit" && a.details.some((d) => d.to === "555-0101"));
  check("history: owner can undo the manager's change", storeEdit?.can_undo === true);
  check("history: owner undoes it", (await owner.req("POST", `/api/activity/${storeEdit.id}/undo`)).status === 200);
  const undid = find(await hist(owner, `?store=${locB.id}&kind=store`), (a) => a.undo_of === storeEdit.id);
  check("history: undo puts the store back", undid?.details.some((d) => d.from === "555-0101"), JSON.stringify(undid?.details));
  const after = await hist(mgr);
  check("history: the manager sees it was undone, and by whom", find(after, (a) => a.id === storeEdit.id)?.undone_by_name === "Olive Owner"
    && after.some((a) => a.undo_of === storeEdit.id));
  check("history: an undone change can't be undone twice", (await owner.req("POST", `/api/activity/${storeEdit.id}/undo`)).status === 409);

  check("history: manager undoes their own menu edit", (await mgr.req("POST", `/api/activity/${edit.id}/undo`)).status === 200);
  check("history: the menu has its old name back", (await mgr.req("GET", `/api/menus/${mMenu.id}`)).data.name === "Airport Specials");
  const undoEntry = find(await hist(mgr), (a) => a.undo_of === edit.id);
  check("history: undoing the undo redoes it", (await mgr.req("POST", `/api/activity/${undoEntry.id}/undo`)).status === 200
    && (await mgr.req("GET", `/api/menus/${mMenu.id}`)).data.name === "Airport Deals"
    && !find(await hist(mgr), (a) => a.id === edit.id).undone_at);

  // franchise-level changes are the owner's to undo
  check("history: owner renames the franchise", (await owner.req("PATCH", `/api/orgs/${org.id}`, { name: `Test Pizza Group ${suffix}` })).status === 200);
  const rename = find(await hist(owner), (a) => a.action === "franchise.rename");
  check("history: manager can't see or undo franchise changes", !(await hist(mgr)).some((a) => a.id === rename.id)
    && (await mgr.req("POST", `/api/activity/${rename.id}/undo`)).status === 404);
  check("history: owner undoes the rename", (await owner.req("POST", `/api/activity/${rename.id}/undo`)).status === 200
    && (await admin.req("GET", `/api/activity?org=${org.id}&kind=franchise`)).data.items.some((a) => a.undo_of === rename.id));

  // a store price on the franchise menu: the manager changed it, the owner undoes it
  check("history: manager sets a store price", (await setPrices(mgr, [locB.id, "9.99"])).status === 200);
  const priceEdit = find(await hist(owner, `?kind=prices&store=${locB.id}`), (a) => a.action === "prices.edit");
  check("history: the price change reads old → new", priceEdit?.details.some((d) => d.to === "9.99"), JSON.stringify(priceEdit?.details));
  check("history: manager can undo their store's price", priceEdit?.can_undo === true);
  await owner.req("POST", `/api/activity/${priceEdit.id}/undo`);
  const bookNow = (await mgr.req("GET", `/api/prices?org=${org.id}&store=${locB.id}`)).data;
  check("history: undo removes the store price", !JSON.stringify(bookNow).includes("9.99"));

  // a later change by someone else: undo asks first, then puts both back
  const v = (await owner.req("GET", `/api/menus/${mMenu.id}`)).data;
  await owner.req("PUT", `/api/menus/${mMenu.id}`, { version: v.version, name: "Owner Name", design: v.design });
  await admin.req("PUT", `/api/menus/${mMenu.id}`, { version: v.version + 1, name: "Admin Name", design: v.design });
  const ownerEdit = find(await hist(owner, `?store=${locB.id}`), (a) => a.action === "menu.edit" && a.details.some((d) => d.to === "Owner Name"));
  check("history: shows that it was changed again since", ownerEdit?.newer === 1);
  const blocked = await owner.req("POST", `/api/activity/${ownerEdit.id}/undo`);
  check("history: undo warns about the later change", blocked.status === 409 && /later change/.test(blocked.data.error));
  check("history: undo with the later change", (await owner.req("POST", `/api/activity/${ownerEdit.id}/undo`, { force: true })).status === 200
    && (await owner.req("GET", `/api/menus/${mMenu.id}`)).data.name === "Airport Deals");
  check("history: the later change shows as undone too", !!find(await hist(owner, `?store=${locB.id}`), (a) => a.details.some((d) => d.to === "Admin Name"))?.undone_at);

  // screens: deleting one can be undone
  const scr = (await mgr.req("POST", `/api/locations/${locB.id}/screens`, { name: "Menu Wall" })).data;
  await mgr.req("DELETE", `/api/screens/${scr.id}`);
  const del = find(await hist(mgr), (a) => a.action === "screen.delete" && a.target_id === scr.id);
  check("history: deleting a screen is undoable", del?.can_undo === true && (await mgr.req("POST", `/api/activity/${del.id}/undo`)).status === 200);
  check("history: the screen is back", (await mgr.req("PATCH", `/api/screens/${scr.id}`, { name: "Menu Wall" })).status === 200);

  // the pages
  check("history page opens for each role", (await page(admin, "/admin/history")).status === 200 && (await page(owner, "/admin/history")).status === 200
    && (await page(mgr, "/admin/history")).status === 200 && (await page(mgr, `/admin/locations/${locB.id}/history`)).status === 200
    && (await page(owner, `/admin/orgs/${org.id}/history`)).status === 200);
  check("franchise history is closed to managers and other franchises", (await page(mgr, `/admin/orgs/${org.id}/history`)).status === 404
    && (await page(otherOwner, `/admin/orgs/${org.id}/history`)).status !== 200 && (await page(mgr, `/admin/locations/${locA.id}/history`)).status === 404);
}

// --- TV Home screen: store details and choosing the menu from the TV; quiet outages; app version; analytics ---
{
  const home = await tvB.req("GET", "/api/device/home", null, authTvB);
  check("TV home: its store and the menus it may show", home.status === 200 && !!home.data.store.name && home.data.menus.some((m) => m.id === menu.id && m.scope === "franchise")
    && home.data.storeDefault?.id === menu.id && !home.data.menus.some((m) => m.id === storeMenu.id), JSON.stringify(home.data).slice(0, 300));
  check("TV home: says which TV app is newest", home.data.app?.versionCode >= 4);
  check("TV home needs the TV's token", (await new Client().req("GET", "/api/device/home")).status === 401);
  check("TV can't pick another store's menu", (await tvB.req("POST", "/api/device/menu", { menuId: storeMenu.id }, authTvB)).status === 400);
  const own = home.data.menus.find((m) => m.scope === "store");
  check("TV picks a menu itself", (await tvB.req("POST", "/api/device/menu", { menuId: own.id }, authTvB)).status === 200
    && (await tvB.req("GET", "/api/device/config", null, authTvB)).data.etag.startsWith(own.id));
  const tvChange = (await owner.req("GET", `/api/activity?store=${locB.id}`)).data.items.find((a) => a.action === "screen.edit" && a.user_name.startsWith("TV"));
  check("the TV's choice shows in History for the owner, and can be undone", !!tvChange && tvChange.can_undo && tvChange.summary.includes(own.name));
  check("undo puts the TV back on the store's menu", (await owner.req("POST", `/api/activity/${tvChange.id}/undo`)).status === 200
    && (await tvB.req("GET", "/api/device/config", null, authTvB)).data.etag.startsWith(menu.id));
  check("TV goes back to the store default", (await tvB.req("POST", "/api/device/menu", { menuId: null }, authTvB)).status === 200);

  // "Update the TV app" from the website: an old (0.3) app is told how to install the new one; others can't ask
  const upd = await owner.req("POST", `/api/screens/${home.data.screen.id}/update-app`);
  check("update from the website: a 0.3 TV is told to install the new app once", upd.status === 409 && /Downloader/.test(upd.data?.error ?? ""), JSON.stringify(upd.data));
  check("update from the website: other franchises can't", (await other.req("POST", `/api/screens/${home.data.screen.id}/update-app`)).status !== 200);

  // the Editor on the TV: locked until the store has a PIN; a shared menu is saved as the store's own copy
  check("TV editor: no PIN yet, so it stays locked", (await tvB.req("POST", "/api/device/editor/unlock", { pin: "1234" }, authTvB)).status === 409
    && (await tvB.req("GET", "/api/device/editor", null, authTvB)).data.pinSet === false);
  check("TV editor PIN: digits only, not one digit repeated", (await owner.req("PUT", `/api/locations/${locB.id}/tv-pin`, { pin: "12" })).status === 400
    && (await owner.req("PUT", `/api/locations/${locB.id}/tv-pin`, { pin: "1111" })).status === 400);
  check("TV editor PIN: another franchise can't set it", (await other.req("PUT", `/api/locations/${locB.id}/tv-pin`, { pin: "4821" })).status !== 200);
  check("TV editor PIN: the store manager sets it", (await mgr.req("PUT", `/api/locations/${locB.id}/tv-pin`, { pin: "4821" })).status === 200);
  const pinPage = await fetch(BASE + `/admin/locations/${locB.id}/settings`, { headers: { cookie: mgr.cookie } }).then((r) => r.text());
  check("the store's settings show the PIN is on, never the PIN or its hash", pinPage.includes("With a PIN") && !pinPage.includes("scrypt$"));
  check("TV editor: locked before the PIN", (await tvB.req("GET", "/api/device/editor", null, authTvB)).data.unlocked === false
    && (await tvB.req("POST", "/api/device/editor/save", { menuId: menu.id, design: {} }, authTvB)).status === 403);
  check("TV editor: a wrong PIN is refused", (await tvB.req("POST", "/api/device/editor/unlock", { pin: "1234" }, authTvB)).status === 400);
  check("TV editor: the right PIN opens it", (await tvB.req("POST", "/api/device/editor/unlock", { pin: "4821" }, authTvB)).status === 200);
  const ed = (await tvB.req("GET", "/api/device/editor", null, authTvB)).data;
  check("TV editor: the menu this TV shows, marked as shared", ed.unlocked && ed.menu?.id === menu.id && ed.menu.shared === true && ed.menu.design?.slides?.length > 0, JSON.stringify(ed).slice(0, 200));
  check("TV editor: no AI key for the store, so the assistant says so", (await tvB.req("POST", "/api/device/editor/assist", { design: ed.menu.design, request: "make it snowy" }, authTvB)).status === 503);
  const snowy = { ...ed.menu.design, slides: ed.menu.design.slides.map((sl) => ({ ...sl, background: "#0b2540", effect: { type: "snow", color: "#ffffff", strength: 0.6 } })) };
  const saved1 = await tvB.req("POST", "/api/device/editor/save", { menuId: menu.id, version: ed.menu.version, design: snowy, what: "Winter frost look" }, authTvB);
  check("TV editor: saving a shared menu makes the store's own copy", saved1.status === 200 && saved1.data.copied === true && saved1.data.menuId !== menu.id, JSON.stringify(saved1.data));
  check("TV editor: the franchise menu itself is untouched", (await owner.req("GET", `/api/menus/${menu.id}`)).data.design.slides[0].effect?.type !== "snow");
  const cfgAfter = (await tvB.req("GET", "/api/device/config", null, authTvB)).data;
  check("TV editor: the TV shows the saved copy, snow and all", cfgAfter.etag.startsWith(saved1.data.menuId) && cfgAfter.design.slides[0].effect?.type === "snow");
  const tvHist = (await owner.req("GET", `/api/activity?store=${locB.id}`)).data.items;
  check("TV editor: History shows the copy and the switch, made by the TV", tvHist.some((a) => a.action === "menu.create" && a.user_name.startsWith("TV") && a.summary.includes("Winter frost look"))
    && tvHist.some((a) => a.action === "screen.edit" && a.user_name.startsWith("TV") && a.summary.includes(saved1.data.name)));
  const ed2 = (await tvB.req("GET", "/api/device/editor", null, authTvB)).data;
  check("TV editor: now editing the store's own copy", ed2.menu.id === saved1.data.menuId && ed2.menu.shared === false);
  check("TV editor: a stale version is refused", (await tvB.req("POST", "/api/device/editor/save", { menuId: ed2.menu.id, version: ed2.menu.version - 1, design: snowy }, authTvB)).status === 409);
  const saved2 = await tvB.req("POST", "/api/device/editor/save", { menuId: ed2.menu.id, version: ed2.menu.version, design: { ...snowy, slides: snowy.slides.map((sl) => ({ ...sl, background: "#123456" })) } }, authTvB);
  check("TV editor: saving the store's own menu updates it", saved2.status === 200 && saved2.data.copied === false && saved2.data.version === ed2.menu.version + 1);
  check("TV editor: a design that isn't one is refused", (await tvB.req("POST", "/api/device/editor/save", { menuId: ed2.menu.id, version: saved2.data.version, design: { slides: "no" } }, authTvB)).status === 400);
  check("TV editor: changing the PIN locks the TV again", (await owner.req("PUT", `/api/locations/${locB.id}/tv-pin`, { pin: "7350" })).status === 200
    && (await tvB.req("GET", "/api/device/editor", null, authTvB)).data.unlocked === false);
  for (let i = 0; i < 5; i++) await tvB.req("POST", "/api/device/editor/unlock", { pin: "0000" }, authTvB);
  check("TV editor: too many wrong PINs lock it out for a while", (await tvB.req("POST", "/api/device/editor/unlock", { pin: "7350" }, authTvB)).status === 429);
  // a store can take the PIN away: the Editor opens on every TV with no PIN, until a PIN is set or it's turned off
  check("TV editor: another franchise can't remove the PIN", (await other.req("PUT", `/api/locations/${locB.id}/tv-pin`, { open: true })).status !== 200);
  check("TV editor: the manager removes the PIN", (await mgr.req("PUT", `/api/locations/${locB.id}/tv-pin`, { open: true })).status === 200);
  const open1 = (await tvB.req("GET", "/api/device/editor", null, authTvB)).data;
  check("TV editor: with no PIN it's open straight away", open1.unlocked === true && open1.noPin === true && !!open1.menu?.id, JSON.stringify(open1).slice(0, 120));
  check("TV editor: with no PIN, saving works without unlocking", (await tvB.req("POST", "/api/device/editor/save", { menuId: open1.menu.id, version: open1.menu.version, design: open1.menu.design }, authTvB)).status === 200);
  const openPage = await fetch(BASE + `/admin/locations/${locB.id}/settings`, { headers: { cookie: mgr.cookie } }).then((r) => r.text());
  check("the store's settings say anyone with the remote can edit", openPage.includes("On, no PIN") && openPage.includes("Set a PIN"));
  check("History shows the PIN was removed", (await owner.req("GET", `/api/activity?store=${locB.id}`)).data.items.some((a) => a.summary.includes("removed the TV editor PIN")));
  check("TV editor: turned off, it's locked again", (await mgr.req("PUT", `/api/locations/${locB.id}/tv-pin`, { pin: "" })).status === 200
    && (await tvB.req("GET", "/api/device/editor", null, authTvB)).data.pinSet === false
    && (await tvB.req("POST", "/api/device/editor/save", { menuId: open1.menu.id, design: {} }, authTvB)).status === 403);
  await tvB.req("POST", "/api/device/menu", { menuId: null }, authTvB);

  // the app version comes with each check-in; analytics is for the Boardly team only
  const newest = home.data.app;
  if (newest.versionCode > 4) {
    await tvB.req("GET", "/api/device/config", null, { ...authTvB, "x-boardly-app": "4 0.4.0" });
    check("update from the website: a 0.4 TV is asked to update", (await mgr.req("POST", `/api/screens/${home.data.screen.id}/update-app`)).status === 200
      && !!(await tvB.req("GET", "/api/device/config", null, authTvB)).data.updateId);
  }
  await tvB.req("GET", "/api/device/config", null, { ...authTvB, "x-boardly-app": `${newest.versionCode} ${newest.versionName}` });
  const upd2 = await mgr.req("POST", `/api/screens/${home.data.screen.id}/update-app`);
  check("update from the website: a TV with the newest app is told so", upd2.status === 409 && /newest/.test(upd2.data?.error ?? "") && !(await tvB.req("GET", "/api/device/config", null, authTvB)).data.updateId, JSON.stringify(upd2.data));
  // AI credits: only Boardly can add extra AI; the editor's meter is empty without Boardly's own key
  check("AI credits: owners can't add extra AI", (await owner.req("PUT", "/api/ai/credits", { orgId: org.id, storeId: locB.id, monthly: 10, thisMonth: 0 })).status === 403);
  check("AI credits: admin adds extra AI", (await admin.req("PUT", "/api/ai/credits", { orgId: org.id, storeId: locB.id, monthly: "10", thisMonth: "0" })).status === 200);
  check("AI credits: bad amount refused", (await admin.req("PUT", "/api/ai/credits", { orgId: org.id, storeId: locB.id, monthly: "lots" })).status === 400);
  // automatic updates: the franchise's quiet hours (a TV on the newest app is never told; managers can't change them)
  check("TV updates: managers can't set the franchise's hours", (await mgr.req("PATCH", `/api/orgs/${org.id}/tv-updates`, { auto: true, from: 120, to: 240 })).status === 403);
  check("TV updates: the owner sets them", (await owner.req("PATCH", `/api/orgs/${org.id}/tv-updates`, { auto: true, from: 0, to: 1439 })).status === 200);
  check("TV updates: a store can have its own", (await owner.req("PATCH", `/api/locations/${locB.id}/tv-updates`, { from: 60, to: 180 })).status === 200
    && (await owner.req("PATCH", `/api/locations/${locB.id}/tv-updates`, { from: null })).status === 200);
  check("TV updates: a TV on the newest app isn't told to update", (await tvB.req("GET", "/api/device/config", null, { ...authTvB, "x-boardly-app": `${newest.versionCode} ${newest.versionName} quiet` })).data.autoUpdate === null);
  check("TV updates: the TV reports how a quiet update went", (await tvB.req("POST", "/api/device/update-status", { state: "error", message: "no internet" }, authTvB)).status === 200);
  const tvu = await fetch(BASE + `/admin/orgs/${org.id}/tv`, { headers: { cookie: owner.cookie } }).then((r) => r.text());
  check("TV updates tab lists stores and TVs", tvu.includes("Automatic updates") && tvu.includes("Up to date") && tvu.includes(locB.name));
  check("TV updates tab is closed to managers", (await page(mgr, `/admin/orgs/${org.id}/tv`)).status === 404);
  const html = await fetch(BASE + "/admin/analytics", { headers: { cookie: admin.cookie } }).then((r) => r.text());
  check("analytics shows stores, TVs and app versions", html.includes("Needs attention") && html.includes(`Boardly ${newest.versionName}`) && html.includes("TV outages"));
  const tab = async (t) => { const r = await fetch(`${BASE}/admin/analytics/${t}`, { headers: { cookie: admin.cookie } }); return { status: r.status, html: await r.text() }; };
  const [render, supabase, ai] = await Promise.all(["render", "supabase", "ai"].map(tab));
  check("analytics: Render's tab shows data out, processor, memory and requests", render.status === 200 && ["Data out each day", "Processor", "Memory", "Requests", "Time to answer"].every((t) => render.html.includes(t)));
  check("analytics: Supabase's tab shows space, connections and data out", supabase.status === 200 && ["Space used", "Connections", "Supabase data out", "Biggest tables"].every((t) => supabase.html.includes(t)));
  check("analytics: the AI tab has usage and prices", ai.status === 200 && ai.html.includes("AI usage this month") && ai.html.includes("Prices per model"));
  const shut = await Promise.all(["", "/render", "/supabase", "/ai"].flatMap((t) => [owner, mgr].map(async (w) => (await page(w, `/admin/analytics${t}`)).status)));
  check("analytics is closed to owners and managers", shut.every((x) => x === 404), shut.join());
  check("only admins set AI prices", (await owner.req("PUT", "/api/analytics/ai-prices", { model: "m", input: 1, output: 2 })).status === 403);
  check("AI price saved", (await admin.req("PUT", "/api/analytics/ai-prices", { model: `test-model-${suffix}`, input: "3", output: "$15" })).status === 200);
  check("bad AI price refused", (await admin.req("PUT", "/api/analytics/ai-prices", { model: "m", input: "lots", output: 1 })).status === 400);
  check("AI price removed", (await admin.req("PUT", "/api/analytics/ai-prices", { model: `test-model-${suffix}`, input: "", output: "" })).status === 200);
  check("privacy policy is public", (await fetch(BASE + "/privacy")).status === 200);
}

// --- Boardly Helper: a computer at the store installs the TV app and connects the TV, no code typed on the TV ---
{
  const { spawn } = await import("node:child_process");
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path"), net = await import("node:net");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "boardly-helper-"));
  const adbLog = path.join(tmp, "adb.log");
  const waitFor = async (fn, ms = 20_000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 300)); } };
  const fakeTv = net.createServer((c) => c.destroy()).listen(5555, "127.0.0.1");

  const link = await owner.req("POST", `/api/locations/${locA.id}/helpers`);
  check("helper: link code", link.status === 201 && /^[A-Z0-9]{6}$/.test(link.data.code));
  const proc = spawn(process.execPath, ["helper/boardly-helper.cjs", "--server", BASE], {
    env: { ...process.env, BOARDLY_ADB: path.resolve("helper/test/fake-adb.cjs"), BOARDLY_HELPER_CONFIG: path.join(tmp, "helper.json"), BOARDLY_SCAN_ONLY: "192.168.77.20", BOARDLY_PROBE_VIA: "127.0.0.1", FAKE_ADB_LOG: adbLog },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let out = "";
  proc.stdout.on("data", (d) => { out += d; });
  proc.stderr.on("data", (d) => { out += d; });
  await waitFor(() => out.includes("Code:"));
  proc.stdin.write("ZZZZZZ\n");
  await waitFor(() => out.includes("wasn't recognized"));
  check("helper: a wrong code is refused", out.includes("wasn't recognized"));
  proc.stdin.write(`${link.data.code}\n`);
  const linked = await waitFor(async () => { const r = (await owner.req("GET", `/api/helpers/${link.data.helperId}`)).data; return r?.linked && r.online ? r : null; });
  check("helper: links with the code and shows as running", !!linked && typeof linked.computer === "string");
  check("helper: a code works once", (await new Client().req("POST", "/api/helper/link", { code: link.data.code })).status === 404);
  check("helper: listed for the store", (await owner.req("GET", `/api/locations/${locA.id}/helpers`)).data.helpers.some((h) => h.id === link.data.helperId));
  const other = new Client();
  await other.own({ email: `other-${suffix}@test.dev`, password: "password123" });
  check("helper: another franchise can't see it", (await other.req("GET", `/api/helpers/${link.data.helperId}`)).status === 404);
  check("helper: can't work for another franchise's store", (await admin.req("POST", `/api/helpers/${link.data.helperId}/jobs`, { kind: "scan", locationId: otherLoc.id })).status === 404);

  const jobDone = (id) => waitFor(async () => { const j = (await owner.req("GET", `/api/helper-jobs/${id}`)).data; return j && (j.status === "done" || j.status === "failed") ? j : null; }, 30_000);
  const scanJob = (await owner.req("POST", `/api/helpers/${link.data.helperId}/jobs`, { kind: "scan", locationId: locA.id })).data;
  const scanned = await jobDone(scanJob.id);
  const tv = scanned?.result?.tvs?.[0];
  check("helper: finds the TV on its network", scanned?.status === "done" && tv?.address === "192.168.77.20:5555" && tv.model === "onn. 4K Streaming Box" && tv.state === "ready", JSON.stringify(scanned));

  check("helper: only installs to local network addresses", (await owner.req("POST", `/api/helpers/${link.data.helperId}/jobs`, { kind: "install", locationId: locA.id, address: "8.8.8.8", screenId: "new" })).status === 400);
  const inst = (await owner.req("POST", `/api/helpers/${link.data.helperId}/jobs`, { kind: "install", locationId: locA.id, address: tv.address, screenId: "new", name: "Helper TV", menuId: menu.id })).data;
  check("helper: install job doesn't show the TV's token", inst?.id && !JSON.stringify(inst).includes("token"));
  const installed = await jobDone(inst.id);
  check("helper: installs the app and connects the screen", installed?.status === "done" && installed.result?.screenName === "Helper TV" && installed.steps.some((s) => /Installing/.test(s)), JSON.stringify(installed));
  const calls = fs.readFileSync(adbLog, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  check("helper: lets the app install its own updates", calls.some((c) => c.includes("appops") && c.includes("REQUEST_INSTALL_PACKAGES")));
  check("helper: lets the app reopen after a power cut", calls.some((c) => c.includes("appops") && c.includes("SYSTEM_ALERT_WINDOW")));
  const start = calls.find((c) => c.includes("am") && c.includes("start"));
  const tvToken = start?.[start.indexOf("token") + 1]?.replace(/^'|'$/g, ""); // quoted for the TV's own shell
  check("helper: opens the app at the online player with its token", start?.includes(`'${BASE}/player'`) && /^[\w-]{32,}$/.test(tvToken ?? ""));
  const tvAuth = { authorization: `Bearer ${tvToken}` };
  check("helper: the TV starts already connected", (await new Client().req("GET", "/api/device/pair", null, tvAuth)).data?.paired === true);
  const cfg = (await new Client().req("GET", "/api/device/config", null, tvAuth)).data;
  check("helper: the TV gets its screen and menu", cfg?.screenName === "Helper TV" && cfg.design?.slides?.length >= 1);

  // the box's serial number and MAC address: read by the helper, typed in, cleared with the TV
  check("hw: the scan reads each TV's serial and MAC", tv?.serial === "R9ONN4K0012345" && tv?.mac === "1C:3B:F3:12:AB:90", JSON.stringify(tv));
  const hwId = installed?.result?.screenId;
  const hwLog = (await owner.req("GET", `/api/screens/${hwId}/diag`)).data;
  check("hw: installing notes them on the screen", hwLog?.serial === "R9ONN4K0012345" && hwLog?.mac === "1C:3B:F3:12:AB:90", JSON.stringify(hwLog && { serial: hwLog.serial, mac: hwLog.mac }));
  check("hw: a bad MAC is refused", (await owner.req("PATCH", `/api/screens/${hwId}`, { mac: "not-a-mac" })).status === 400);
  const typed = await owner.req("PATCH", `/api/screens/${hwId}`, { serial: " SN-778 ", mac: "aa-bb-cc-dd-ee-0f" });
  check("hw: typed in, and the MAC written the usual way", typed.status === 200 && typed.data.serial === "SN-778" && typed.data.mac === "AA:BB:CC:DD:EE:0F", JSON.stringify(typed.data));
  // a TV that already runs Boardly: its app reports its address; a scan finding that address notes the box's details
  await new Client().req("POST", "/api/device/diag", { events: [], vitals: { ip: "192.168.77.20", app: "0.8.1" } }, tvAuth);
  fs.writeFileSync(adbLog + ".hasapp", "");
  const rescan = await jobDone((await owner.req("POST", `/api/helpers/${link.data.helperId}/jobs`, { kind: "scan", locationId: locA.id })).data.id);
  const matched = (await owner.req("GET", `/api/screens/${hwId}/diag`)).data;
  check("hw: Find TVs notes them on a TV that already runs Boardly", rescan?.status === "done" && rescan.result.tvs[0]?.hasApp && matched?.serial === "R9ONN4K0012345" && matched?.mac === "1C:3B:F3:12:AB:90", JSON.stringify({ s: matched?.serial, m: matched?.mac }));
  await owner.req("PATCH", `/api/screens/${hwId}`, { serial: "SN-778" });
  const html = async (p) => (await fetch(BASE + p, { headers: { cookie: owner.cookie } })).text();
  const tvsPage = await html("/admin/tvs");
  check("hw: the TVs page lists the TV with its serial", tvsPage.includes("SN-778") && tvsPage.includes("Helper TV"));
  const home = await html("/admin");
  check("hw: home says how many TVs are on or offline, and opens the list", /TVs? (is|are) (offline|on)|All \d+ TVs are on/.test(home) && home.includes('href="/admin/tvs"'));
  check("hw: another franchise can't set them", (await other.req("PATCH", `/api/screens/${hwId}`, { serial: "X123" })).status === 404);
  await owner.req("POST", `/api/screens/${hwId}/disconnect`);
  const gone = (await owner.req("GET", `/api/screens/${hwId}/diag`)).data;
  check("hw: disconnecting the TV clears them", gone?.serial === null && gone?.mac === null);

  check("helper: removed by the owner", (await owner.req("DELETE", `/api/helpers/${link.data.helperId}`)).status === 200);
  await waitFor(() => out.includes("removed from Boardly"), 10_000);
  check("helper: notices it was removed and asks for a new code", out.includes("removed from Boardly"));
  proc.kill();
  fakeTv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ------------------------------------------------------------ searching forgives accents and typos
{
  const { find } = await import("../src/lib/match.ts");
  const stores = ["Mokafé - Steinway", "Mokafe - Test", "Mokafé - Bay Ridge", "Harbor - Boston"];
  const got = (t) => find(stores, t, (s) => s, true).join("|");
  check("search: “mokafe” and “Mokafé” find the same stores", got("mokafe") === stores.slice(0, 3).join("|") && got("Mokafé") === got("mokafe"));
  check("search: a typo still finds the store", got("stienway") === stores[0] && got("bay rigde") === stores[2] && got("bayridge") === stores[2] && got("harbour") === stores[3], got("stienway"));
  check("search: something else finds nothing", got("pizza") === "" && got("12345") === "");
  check("search: an exact match isn't mixed with near ones", find(["Mocha", "Matcha", "Latte"], "mocha", (s) => s).join() === "Mocha");
}

// ------------------------------------------------------------ search from anywhere, copy a store, drafts, scan to connect
{
  const [a, b] = [new Client(), new Client()];
  const made = (await admin.req("POST", "/api/orgs", { name: `Copy Cafe ${suffix}`, ownerEmail: `copy-${suffix}@test.dev`, ownerName: "Copy Owner", ownerPassword: "password123" })).data;
  await a.login({ email: `copy-${suffix}@test.dev`, password: "password123" });
  await b.own({ email: `other-${suffix}@test.dev`, password: "password123" });
  const page = async (who, path) => { const r = await fetch(BASE + path, { headers: { cookie: who.cookie }, redirect: "manual" }); return { status: r.status, to: r.headers.get("location") ?? "", html: await r.text() }; };

  check("scan: a temporary password is replaced first, then back to the TV", (await page(a, "/connect/K7Q4MD")).to.endsWith(`/password?next=${encodeURIComponent("/connect/K7Q4MD")}`));
  await a.req("POST", "/api/account/password", { current: "password123", next: "password456" });

  // a store to copy: its own menu, a price of its own on a shared one, hours, two TVs of which one is connected
  const src = (await a.req("POST", "/api/locations", { name: "Café Élan", city: "Austin", timezone: "America/Chicago" })).data;
  const shared = (await a.req("POST", "/api/menus", { name: "Shared board", template: "cafe" })).data;
  const own = (await a.req("POST", "/api/menus", { name: "Drinks – Café Élan", template: "cafe", locationId: src.id })).data;
  await a.req("PATCH", `/api/locations/${src.id}`, { defaultMenuId: own.id });
  await a.req("POST", `/api/locations/${src.id}/screens`, { name: "Counter", menuId: own.id });
  await a.req("POST", `/api/locations/${src.id}/screens`, { name: "Window", menuId: shared.id });
  const priced = (await a.req("GET", `/api/menus/${shared.id}`)).data;
  const listed = priced.design.slides.flatMap((s) => s.elements).find((e) => e.type === "menu");
  const item = listed.items[0];

  // search
  const hits = async (who, t) => (await who.req("GET", `/api/search?q=${encodeURIComponent(t)}`)).data?.groups.flatMap((g) => g.hits) ?? [];
  check("search all: a store by its name, without its accents", (await hits(a, "cafe elan")).some((h) => h.kind === "store" && h.id === src.id));
  check("search all: a TV with its store", (await hits(a, "window elan")).some((h) => h.kind === "tv" && h.title === "Window" && h.href.includes(`${src.id}?tv=`)));
  check("search all: a menu", (await hits(a, "shared board")).some((h) => h.kind === "menu" && h.href === `/editor/${shared.id}`));
  check("search all: an item opens its store's prices", (await hits(a, item.name)).some((h) => h.kind === "item" && h.title === item.name && h.href.startsWith(`/admin/locations/${src.id}/prices?q=`)));
  check("search all: another franchise finds none of it", (await hits(b, "cafe elan")).length === 0 && (await hits(b, "shared board")).length === 0);
  check("search all: signed out gets nothing", (await new Client().req("GET", "/api/search?q=cafe")).status === 401);

  // copy a store
  const copy = await a.req("POST", "/api/locations", { name: "Second", like: src.id });
  const stores = (await a.req("GET", "/api/locations")).data, two = stores.find((x) => x.id === copy.data?.id), one = stores.find((x) => x.id === src.id);
  const menus = (await a.req("GET", "/api/menus")).data, mine = menus.find((m) => m.location_id === two?.id);
  check("copy a store: the same TVs, on its own copy of the menu", copy.status === 201 && two.screens.map((t) => t.name).sort().join() === "Counter,Window"
    && two.screens.find((t) => t.name === "Counter").menu_id === mine?.id && two.screens.find((t) => t.name === "Window").menu_id === shared.id && two.default_menu_id === mine.id, JSON.stringify(two));
  check("copy a store: the copy is named after the new store", mine?.name === "Drinks – Second", mine?.name);
  check("copy a store: its time zone comes along, its code doesn't", copy.data.timezone === "America/Chicago" && two.enroll_code !== one.enroll_code && !("tv_pin_hash" in copy.data));
  await a.req("DELETE", `/api/menus/${mine.id}`);
  check("copy a store: changing it leaves the first store alone", (await a.req("GET", `/api/menus/${own.id}`)).status === 200);
  check("copy a store: not another franchise's", (await b.req("POST", "/api/locations", { name: "Mine now", like: src.id })).status === 400);

  // several stores at once
  const { readStoreList, storesToSend, namePrefix } = await import("../src/lib/store-list.ts");
  const pasted = storesToSend(readStoreList("Cafe Astoria – 25-77 Steinway St, Astoria, NY 11103\n• 1 Elm St, Dallas, Texas 75201, USA (214) 555-0101\n\nCafe Paterson\n48 Main St\nPaterson, NJ 07505\n973-555-0199"), "Cafe – ");
  check("several stores: a pasted list is read into stores", pasted.map((x) => [x.name, x.address, x.city, x.state, x.zip, x.phone, x.timezone].join("|")).join("\n") ===
    "Cafe Astoria|25-77 Steinway St|Astoria|NY|11103||America/New_York\nCafe – Dallas|1 Elm St|Dallas|TX|75201|(214) 555-0101|America/Chicago\nCafe Paterson|48 Main St|Paterson|NJ|07505|973-555-0199|America/New_York", JSON.stringify(pasted));
  check("several stores: names from addresses tell stores in one city apart", storesToSend(readStoreList("99 Broadway, New York, NY 10006\n500 Broadway, New York, NY 10012\n7 Mott St, New York, NY 10013"), namePrefix("Cafe House", ["Cafe - One", "Cafe - Two"])).map((x) => x.name).join() === "Cafe - 99 Broadway,Cafe - 500 Broadway,Cafe - Mott St");
  const meA = (await a.req("GET", "/api/locations")).data, orgA = meA[0].org_id, orgB = (await b.req("GET", "/api/locations")).data[0]?.org_id, many = `/api/orgs/${orgA}/stores/bulk`;
  const three = await a.req("POST", many, { stores: pasted.map((x, i) => ({ ...x, tvs: i })), menuId: shared.id });
  const after = (await a.req("GET", "/api/locations")).data, got = (three.data?.stores ?? []).map((x) => after.find((y) => y.id === x.id));
  check("several stores: all made, each with its own code, menu and TVs", three.status === 201 && got.length === 3 && new Set(got.map((x) => x?.enroll_code)).size === 3
    && got.every((x, i) => x?.default_menu_id === shared.id && x.screens.length === i) && got[2].screens.map((t) => t.name).sort().join() === "TV 1,TV 2", JSON.stringify(three.data));
  const alike = await a.req("POST", many, { stores: [{ name: "Like one" }, { name: "Like two" }], like: src.id });
  const both = (await a.req("GET", "/api/locations")).data.filter((x) => alike.data?.stores?.some((y) => y.id === x.id));
  check("several stores: each set up like another, with its own copy of the menu", alike.status === 201 && both.length === 2 && both.every((x) => x.screens.length === 2) && both[0].default_menu_id !== both[1].default_menu_id && both.every((x) => x.default_menu_id !== one.default_menu_id));
  const count = async () => (await a.req("GET", "/api/locations")).data.length, had = await count();
  const no = async (who, d) => (await who.req("POST", many, d)).status;
  check("several stores: one mistake and none are made", await no(a, { stores: [{ name: "Fine" }, { name: "  " }] }) === 400 && await no(a, { stores: [{ name: "Fine" }, { name: "Bad", timezone: "Mars/Base" }] }) === 400
    && await no(a, { stores: [{ name: "Fine", tvs: 99 }] }) === 400 && await no(a, { stores: [] }) === 400 && await no(a, { stores: Array(101).fill({ name: "x" }) }) === 400 && (await count()) === had);
  const theirs = (await b.req("POST", "/api/menus", { orgId: orgB, name: "Theirs", template: "cafe" })).data;
  check("several stores: not another franchise's stores, menu or franchise", !!theirs?.id && await no(a, { stores: [{ name: "x" }], menuId: theirs.id }) === 400 && [403, 404].includes(await no(b, { stores: [{ name: "x" }] }))
    && (await b.req("POST", `/api/orgs/${orgB}/stores/bulk`, { stores: [{ name: "x" }], like: src.id })).status === 400 && (await count()) === had);
  for (const x of [...got, ...both]) await a.req("DELETE", `/api/locations/${x.id}`);

  // drafts
  const live = async () => (await a.req("GET", `/api/menus/${shared.id}`)).data;
  const v1 = await live(), edited = structuredClone(v1.design);
  edited.slides[0].background = "#010203";
  const d1 = await a.req("PUT", `/api/menus/${shared.id}/draft`, { name: "Shared board 2", design: edited, version: v1.version, rev: 0 });
  check("drafts: saved without the menu changing", d1.status === 200 && d1.data.rev === 1 && (await live()).version === v1.version && (await live()).name === "Shared board");
  check("drafts: two people don't write over each other", (await a.req("PUT", `/api/menus/${shared.id}/draft`, { name: "x", design: edited, version: v1.version, rev: 0 })).status === 409);
  check("drafts: not for another franchise", (await b.req("PUT", `/api/menus/${shared.id}/draft`, { name: "x", design: edited, version: v1.version, rev: 1 })).status === 404 && (await b.req("DELETE", `/api/menus/${shared.id}/draft`)).status === 404);
  check("drafts: a design that isn't one is refused", (await a.req("PUT", `/api/menus/${shared.id}/draft`, { name: "x", design: {}, version: v1.version, rev: 1 })).status === 400);
  // a price changes on the live menu meanwhile: the draft opens with it
  const repriced = structuredClone(v1.design);
  repriced.slides.flatMap((s) => s.elements).find((e) => e.type === "menu").items[0].price = "98.76";
  await a.req("PUT", `/api/menus/${shared.id}`, { version: v1.version, design: repriced });
  const opened = (await page(a, `/editor/${shared.id}`)).html;
  check("drafts: the editor opens on the draft, with prices that changed since", opened.includes("#010203") && opened.includes("98.76") && opened.includes("1 price that changed since") === false && opened.includes("Shared board 2"));
  const v2 = await live();
  await a.req("PUT", `/api/menus/${shared.id}`, { version: v2.version, name: "Shared board 2", design: edited, draft: 1 });
  check("drafts: publishing ends the draft", (await live()).name === "Shared board 2" && (await a.req("PUT", `/api/menus/${shared.id}/draft`, { name: "y", design: edited, version: (await live()).version, rev: 0 })).data?.rev === 1);
  check("drafts: discarded", (await a.req("DELETE", `/api/menus/${shared.id}/draft`)).status === 200 && !(await page(a, `/editor/${shared.id}`)).html.includes("draft-pill"));

  // the QR code on a new TV
  {
    const { snapMove, snapEdge, alignBoxes, stepTo } = await import("../src/lib/snap.ts");
    const cv = { w: 1920, h: 1080 }, on = { grid: 0, guides: true, within: 15 }, a1 = { x: 100, y: 200, w: 300, h: 100 };
    const near = snapMove({ x: 108, y: 507, w: 200, h: 60 }, [a1], cv, on);
    check("editor: a dragged thing lines up with another's edge, and shows the line", near.x === 100 && near.y === 510 && near.guides.some((g) => g.axis === "x" && g.at === 100 && g.from === 200), JSON.stringify(near));
    const row = [a1, { x: 500, y: 200, w: 300, h: 100 }], even = snapMove({ x: 893, y: 204, w: 300, h: 100 }, row, cv, on);
    check("editor: …and leaves the same space as its neighbours", even.x === 900 && even.y === 200 && even.guides.filter((g) => g.gap).length === 2, JSON.stringify(even));
    const free = snapMove({ x: 137.4, y: 643, w: 200, h: 60 }, [a1], cv, { ...on, guides: false });
    check("editor: with both off it stays where it's put", free.x === 137 && free.y === 643 && !free.guides.length);
    const grid = snapMove({ x: 137, y: 649, w: 205, h: 60 }, [], cv, { grid: 30, guides: false, within: 15 });
    check("editor: snap to grid", grid.x === 150 && grid.y === 660 && stepTo(150, 1, 30) === 180 && stepTo(151, -1, 30) === 150 && stepTo(7, 1, 0) === 8, JSON.stringify(grid));
    check("editor: an edge being dragged goes to the same lines", snapEdge("x", 392, { x: 50, y: 400, w: 342, h: 50 }, [a1], cv, on).at === 400);
    const three = [{ x: 0, y: 0, w: 100, h: 50 }, { x: 130, y: 40, w: 100, h: 90 }, { x: 500, y: 10, w: 100, h: 50 }];
    check("editor: align and space evenly", alignBoxes(three, "bottom", cv).map((m) => m.dy).join() === "80,0,70" && alignBoxes(three, "across", cv).map((m) => m.dx).join() === "0,120,0" && alignBoxes([a1], "center", cv)[0].dx === 710);
  }
  const { qrCode } = await import("../src/lib/qr.ts");
  const qr = qrCode("https://boardly.example/connect/K7Q4MD"), n = qr.length;
  const finder = (x, y) => [0, 1, 2, 3, 4, 5, 6].every((i) => qr[y][x + i] && qr[y + 6][x + i] && qr[y + i][x] && qr[y + i][x + 6]) && !qr[y + 1][x + 1] && qr[y + 3][x + 3];
  check("scan: a QR code of the right size, with its three corners", n === 29 && finder(0, 0) && finder(n - 7, 0) && finder(0, n - 7) && qrCode("x".repeat(107)) === null);
  const token = `scan-${suffix}-`.padEnd(40, "t"), tv = new Client();
  const { code } = (await tv.req("POST", "/api/device/pair", { token })).data;
  const out = await page(new Client(), `/connect/${code}`);
  check("scan: signed out goes to the login and back", [302, 303, 307].includes(out.status) && out.to.endsWith(`/login?next=${encodeURIComponent(`/connect/${code}`)}`), out.to);
  const phone = await page(a, `/connect/${code}`);
  check("scan: the phone offers their stores only", phone.status === 200 && phone.html.includes("Café Élan") && !phone.html.includes("Cafe One"));
  check("scan: a code no TV shows has run out", (await page(a, "/connect/ZZZZZZ")).html.includes("This code has run out"));
  const { afterLogin } = await import("../src/lib/after-login.ts");
  check("scan: the login follows nothing but that page", afterLogin(`/connect/${code}`) === `/connect/${code}` && ["https://evil.example", "//evil.example", "/connect/../admin", "/connect/a?b=c", null].every((x) => afterLogin(x) === "/admin"));
  const counter = one.screens.find((t) => t.name === "Counter").id;
  check("scan: another franchise can't take the TV into this store", (await b.req("POST", `/api/locations/${src.id}/pair`, { code, screenId: counter })).status === 404);
  check("scan: connected", (await a.req("POST", `/api/locations/${src.id}/pair`, { code, screenId: counter })).status === 201 && (await tv.req("GET", "/api/device/pair", null, { authorization: `Bearer ${token}` })).data?.paired === true);
  check("scan: the code works once", (await page(a, `/connect/${code}`)).html.includes("This code has run out"));
}

console.log(`\n${passed} checks passed${process.exitCode ? ", with FAILURES" : ""}`);
