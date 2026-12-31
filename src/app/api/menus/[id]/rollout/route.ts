import { route, json, body } from "@/lib/api";
import { q, tx } from "@/lib/db";
import { apiUser, getMenuFor, HttpError } from "@/lib/auth";
import { logActivity } from "@/lib/activity";

type Ctx = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/menus/[id]/rollout — Franchise Rollout Wave / Canary Push (#19).
 * Assigns a franchise-wide menu to a chosen wave of stores (e.g. 1 canary test store first,
 * then the remaining stores once verified via "See the screen").
 * Body: { locationIds: string[], setDefault?: boolean, assignScreens?: boolean }
 */
export const POST = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  if (u.role === "location_manager") throw new HttpError(403, "Only franchise owners can roll out menus across stores.");
  const m = await getMenuFor(u, (await params).id);
  if (m.location_id) throw new HttpError(400, "Rollout waves are for franchise-wide (shared) menus.");
  const b = await body(req);
  const rawIds = Array.isArray(b.locationIds) ? b.locationIds.filter((x: unknown): x is string => typeof x === "string" && UUID.test(x)) : [];
  if (!rawIds.length) throw new HttpError(400, "Choose at least one store.");
  const setDefault = b.setDefault !== false;
  const assignScreens = b.assignScreens !== false;

  const validStores = await q<{ id: string; name: string }>(
    "select id, name from locations where org_id = $1 and id = any($2::uuid[])",
    [m.org_id, rawIds],
  );
  if (!validStores.length) throw new HttpError(404, "No matching stores found.");
  const ids = validStores.map((s) => s.id);

  let updatedScreens = 0;
  await tx(async (query) => {
    if (setDefault) {
      await query("update locations set default_menu_id = $1 where id = any($2::uuid[])", [m.id, ids]);
    }
    if (assignScreens) {
      const res = await query<{ id: string }>(
        "update screens set menu_id = $1 where location_id = any($2::uuid[]) returning id",
        [m.id, ids],
      );
      updatedScreens = res.length;
    }
  });

  const label = validStores.length === 1 ? `“${validStores[0].name}” (canary)` : `${validStores.length} stores`;
  await logActivity(u, {
    orgId: m.org_id,
    locationId: validStores.length === 1 ? validStores[0].id : null,
    action: "menu.rollout",
    targetId: m.id,
    targetName: m.name,
    summary: `rolled out “${m.name}” to ${label} (${updatedScreens} TV${updatedScreens === 1 ? "" : "s"})`,
  });

  return json({ ok: true, stores: validStores.length, screens: updatedScreens });
});
