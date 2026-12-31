import { route, json, body } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { verifyPasswordAsync } from "@/lib/crypto";
import { deviceScreen } from "@/lib/device";
import { EDITOR_MINUTES, lockEditor, pinAttempt, pinLockedFor } from "@/lib/tv-editor";

/** POST /api/device/editor/unlock { pin } — open the Editor on this TV with the store's PIN. DELETE locks it again. */
export const POST = route(async (req) => {
  const s = await deviceScreen(req);
  const wait = pinLockedFor(s.id);
  if (wait) throw new HttpError(429, `Too many wrong PINs. Try again in ${wait} minute${wait === 1 ? "" : "s"}.`);
  const loc = await q1<{ tv_pin_hash: string | null; tv_editor_open: boolean }>("select tv_pin_hash, tv_editor_open from locations where id = $1", [s.location_id]);
  if (loc?.tv_editor_open) return json({ ok: true, minutes: EDITOR_MINUTES, noPin: true }); // the store took the PIN away
  if (!loc?.tv_pin_hash) throw new HttpError(409, "The Editor isn't set up for this store yet. On the Boardly website, open the store and set a TV editor PIN.");
  const b = await body(req);
  const ok = typeof b.pin === "string" && /^\d{4,6}$/.test(b.pin) && (await verifyPasswordAsync(b.pin, loc.tv_pin_hash));
  pinAttempt(s.id, ok);
  if (!ok) throw new HttpError(400, "That PIN isn't right.");
  await q(`update screens set editor_until = now() + interval '${EDITOR_MINUTES} minutes' where id = $1`, [s.id]);
  return json({ ok: true, minutes: EDITOR_MINUTES });
});

export const DELETE = route(async (req) => {
  const s = await deviceScreen(req);
  await lockEditor(s.id);
  return json({ ok: true });
});
