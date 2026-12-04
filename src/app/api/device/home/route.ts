import { route, json } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { deviceScreen } from "@/lib/device";
import { latestTvApp } from "@/lib/tv-app";

/**
 * GET /api/device/home — what the TV's Home screen shows: its store's details, the menus it may show (the franchise's
 * shared menus and the store's own) and the newest TV app. Device token, no login: anyone with the remote can pick a menu.
 */
export const GET = route(async (req) => {
  const s = await deviceScreen(req);
  const store = (await q1<any>(
    `select l.name, l.address, l.city, l.state, l.zip, l.phone, l.timezone, l.default_menu_id, o.name as franchise
       from locations l join organizations o on o.id = l.org_id where l.id = $1`, [s.location_id]))!;
  const menus = await q<{ id: string; name: string; scope: "franchise" | "store"; updated_at: string }>(
    `select id, name, case when location_id is null then 'franchise' else 'store' end as scope, updated_at
       from menus where org_id = $1 and (location_id is null or location_id = $2)
      order by (location_id is null), lower(name)`, [s.org_id, s.location_id]);
  const def = menus.find((m) => m.id === store.default_menu_id) ?? null;
  return json({
    screen: { id: s.id, name: s.name },
    store: { name: store.name, franchise: store.franchise, address: store.address, city: store.city, state: store.state, zip: store.zip, phone: store.phone, timezone: store.timezone },
    // the screen's own choice, or null = whatever the store shows by default
    chosen: s.menu_id,
    storeDefault: def ? { id: def.id, name: def.name } : null,
    menus: menus.map((m) => ({ ...m, updated_at: new Date(m.updated_at).toISOString() })),
    app: latestTvApp(),
  });
});
