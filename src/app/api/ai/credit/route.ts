import { route, json } from "@/lib/api";
import { apiUser, getMenuFor } from "@/lib/auth";
import { creditFor, creditMeter } from "@/lib/ai-credits";
import { serverAi } from "@/lib/ai-config";

/**
 * GET /api/ai/credit?menuId= — how much of this month's Boardly AI the menu's store (or, for a franchise-wide menu,
 * the franchise) has used, as a percentage, for the meter in the editor's assistant. Null without Boardly's key.
 */
export const GET = route(async (req) => {
  const u = await apiUser();
  const menu = await getMenuFor(u, new URL(req.url).searchParams.get("menuId") ?? "");
  if (!serverAi()) return json({ credit: null });
  return json({ credit: creditMeter(await creditFor(menu.org_id, menu.location_id ?? null)) });
});
