import { route, json } from "@/lib/api";
import { q1, q } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { sha256 } from "@/lib/crypto";

/**
 * The TV polls this every ~30s. It doubles as the heartbeat (updates last_seen_at).
 * `?etag=` lets the TV skip re-downloading a design it already has.
 * 401 means the screen was removed in the dashboard -> the TV returns to the "enter code" screen.
 */
export const GET = route(async (req) => {
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") || "")?.[1];
  if (!token) throw new HttpError(401, "Missing device token");

  const row = await q1<any>(
    `select s.id as screen_id, s.name as screen_name, l.name as location_name, l.id as location_id,
            m.id as menu_id, m.version, m.design,
            greatest(0, coalesce(round(extract(epoch from (s.identify_until - now())) * 1000), 0))::int as identify_ms
       from screens s
       join locations l on l.id = s.location_id
       left join menus m on m.id = coalesce(s.menu_id, l.default_menu_id)
      where s.token_hash = $1`,
    [sha256(token)],
  );
  if (!row) throw new HttpError(401, "Unknown device");

  await q("update screens set last_seen_at = now() where id = $1", [row.screen_id]);

  const etag = row.menu_id ? `${row.menu_id}:${row.version}` : "none";
  const base = { screenName: row.screen_name, locationName: row.location_name, etag, identifyMs: row.identify_ms };
  if (new URL(req.url).searchParams.get("etag") === etag) return json({ ...base, unchanged: true });
  return json({ ...base, design: row.design ?? null });
});
