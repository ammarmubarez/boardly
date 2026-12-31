import { route, json } from "@/lib/api";
import { apiUser, assertOrgAccess, HttpError } from "@/lib/auth";
import { detectPriceDrift } from "@/lib/price-drift";

/** GET /api/analytics/price-drift?orgId=...&threshold=15 — POS margin & price-drift alerts (#25). */
export const GET = route(async (req) => {
  const u = await apiUser();
  const sp = new URL(req.url).searchParams;
  const orgId = u.role === "platform_admin" ? sp.get("orgId") : u.org_id;
  if (!orgId) throw new HttpError(400, "orgId required");
  await assertOrgAccess(u, orgId);
  const threshold = Math.min(50, Math.max(5, Number(sp.get("threshold")) || 15));
  const alerts = await detectPriceDrift(orgId, threshold);
  return json({ threshold, alerts });
});
