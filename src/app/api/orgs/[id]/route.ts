import { route, json } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, canManageOrgs, HttpError } from "@/lib/auth";
import { deleteAsset } from "@/lib/storage";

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
