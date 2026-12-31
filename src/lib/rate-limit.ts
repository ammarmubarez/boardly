/**
 * Bounded, spoof-resistant in-memory rate limiter and safe JSON info sanitizer.
 * Uses platform proxy headers (cf-connecting-ip / x-real-ip) or the rightmost x-forwarded-for entry
 * rather than the client-controllable leftmost entry, and caps Map size to prevent OOM floods.
 */

interface Entry { count: number; reset: number }
const MAX_ENTRIES = 5_000;
const buckets = new Map<string, Map<string, Entry>>();

export function clientIp(req: Request): string {
  const direct = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip");
  if (direct) return direct.trim();
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return "unknown";
}

function getBucket(name: string): Map<string, Entry> {
  let b = buckets.get(name);
  if (!b) { b = new Map(); buckets.set(name, b); }
  return b;
}

function prune(b: Map<string, Entry>, now: number) {
  if (b.size < MAX_ENTRIES) return;
  for (const [k, v] of b) if (v.reset <= now) b.delete(k);
  while (b.size >= MAX_ENTRIES) {
    const oldest = b.keys().next().value;
    if (oldest === undefined) break;
    b.delete(oldest);
  }
}

export function isRateLimited(bucket: string, key: string, limit: number, now = Date.now()): boolean {
  const b = getBucket(bucket);
  const e = b.get(key);
  if (!e) return false;
  if (e.reset <= now) { b.delete(key); return false; }
  return e.count >= limit;
}

export function hitRateLimit(bucket: string, key: string, windowMs: number, now = Date.now()): number {
  const b = getBucket(bucket);
  prune(b, now);
  const e = b.get(key);
  const next = e && e.reset > now ? { count: e.count + 1, reset: e.reset } : { count: 1, reset: now + windowMs };
  b.set(key, next);
  return next.count;
}

export function clearRateLimit(bucket: string, key: string) {
  buckets.get(bucket)?.delete(key);
}

/**
 * Safely serialize an untrusted device/helper `info` object to valid JSON under `maxBytes`
 * without truncating mid-JSON (which would cause Postgres 22P02 jsonb errors).
 */
export function safeJsonInfo(raw: unknown, maxBytes = 2000): string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "{}";
  const full = JSON.stringify(raw);
  if (full.length <= maxBytes) return full;
  const trimmed: Record<string, unknown> = {};
  let used = 2;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean" && v !== null) continue;
    const val = typeof v === "string" ? v.slice(0, 200) : v;
    const piece = JSON.stringify(k) + ":" + JSON.stringify(val);
    if (used + piece.length + 1 > maxBytes) break;
    trimmed[k] = val;
    used += piece.length + 1;
  }
  return JSON.stringify(trimmed);
}
