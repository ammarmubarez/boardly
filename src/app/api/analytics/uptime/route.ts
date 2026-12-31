import { route, json } from "@/lib/api";
import { apiUser, assertOrgAccess } from "@/lib/auth";
import { uptimeScorecard } from "@/lib/uptime";

/** GET /api/analytics/uptime?orgId=...&days=30 — Proof-of-Play & Uptime SLA scorecard per store (#7). */
export const GET = route(async (req) => {
  const u = await apiUser();
  const sp = new URL(req.url).searchParams;
  const days = Math.min(90, Math.max(1, Number(sp.get("days")) || 30));
  const orgId = u.role === "platform_admin" ? (sp.get("orgId") || undefined) : (u.org_id ?? undefined);
  if (orgId) await assertOrgAccess(u, orgId);
  const stores = await uptimeScorecard(orgId, days);
  const filtered = u.role === "location_manager" ? stores.filter((s) => s.locationId === u.location_id) : stores;
  return json({ days, stores: filtered });
});
