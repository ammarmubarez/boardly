/**
 * BOARDLY_CLOUD_URL: where the online Boardly lives (e.g. https://boardly-production.up.railway.app).
 * Set on the copy running on your own computer (in .env.local), it
 *  - tells every TV that checks in here to move to the online Boardly (they stay paired: same database copy), and
 *  - makes "Install it from this computer" point new TVs at the online Boardly.
 * Leave it unset on the online server itself.
 */
export function cloudUrl(): string | null {
  const raw = process.env.BOARDLY_CLOUD_URL?.trim();
  if (!raw) return null;
  try {
    const u = new URL(/^https?:\/\//.test(raw) ? raw : `https://${raw}`);
    return u.origin;
  } catch {
    return null;
  }
}

/** The player address on the online Boardly, unless this request already reached it. */
export function moveTo(req: Request): string | undefined {
  const cloud = cloudUrl();
  if (!cloud) return undefined;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
  return new URL(cloud).host === host ? undefined : `${cloud}/player`;
}
