import { route, json, body, str } from "@/lib/api";
import { logActivity, screenSnapshot } from "@/lib/activity";
import { q, q1 } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { assertMenuAssignable } from "@/lib/locations";

type Ctx = { params: Promise<{ id: string }> };

async function loadScreen(id: string, u: Awaited<ReturnType<typeof apiUser>>) {
  const s = await q1<any>("select * from screens where id = $1", [id]);
  if (!s) throw new HttpError(404, "Screen not found");
  const loc = await getLocationFor(u, s.location_id); // enforces tenant scope
  return { s, loc };
}

export const PATCH = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const { s, loc } = await loadScreen((await params).id, u);
  const b = await body(req);
  const before = await screenSnapshot(s.id);
  let menuId = s.menu_id;
  if ("menuId" in b) {
    menuId = b.menuId || null;
    if (menuId) await assertMenuAssignable(menuId, loc);
  }
  const name = "name" in b ? str(b.name, "name", 100) : s.name;
  const updated = (await q<any>("update screens set name=$2, menu_id=$3 where id=$1 returning id,name,menu_id", [s.id, name, menuId]))[0];
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "screen.edit", targetId: s.id, targetName: name,
    summary: `changed the screen “${name}”`, before, after: await screenSnapshot(s.id) });
  return json(updated);
});

/** Removing a screen revokes its token; the TV falls back to the "enter code" screen. */
export const DELETE = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  const { s, loc } = await loadScreen((await params).id, u);
  const before = await screenSnapshot(s.id);
  await q("delete from screens where id = $1", [s.id]);
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "screen.delete", targetId: s.id, targetName: s.name,
    summary: `deleted the screen “${s.name}”${s.token_hash ? " (its TV was disconnected)" : ""}`, before, after: null });
  return json({ ok: true });
});
