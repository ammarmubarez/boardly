import crypto from "node:crypto";
import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { assertMenuAssignable } from "@/lib/locations";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Unambiguous uppercase alphanumeric alphabet (no 0/O, 1/I/L)
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const PASS_TTL_MIN = 30;

function randomPassCode(): string {
  const bytes = crypto.randomBytes(6);
  let out = "";
  for (let i = 0; i < 6; i++) out += ALPHABET[bytes[i]! % ALPHABET.length];
  return out;
}

/**
 * POST /api/locations/:id/setup-pass
 *
 * Phone-first reverse pairing: pick the store, screen (existing or new), and menu on your phone
 * FIRST, and get a single-use 6-character Setup Pass + direct /go/<CODE> link valid for 30 minutes.
 * Opening /go/<CODE> on any TV browser (or typing the code on /go) claims the pass and boots straight
 * into the store's live menu — no computer and no Downloader app needed.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const loc = await getLocationFor(u, (await params).id);
  const b = await body(req);

  const requestedScreenId = typeof b.screenId === "string" ? b.screenId : "new";
  const isNew = requestedScreenId === "new";
  if (!isNew && !UUID.test(requestedScreenId)) throw new HttpError(400, "Choose a screen");

  let screenName: string | null = null;
  let menuId: string | null = null;

  if (isNew) {
    screenName = str(b.name, "name", 100, false) || null;
    if (b.menuId) {
      menuId = String(b.menuId);
      await assertMenuAssignable(menuId, loc);
    }
  } else {
    const existing = await q1<{ id: string; name: string }>(
      "select id, name from screens where id = $1 and location_id = $2",
      [requestedScreenId, loc.id],
    );
    if (!existing) throw new HttpError(400, "Choose a screen");
    screenName = existing.name;
  }

  // Opportunistically clean up expired passes
  await q("delete from setup_passes where expires_at <= now()");

  let code = "";
  let expiresAt = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = randomPassCode();
    const row = await q1<{ code: string; expires_at: string }>(
      `insert into setup_passes (code, org_id, location_id, screen_id, screen_name, menu_id, created_by, expires_at)
       values ($1, $2, $3, $4, $5, $6, $7, now() + interval '${PASS_TTL_MIN} minutes')
       on conflict (code) do nothing
       returning code, expires_at`,
      [candidate, loc.org_id, loc.id, isNew ? null : requestedScreenId, screenName, menuId, u.id],
    );
    if (row) {
      code = row.code;
      expiresAt = row.expires_at;
      break;
    }
  }
  if (!code) throw new HttpError(500, "Couldn't generate a setup pass. Try again.");

  return json({
    code,
    path: `/go/${code}`,
    expiresAt,
    expiresInMin: PASS_TTL_MIN,
    screenName: screenName || "New TV",
    locationName: loc.name,
  }, 201);
});
