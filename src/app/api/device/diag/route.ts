import { route, json, body } from "@/lib/api";
import { q } from "@/lib/db";
import { deviceScreen } from "@/lib/device";
import { cleanVitals, saveTvEvents } from "@/lib/diagnostics";

/**
 * POST { events: [{ id, t, k, m, src }], vitals } — a TV's diagnostics: what happened since it last sent them
 * (including while it was offline) and its current readings. Events it sends twice are kept once.
 */
export const POST = route(async (req) => {
  const s = await deviceScreen(req);
  const b = await body(req);
  const added = Array.isArray(b.events) ? await saveTvEvents(s.id, b.events) : 0;
  const vitals = cleanVitals(b.vitals);
  if (vitals) await q("update screens set vitals = $2, vitals_at = now() where id = $1", [s.id, JSON.stringify(vitals)]);
  return json({ ok: true, added });
});
