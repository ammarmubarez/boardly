import { route, json } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { q } from "@/lib/db";
import { apiUser, getLocationFor } from "@/lib/auth";
import { uniqueCode } from "@/lib/locations";

/** Issue a fresh enrollment code (e.g. if the old one leaked). Existing screens keep working. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const u = await apiUser();
  const loc = await getLocationFor(u, (await params).id);
  const code = await uniqueCode();
  await q("update locations set enroll_code = $2 where id = $1", [loc.id, code]);
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "store.code", targetId: loc.id, targetName: loc.name,
    summary: `made a new store code for ${loc.name}` });
  return json({ enroll_code: code });
});
