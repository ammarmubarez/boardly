import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { randomToken, sha256 } from "@/lib/crypto";

// Throttle code guessing: 10 attempts per IP per 10 minutes. (In-memory; use a shared store if you scale out.)
const tries = new Map<string, { n: number; reset: number }>();

/**
 * A TV types the 8-digit code we gave the store. If it matches a location we create a screen,
 * mint a long-lived device token and hand it back (only the hash is stored).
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

  const { n } = (await q1<{ n: number }>("select count(*)::int as n from screens where location_id = $1", [loc.id]))!;
  const token = randomToken(32);
  const info = typeof b.info === "object" && b.info ? b.info : {};
  const screen = (
    await q<any>(
      "insert into screens (location_id, name, token_hash, device_info, last_seen_at) values ($1,$2,$3,$4,now()) returning id, name",
      [loc.id, str(b.name, "name", 100, false) || `Screen ${n + 1}`, sha256(token), JSON.stringify(info).slice(0, 2000)],
    )
  )[0];
  return json({ token, screenId: screen.id, screenName: screen.name, locationName: loc.name }, 201);
});
