import { route, json } from "@/lib/api";
import { q } from "@/lib/db";
import { apiUser, assertOrgAccess, HttpError } from "@/lib/auth";

type Ctx = { params: Promise<{ id: string; itemId: string }> };

/** DELETE /api/orgs/[id]/library/[itemId] — Remove a reusable section from the franchise library. */
export const DELETE = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  const { id, itemId } = await params;
  await assertOrgAccess(u, id);
  if (u.role === "location_manager") throw new HttpError(403, "Only franchise owners can remove library items.");
  await q("delete from section_library where id = $1 and org_id = $2", [itemId, id]);
  return json({ ok: true });
});
