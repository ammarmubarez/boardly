import { route, json, body, str } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { q, q1 } from "@/lib/db";
import { apiUser, assertOrgAccess, canManageOrgs, HttpError } from "@/lib/auth";
import { deleteAsset } from "@/lib/storage";

/** Rename a franchise: platform admins, or an owner of that franchise. */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const { id } = await params;
  if (u.role === "location_manager") throw new HttpError(403, "Not allowed");
  await assertOrgAccess(u, id);
  const name = str((await body(req)).name, "name");
  const was = await q1<{ name: string }>("select name from organizations where id = $1", [id]);
  const org = await q1<{ id: string; name: string }>("update organizations set name = $2 where id = $1 returning id, name", [id, name]);
  if (!org) throw new HttpError(404, "Not found");
  if (was && was.name !== name) await logActivity(u, { orgId: id, action: "franchise.rename", targetId: id, targetName: name,
    summary: `renamed the franchise to “${name}”`, before: { name: was.name }, after: { name } });
  return json(org);
});

/** Delete a franchise and everything under it (stores, screens, menus, logins, uploaded files). */
export const DELETE = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const u = await apiUser();
  if (!canManageOrgs(u)) throw new HttpError(403, "Only platform admins can delete organizations");
  const { id } = await params;
  if (!(await q1("select 1 from organizations where id = $1", [id]))) throw new HttpError(404, "Not found");
  const assets = await q<{ id: string }>("select id from assets where org_id = $1", [id]);
  await q("delete from organizations where id = $1", [id]); // cascades to everything else
  await Promise.all(assets.map((a) => deleteAsset(a.id)));
  return json({ ok: true });
});
