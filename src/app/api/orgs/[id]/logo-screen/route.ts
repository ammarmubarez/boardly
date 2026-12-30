import { route, json, body } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { apiUser, assertOrgAccess, HttpError } from "@/lib/auth";
import { chooseLogo, previewLogoScreen, saveLogoScreen } from "@/lib/logo-screen";

type Ctx = { params: Promise<{ id: string }> };
const ID = /^[0-9a-f-]{36}$/i;
const pick = (v: unknown, name: string, optional = false) => {
  if ((v == null || v === "") && optional) return null;
  if (typeof v !== "string" || !ID.test(v)) throw new HttpError(400, `Choose a ${name}`);
  return v;
};

async function owner(id: string) {
  const u = await apiUser();
  if (u.role === "location_manager") throw new HttpError(403, "Only the franchise owner can change this");
  await assertOrgAccess(u, id);
  return u;
}

/** GET ?logo=&art= — the logo screen these pictures would make, to preview before saving. */
export const GET = route<Ctx>(async (req, { params }) => {
  const { id } = await params;
  await owner(id);
  const p = new URL(req.url).searchParams;
  return json(await previewLogoScreen(id, pick(p.get("logo"), "logo")!, pick(p.get("art"), "picture", true)));
});

/**
 * POST { logo, art?, everyStore } — make (or remake) the franchise's logo screen and make it the store default.
 * POST { use: "boardly" | "own" } — which logo TVs without a menu show.
 */
export const POST = route<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const u = await owner(id);
  const b = await body(req);
  if (b.use === "boardly" || b.use === "own") {
    const stores = await chooseLogo(id, b.use === "own");
    await logActivity(u, { orgId: id, action: "franchise.logo", targetId: id, targetName: "Logo screen",
      summary: b.use === "own" ? "made TVs without a menu show the franchise's own logo" : "made TVs without a menu show the Boardly logo" });
    return json({ stores });
  }
  const r = await saveLogoScreen(id, pick(b.logo, "logo")!, pick(b.art, "picture", true), b.everyStore === true);
  await logActivity(u, { orgId: id, action: "franchise.logo", targetId: r.menuId, targetName: "Logo screen",
    summary: `${r.created ? "made" : "changed"} the logo screen${r.stores.length ? ` and made it the store default of ${r.stores.map((s) => s.name).join(", ")}` : ""}` });
  return json({ menuId: r.menuId, stores: r.stores.length });
});
