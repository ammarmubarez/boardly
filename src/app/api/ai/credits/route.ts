import { route, json, body } from "@/lib/api";
import { q1 } from "@/lib/db";
import { apiUser, HttpError } from "@/lib/auth";
import { creditFor, setExtra } from "@/lib/ai-credits";

/**
 * PUT /api/ai/credits { orgId, storeId?, monthly, thisMonth } — extra Boardly AI for a store (or the franchise's pool),
 * in dollars: every month, and this month only. Platform admins only: it's what a store paid for, outside Boardly.
 */
export const PUT = route(async (req) => {
  const u = await apiUser();
  if (u.role !== "platform_admin") throw new HttpError(403, "Only Boardly can add AI");
  const b = await body(req);
  const orgId = String(b.orgId ?? ""), storeId = b.storeId ? String(b.storeId) : null;
  const money = (v: unknown) => { const n = Number(String(v ?? "0").replace(/[$,\s]/g, "") || 0); return Number.isFinite(n) && n >= 0 && n <= 100000 ? Math.round(n * 100) / 100 : NaN; };
  const monthly = money(b.monthly), thisMonth = money(b.thisMonth);
  if (Number.isNaN(monthly) || Number.isNaN(thisMonth)) throw new HttpError(400, "Type an amount in dollars, like 10");
  const ok = storeId
    ? await q1("select 1 from locations where id = $1 and org_id = $2", [storeId, orgId])
    : await q1("select 1 from organizations where id = $1", [orgId]);
  if (!ok) throw new HttpError(404, "Not found");
  await setExtra(orgId, storeId, monthly, thisMonth);
  return json(await creditFor(orgId, storeId));
});
