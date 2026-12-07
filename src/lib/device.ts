import { q, q1 } from "./db";
import { HttpError } from "./auth";
import { sha256 } from "./crypto";

/** The screen a TV's device token belongs to (Authorization: Bearer <token>), with its store. 401 if none. */
export async function deviceScreen(req: Request) {
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") || "")?.[1];
  if (!token) throw new HttpError(401, "Missing device token");
  const s = await q1<{ id: string; name: string; menu_id: string | null; location_id: string; org_id: string; last_seen_at: string | null; app_version: string }>(
    `select s.id, s.name, s.menu_id, s.location_id, l.org_id, s.last_seen_at, s.app_version
       from screens s join locations l on l.id = s.location_id where s.token_hash = $1`, [sha256(token)]);
  if (!s) throw new HttpError(401, "Unknown device");
  return s;
}

/** A gap longer than this between check-ins (every 30 s) counts as the TV having been offline. */
export const OUTAGE_MIN_MS = 120_000;

/**
 * Called on each check-in, before last_seen_at moves on. A long gap since the last one is recorded: the part the TV
 * says it spent unable to reach Boardly (`offlineSince`) as 'no_connection', anything before that as 'off'.
 */
export async function recordGap(s: { id: string; location_id: string; last_seen_at: string | null }, offlineSince: number | null) {
  if (!s.last_seen_at) return;
  const last = new Date(s.last_seen_at).getTime(), now = Date.now();
  if (now - last < OUTAGE_MIN_MS) return;
  const since = offlineSince && Number.isFinite(offlineSince) ? Math.min(Math.max(offlineSince, last), now) : now;
  const add = (kind: string, from: number, to: number) => to - from >= OUTAGE_MIN_MS
    ? q("insert into screen_outages (screen_id, location_id, kind, started_at, ended_at) values ($1,$2,$3,$4,$5)",
      [s.id, s.location_id, kind, new Date(from).toISOString(), new Date(to).toISOString()])
    : null;
  await add("off", last, since);
  await add("no_connection", since, now);
}

/**
 * "4 0.4.0" from the TV app (X-Boardly-App); older apps send nothing. App 0.6+ adds " quiet" when this TV lets it
 * install its own updates without anyone pressing OK (Android 12+, installing allowed for Boardly).
 */
export function appVersionOf(req: Request): { code: number; name: string; silent: boolean } | null {
  const m = /^(\d+) ([\w.-]{1,20})( quiet)?$/.exec(req.headers.get("x-boardly-app") || "");
  return m ? { code: Number(m[1]), name: m[2], silent: !!m[3] } : null;
}
