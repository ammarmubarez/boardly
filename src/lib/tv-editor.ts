import { q, q1 } from "./db";
import { HttpError } from "./auth";
import { deviceScreen } from "./device";

/** How long the Editor stays open on a TV after the PIN, counted from the last thing done in it. */
export const EDITOR_MINUTES = 10;

/** The menu a TV shows (its own, or the store's default), with the store's per-store prices for it. */
export async function shownMenu(s: { id: string; menu_id: string | null; location_id: string }) {
  return q1<{ id: string; name: string; org_id: string; location_id: string | null; version: number; design: any; updated_at: string }>(
    `select m.id, m.name, m.org_id, m.location_id, m.version, m.design, m.updated_at
       from screens s join locations l on l.id = s.location_id
       join menus m on m.id = coalesce(s.menu_id, l.default_menu_id)
      where s.id = $1`, [s.id]);
}

/** The TV, if its Editor is unlocked (or the store needs no PIN); each use keeps it open a little longer. 403 when locked. */
export async function editorScreen(req: Request) {
  const s = await deviceScreen(req);
  const open = await q1<{ ok: boolean }>(
    `update screens sc set editor_until = now() + interval '${EDITOR_MINUTES} minutes' from locations l
      where sc.id = $1 and l.id = sc.location_id and (sc.editor_until > now() or l.tv_editor_open) returning true as ok`, [s.id]);
  if (!open) throw new HttpError(403, "The Editor is locked. Enter the store's PIN again.");
  return s;
}

// a few wrong PINs in a row lock the TV out for a while (per TV, in memory: one server)
const tries = new Map<string, { n: number; until: number }>();
export function pinAttempt(screenId: string, ok: boolean) {
  const t = tries.get(screenId) ?? { n: 0, until: 0 };
  if (ok) { tries.delete(screenId); return; }
  t.n++;
  if (t.n >= 5) { t.until = Date.now() + 5 * 60_000; t.n = 0; }
  tries.set(screenId, t);
}
export function pinLockedFor(screenId: string) {
  const t = tries.get(screenId);
  return t && t.until > Date.now() ? Math.ceil((t.until - Date.now()) / 60_000) : 0;
}

export const lockEditor = (screenId: string) => q("update screens set editor_until = null where id = $1", [screenId]);

/** The TV itself as the one making a change: no login, so History names the TV. */
export const tvUser = (s: { name: string; org_id: string; location_id: string }) =>
  ({ id: null, name: `TV “${s.name}”`, email: "", role: "location_manager", org_id: s.org_id, location_id: s.location_id }) as unknown as import("./auth").User;
