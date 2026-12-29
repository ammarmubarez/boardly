import { route, json, body } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { pairingCode, sha256 } from "@/lib/crypto";
import { siteUrl } from "@/lib/alerts";
import { moveTo } from "@/lib/cloud";

const TTL_MIN = 15;
/** where a phone opens the QR code: the public address when there is one, else the one the TV itself uses */
const site = () => siteUrl() || undefined;
const tries = new Map<string, { n: number; reset: number }>();

/**
 * A TV that hasn't been connected asks for a code to show ("connect from your laptop").
 * It sends the device token it made for itself; we keep only the hash, under a short code that expires.
 * Asking again with the same token returns the same code while it's still valid.
 */
export const POST = route(async (req) => {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const now = Date.now();
  const t = tries.get(ip);
  if (t && t.reset > now && t.n >= 60) throw new HttpError(429, "Too many requests. Wait a few minutes.");
  tries.set(ip, { n: (t && t.reset > now ? t.n : 0) + 1, reset: t && t.reset > now ? t.reset : now + 10 * 60_000 });

  const b = await body(req);
  const token = typeof b.token === "string" ? b.token : "";
  if (!/^[\w-]{32,128}$/.test(token)) throw new HttpError(400, "Invalid device token");
  const hash = sha256(token);
  if (await q1("select 1 from screens where token_hash = $1", [hash])) return json({ paired: true });

  await q("delete from pairing_requests where expires_at < now()");
  const existing = await q1<any>("select code, expires_at from pairing_requests where token_hash = $1", [hash]);
  if (existing) return json({ code: existing.code, site: site(), expiresIn: new Date(existing.expires_at).getTime() - now });

  const info = JSON.stringify(typeof b.info === "object" && b.info ? b.info : {}).slice(0, 2000);
  for (let i = 0; i < 5; i++) {
    const code = pairingCode();
    const row = await q1<any>(
      `insert into pairing_requests (code, token_hash, device_info, expires_at)
       values ($1, $2, $3, now() + interval '${TTL_MIN} minutes') on conflict do nothing returning code`,
      [code, hash, info],
    );
    if (row) return json({ code, site: site(), expiresIn: TTL_MIN * 60_000 }, 201);
  }
  throw new HttpError(503, "Couldn't make a code. Try again.");
});

/** The TV asks every few seconds whether someone has connected it yet. */
export const GET = route(async (req) => {
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") || "")?.[1];
  if (!token) throw new HttpError(401, "Missing device token");
  const hash = sha256(token);
  const move = moveTo(req);
  if (move) return json({ paired: false, moveTo: move }); // pair on the online Boardly instead
  if (await q1("select 1 from screens where token_hash = $1", [hash])) return json({ paired: true });
  const pending = await q1<any>("select code from pairing_requests where token_hash = $1 and expires_at > now()", [hash]);
  return json(pending ? { paired: false, code: pending.code, site: site() } : { paired: false, expired: true });
});
