import { route, json, body, str } from "@/lib/api";
import { tx } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { randomToken, sha256 } from "@/lib/crypto";
import { logTv } from "@/lib/diagnostics";
import { clientIp, hitRateLimit, isRateLimited, safeJsonInfo } from "@/lib/rate-limit";

/**
 * POST /api/device/claim-pass
 *
 * Called by a TV browser at /go or /go/<CODE> to atomically claim a phone-generated Setup Pass.
 * Issues a long-lived device token (only its SHA-256 hash is stored) and pairs the screen in one step.
 */
export const POST = route(async (req) => {
  const ip = clientIp(req);
  if (isRateLimited("claim_pass", ip, 15)) {
    throw new HttpError(429, "Too many attempts. Wait a few minutes and try again.");
  }

  const b = await body(req);
  const code = str(b.code, "code", 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== 6) {
    hitRateLimit("claim_pass", ip, 10 * 60_000);
    throw new HttpError(400, "Enter the 6-character code from your phone.");
  }

  const token = randomToken(32);
  const hash = sha256(token);
  const info = safeJsonInfo({ ...(typeof b.info === "object" && b.info ? b.info : {}), via: "phone_pass" }, 2000);

  const claimed = await tx(async (query) => {
    const pass = (await query<any>(
      "delete from setup_passes where code = $1 and expires_at > now() returning *",
      [code],
    ))[0];
    if (!pass) return null;

    const loc = (await query<{ id: string; name: string }>("select id, name from locations where id = $1", [pass.location_id]))[0];
    if (!loc) return null;

    let screen: { id: string; name: string } | undefined;
    if (pass.screen_id) {
      screen = (await query<{ id: string; name: string }>(
        `update screens
            set token_hash = $2, device_info = $3, last_seen_at = now(),
                identify_until = null, serial = null, mac = null, hw_source = null, vitals = null, vitals_at = null
          where id = $1 and location_id = $4
          returning id, name`,
        [pass.screen_id, hash, info, pass.location_id],
      ))[0];
    }
    if (!screen) {
      const { n } = (await query<{ n: number }>("select count(*)::int as n from screens where location_id = $1", [pass.location_id]))[0]!;
      screen = (await query<{ id: string; name: string }>(
        `insert into screens (location_id, name, menu_id, token_hash, device_info, last_seen_at)
         values ($1, $2, $3, $4, $5, now())
         returning id, name`,
        [pass.location_id, pass.screen_name || `TV ${n + 1}`, pass.menu_id ?? null, hash, info],
      ))[0];
    }
    return { screenId: screen!.id, screenName: screen!.name, locationName: loc.name };
  });

  if (!claimed) {
    hitRateLimit("claim_pass", ip, 10 * 60_000);
    throw new HttpError(404, "That setup code expired or was already used. Generate a new one on your phone.");
  }

  await logTv(claimed.screenId, "connected", "from a phone setup pass (/go)");
  return json({ token, ...claimed }, 201);
});
