import { route, json } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { deviceScreen } from "@/lib/device";
import { latestTvApp } from "@/lib/tv-app";
import { asStore } from "@/lib/prices";

/**
 * GET /api/device/home — what the TV's Home screen shows: its store's details, the menus it may show (the franchise's
 * shared menus and the store's own, each with its first slide for a picture) and the newest TV app. Device token, no login: anyone with the remote can pick a menu.
 */
export const GET = route(async (req) => {
  const s = await deviceScreen(req);
  const store = (await q1<any>(
    `select l.name, l.address, l.city, l.state, l.zip, l.phone, l.timezone, l.default_menu_id, o.name as franchise
       from locations l join organizations o on o.id = l.org_id where l.id = $1`, [s.location_id]))!;
  const menus = await q<{ id: string; name: string; scope: "franchise" | "store"; updated_at: string; slide: any; screen: any; slides: number }>(
    `select id, name, case when location_id is null then 'franchise' else 'store' end as scope, updated_at,
            design->'slides'->0 as slide, design->'screen' as screen, coalesce(jsonb_array_length(design->'slides'), 0) as slides
       from menus where org_id = $1 and (location_id is null or location_id = $2)
      order by (location_id is null), lower(name)`, [s.org_id, s.location_id]);
  // the cards' pictures show this store's own prices on the franchise's shared menus, as the TV would
  const overrides = await q<{ menu_id: string | null; key: string; price: string | null }>(
    "select menu_id, key, price from price_overrides where location_id = $1 union all select null, key, null from pos_off where location_id = $1 and hidden", [s.location_id]);
  const preview = (m: (typeof menus)[number]) => {
    if (!m.slide) return null;
    const mine = overrides.filter((o) => o.menu_id === null || (o.menu_id === m.id && m.scope === "franchise"));
    return mine.length ? asStore({ slides: [m.slide] } as any, mine).slides[0] : m.slide;
  };
  const def = menus.find((m) => m.id === store.default_menu_id) ?? null;
  return json({
    screen: { id: s.id, name: s.name },
    store: { name: store.name, franchise: store.franchise, address: store.address, city: store.city, state: store.state, zip: store.zip, phone: store.phone, timezone: store.timezone },
    // the screen's own choice, or null = whatever the store shows by default
    chosen: s.menu_id,
    storeDefault: def ? { id: def.id, name: def.name } : null,
    // each menu's first slide, for the picture on its card
    menus: menus.map(({ slide: _s, ...m }) => ({ ...m, slides: Number(m.slides), preview: preview({ ...m, slide: _s }), updated_at: new Date(m.updated_at).toISOString() })),
    app: latestTvApp(),
  });
});
