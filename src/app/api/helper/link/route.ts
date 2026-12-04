import { route, json, body, str } from "@/lib/api";
import { q1 } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { randomToken, sha256 } from "@/lib/crypto";

const tries = new Map<string, { n: number; reset: number }>();

/**
 * The Boardly Helper program links itself with the code the dashboard showed. It gets a long-lived token
 * (only the hash is kept) and the franchise's name to show.
 */
export const POST = route(async (req) => {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const now = Date.now();
  const t = tries.get(ip);
  if (t && t.reset > now && t.n >= 10) throw new HttpError(429, "Too many attempts. Wait a few minutes and try again.");

  const b = await body(req);
  const code = str(b.code, "code", 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const info = typeof b.info === "object" && b.info ? b.info : {};
  const computer = typeof info.computer === "string" ? info.computer.slice(0, 60) : "";
  const token = randomToken(32);
  const row = await q1<any>(
    `update helpers set token_hash = $2, link_code = null, link_expires_at = null, last_seen_at = now(),
            info = $3, name = coalesce(nullif($4, ''), name)
      where link_code = $1 and link_expires_at > now() and token_hash is null
      returning id, name, (select name from organizations o where o.id = helpers.org_id) as org_name`,
    [code, sha256(token), JSON.stringify(info).slice(0, 2000), computer],
  );
  if (!row) {
    tries.set(ip, { n: (t && t.reset > now ? t.n : 0) + 1, reset: now + 10 * 60_000 });
    throw new HttpError(404, "That code wasn't recognized, or it expired. Get a new one in Boardly.");
  }
  return json({ token, helperId: row.id, name: row.name, orgName: row.org_name }, 201);
});
