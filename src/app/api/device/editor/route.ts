import { route, json } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { deviceScreen } from "@/lib/device";
import { applyPrices } from "@/lib/prices";
import { aiFor } from "@/lib/ai-config";
import { shownMenu } from "@/lib/tv-editor";

/**
 * GET /api/device/editor — what the TV's Editor needs: whether the Editor is on for the store (with a PIN, or with none)
 * and open on this TV, and then
 * the menu this TV shows (with this store's prices), whether it is shared by the franchise, and whether the AI
 * assistant is set up for the store.
 */
export const GET = route(async (req) => {
  const s = await deviceScreen(req);
  const st = await q1<{ name: string; pin: boolean; open: boolean; nopin: boolean }>(
    `select l.name, (l.tv_pin_hash is not null or l.tv_editor_open) as pin, l.tv_editor_open as nopin,
            (coalesce(sc.editor_until > now(), false) or l.tv_editor_open) as open
       from locations l join screens sc on sc.location_id = l.id where sc.id = $1`, [s.id]);
  if (!st?.pin || !st.open) return json({ pinSet: !!st?.pin, unlocked: false });
  const m = await shownMenu(s);
  if (!m) return json({ pinSet: true, unlocked: true, noPin: st.nopin, menu: null, store: st.name, ai: false });
  const shared = !m.location_id;
  const overrides = shared
    ? await q<{ key: string; price: string }>("select key, price from price_overrides where location_id = $1 and menu_id = $2", [s.location_id, m.id])
    : [];
  const design = overrides.length ? applyPrices(m.design, Object.fromEntries(overrides.map((o) => [o.key, o.price]))).design : m.design;
  // other screens at this store that show this menu change too when it's saved (unless it's shared: then a copy is made)
  const others = shared ? 0 : Number((await q1<{ n: number }>(
    `select count(*)::int as n from screens sc join locations l on l.id = sc.location_id
      where sc.location_id = $1 and sc.id <> $2 and coalesce(sc.menu_id, l.default_menu_id) = $3`, [s.location_id, s.id, m.id]))?.n ?? 0);
  return json({
    pinSet: true, unlocked: true, noPin: st.nopin, store: st.name, screen: s.name,
    menu: { id: m.id, name: m.name, version: m.version, shared, design, updatedAt: m.updated_at },
    otherScreens: others,
    ai: !!(await aiFor(s.org_id, s.location_id)),
  });
});
