import { q } from "./db";

/**
 * Render's own numbers (Analytics → Render): the bandwidth it bills, by day, and the latest deploys. Needs an API key
 * from the Render account, set as RENDER_API_KEY on the service; Render sets RENDER_SERVICE_ID itself. Without the
 * key Analytics shows what Boardly counts. https://api-docs.render.com
 */
const API = () => (process.env.RENDER_API_URL || "https://api.render.com/v1").replace(/\/$/, "");
const service = () => process.env.RENDER_SERVICE_ID || "";
export const renderConnected = () => !!(process.env.RENDER_API_KEY && service());

export interface RenderDeploy { at: string; secs: number | null; status: string; message: string; version: string }
export interface RenderInfo { deploys: RenderDeploy[]; plan: string; at: string; error: string }
const g = globalThis as unknown as { __boardlyRender?: { info: RenderInfo; busy?: Promise<RenderInfo>; next: number } };

async function get<T>(path: string): Promise<T> {
  const res = await fetch(API() + path, { headers: { authorization: `Bearer ${process.env.RENDER_API_KEY}`, accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (res.status === 401 || res.status === 403) throw new Error("Render didn't accept the API key. Make a new one and set it as RENDER_API_KEY.");
  if (!res.ok) throw new Error(`Render answered ${res.status}`);
  return res.json() as Promise<T>;
}

interface Series { labels?: { field: string; value: string }[]; unit?: string; values?: { timestamp: string; value: number }[] }
const UNIT: Record<string, number> = { b: 1, bytes: 1, kb: 1e3, mb: 1e6, gb: 1e9, kib: 1024, mib: 1048576, gib: 1073741824 };

/** Bandwidth per UTC day: to visitors and TVs, and to other services (the database, Square, …). */
export function byDay(series: Series[]) {
  const days = new Map<string, { web: number; other: number }>();
  for (const s of series) {
    const by = UNIT[(s.unit ?? "mb").toLowerCase()] ?? 1e6;
    // each source is its own series: http and websocket are visitors, nat and privatelink what the server asks of others
    const web = !(s.labels ?? []).some((l) => /nat|private/i.test(l.value) && !/^srv-/.test(l.value));
    for (const v of s.values ?? []) {
      const day = v.timestamp.slice(0, 10), d = days.get(day) ?? { web: 0, other: 0 };
      d[web ? "web" : "other"] += v.value * by;
      days.set(day, d);
    }
  }
  return days;
}

async function load(): Promise<RenderInfo> {
  // Render keeps 30 days; whole days only, so a day already stored is never replaced by a part of it
  const from = new Date(); from.setUTCHours(0, 0, 0, 0); from.setUTCDate(from.getUTCDate() - 28);
  const range = `resource=${encodeURIComponent(service())}&startTime=${encodeURIComponent(from.toISOString())}&endTime=${encodeURIComponent(new Date().toISOString())}`;
  const [sources, deploys, svc] = await Promise.all([
    get<Series[]>(`/metrics/bandwidth-sources?${range}`).catch(() => get<Series[]>(`/metrics/bandwidth?${range}`)),
    get<any[]>(`/services/${service()}/deploys?limit=10`),
    get<any>(`/services/${service()}`).catch(() => null),
  ]);
  const days = byDay(sources);
  for (const [day, d] of days) {
    await q("insert into db_reads (day, render_web, render_other) values ($1, $2, $3) on conflict (day) do update set render_web = excluded.render_web, render_other = excluded.render_other",
      [day, Math.round(d.web), Math.round(d.other)]);
  }
  return {
    at: new Date().toISOString(), error: "", plan: svc?.serviceDetails?.plan ?? "",
    deploys: deploys.map((x) => x.deploy ?? x).map((d) => ({
      at: d.createdAt, status: d.status, message: String(d.commit?.message ?? "").split("\n")[0], version: String(d.commit?.id ?? "").slice(0, 7),
      secs: d.finishedAt && (d.startedAt ?? d.createdAt) ? (Date.parse(d.finishedAt) - Date.parse(d.startedAt ?? d.createdAt)) / 1000 : null,
    })),
  };
}

/** Render's numbers, asked at most every 5 minutes; when Render doesn't answer, the last ones with what went wrong. */
export async function syncRender(now = false): Promise<RenderInfo | null> {
  if (!renderConnected()) return null;
  const c = (g.__boardlyRender ??= { info: { deploys: [], plan: "", at: "", error: "" }, next: 0 });
  if (c.busy) return c.busy;
  if (!now && Date.now() < c.next) return c.info;
  c.busy = load().catch((e) => ({ ...c.info, error: e instanceof Error ? e.message : "Render didn't answer" }));
  try { c.info = await c.busy; } finally { c.busy = undefined; c.next = Date.now() + (c.info.error ? 60_000 : 300_000); }
  return c.info;
}
