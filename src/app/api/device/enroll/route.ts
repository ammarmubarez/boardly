import { logTv } from "@/lib/diagnostics";
import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { randomToken, sha256 } from "@/lib/crypto";

// Throttle code guessing: 10 failed attempts per IP per 10 minutes. (In-memory; use a shared store if you scale out.)
const tries = new Map<string, { n: number; reset: number }>();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * A TV types the 8-digit code we gave the store.
 *  1. Code only. If the store has screens that no TV has claimed yet, we answer { choose: [...] } and the
 *     TV asks "Which screen is this?". If there are none, a new screen is created right away.
 *  2. Code + screenId (an id from `choose`, or "new"). The TV claims that screen and gets a long-lived
 *     device token (only its hash is stored).
 */
export const POST = route(async (req) => {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const now = Date.now();
  const t = tries.get(ip);
  if (t && t.reset > now && t.n >= 10) throw new HttpError(429, "Too many attempts. Wait a few minutes and try again.");

  const b = await body(req);
  const code = str(b.code, "code", 20).replace(/\D/g, "");
  const loc = code.length === 8 ? await q1<any>("select id, name from locations where enroll_code = $1", [code]) : null;
  if (!loc) {
    tries.set(ip, { n: (t && t.reset > now ? t.n : 0) + 1, reset: now + 10 * 60_000 });
    throw new HttpError(404, "That code wasn't recognized");
  }

  const wanted = typeof b.screenId === "string" ? b.screenId : "";
  if (wanted && wanted !== "new" && !UUID.test(wanted)) throw new HttpError(400, "Invalid screen");

  if (!wanted) {
    const free = await q<{ id: string; name: string }>(
      "select id, name from screens where location_id = $1 and token_hash is null order by name, created_at", [loc.id]);
    if (free.length > 0) return json({ choose: free, locationName: loc.name });
  }

  const token = randomToken(32);
  const hash = sha256(token);
  const info = JSON.stringify(typeof b.info === "object" && b.info ? b.info : {}).slice(0, 2000);

  if (wanted && wanted !== "new") {
    // atomic claim: only succeeds while no other TV has taken this screen
    const claimed = (
      await q<any>(
        "update screens set token_hash = $1, device_info = $2, last_seen_at = now() where id = $3 and location_id = $4 and token_hash is null returning id, name",
        [hash, info, wanted, loc.id],
      )
    )[0];
    if (!claimed) throw new HttpError(409, "That screen was just taken by another TV. Enter the code again.");
    await logTv(claimed.id, "connected", "with the store code");
    return json({ token, screenId: claimed.id, screenName: claimed.name, locationName: loc.name }, 201);
  }

  const { n } = (await q1<{ n: number }>("select count(*)::int as n from screens where location_id = $1", [loc.id]))!;
  const screen = (
    await q<any>(
      "insert into screens (location_id, name, token_hash, device_info, last_seen_at) values ($1,$2,$3,$4,now()) returning id, name",
      [loc.id, str(b.name, "name", 100, false) || `Screen ${n + 1}`, hash, info],
    )
  )[0];
  await logTv(screen.id, "connected", "with the store code");
  return json({ token, screenId: screen.id, screenName: screen.name, locationName: loc.name }, 201);
});
