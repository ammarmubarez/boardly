import { route, json } from "@/lib/api";
import { apiUser, getMenuFor } from "@/lib/auth";
import { aiChoices } from "@/lib/ai-config";
import { canManageAi } from "@/lib/ai-access";

/**
 * GET /api/ai/choices?menuId= — the AI services and models the editor's assistant can switch between for this menu:
 * its store's saved keys (a store's own menu) or the franchise's (a franchise-wide menu), each with its models.
 * Anyone who can edit the menu may pick one for their requests; keys themselves are never sent.
 */
export const GET = route(async (req) => {
  const u = await apiUser();
  const menu = await getMenuFor(u, new URL(req.url).searchParams.get("menuId") ?? "");
  const t = { orgId: menu.org_id, storeId: menu.location_id };
  return json({ choices: await aiChoices(t), canManage: canManageAi(u, menu.org_id) });
});
