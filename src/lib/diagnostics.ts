import { q, q1 } from "./db";

/**
 * Each TV's diagnostic log. Three sources write to `tv_events`:
 *  - the TV app (0.8+): power (box started, shut down cleanly or not), Wi-Fi lost / back and weak signal, standby,
 *    the app leaving the screen, its page crashing, Android closing the app and why (crash, out of memory, …);
 *  - the player page (any TV or browser): page started and why, check-ins failing and why, back online, errors;
 *  - the server: missed check-ins, offline alerts, requests from the dashboard, app version changes.
 * The TV keeps what happens while it's offline and sends it when it's back, so the log explains an outage
 * afterwards. `explain()` turns the events around an outage into a likely reason.
 */
import { kindInfo, KINDS, type Tone, type KindInfo } from "./tv-kinds";
export { kindInfo, KINDS, type Tone, type KindInfo };

/** A server-side entry in a TV's log. Never throws: the log must not break what it records. */
export async function logTv(screenId: string, kind: string, message = "", at: Date = new Date()) {
  try {
    await q("insert into tv_events (screen_id, at, kind, message, source) values ($1, $2, $3, $4, 'server')", [screenId, at.toISOString(), kind, message.slice(0, 300)]);
  } catch (e: any) {
    console.error("[diagnostics]", e?.message ?? e);
  }
}

export interface DiagEvent { id?: string; t: number; k: string; m?: string; src?: "app" | "player" }
const KIND_RE = /^[a-z_]{2,24}$/;
export const MAX_EVENTS = 300;

/** Events a TV sent (once each, by its own id). Returns how many were new. */
export async function saveTvEvents(screenId: string, events: unknown[]): Promise<number> {
  const now = Date.now();
  const rows: { at: string; kind: string; message: string; source: string; eid: string | null }[] = [];
  for (const raw of events.slice(0, MAX_EVENTS)) {
    const e = raw as DiagEvent;
    if (!e || typeof e !== "object" || !KIND_RE.test(String(e.k)) || !Number.isFinite(Number(e.t))) continue;
    // a TV whose clock is far off still gets its events kept, at the time they arrived
    let t = Number(e.t);
    if (t > now + 5 * 60_000 || t < now - 31 * 86_400_000) t = now;
    const src = e.src === "app" ? "app" : "player";
    const id = typeof e.id === "string" && /^[\w.:-]{4,64}$/.test(e.id) ? e.id : null;
    rows.push({ at: new Date(t).toISOString(), kind: e.k, message: typeof e.m === "string" ? e.m.slice(0, 300) : "", source: src, eid: id });
  }
  if (!rows.length) return 0;
  const r = await q<{ id: string }>(
    `insert into tv_events (screen_id, at, kind, message, source, eid)
     select $1, x.at, x.kind, x.message, x.source, x.eid
       from jsonb_to_recordset($2::jsonb) as x(at timestamptz, kind text, message text, source text, eid text)
     on conflict (screen_id, eid) do nothing returning id`,
    [screenId, JSON.stringify(rows)],
  );
  return r.length;
}

/** Only the readings Boardly shows, as plain numbers, booleans and short text. */
export function cleanVitals(v: unknown): Record<string, string | number | boolean> | null {
  if (!v || typeof v !== "object") return null;
  const out: Record<string, string | number | boolean> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, 40)) {
    if (!/^[a-zA-Z]{1,24}$/.test(k)) continue;
    if (typeof x === "number" && Number.isFinite(x)) out[k] = x;
    else if (typeof x === "boolean") out[k] = x;
    else if (typeof x === "string") out[k] = x.slice(0, 120);
  }
  return out;
}

/** Old entries go after 30 days. */
export const pruneTvEvents = () => q("delete from tv_events where at < now() - interval '30 days'");

export const minutesText = (ms: number) => {
  const m = Math.round(ms / 60_000);
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return h < 24 ? `${h} h${r ? ` ${r} min` : ""}` : `${Math.floor(h / 24)} d ${h % 24} h`;
};

export interface Ev { at: string; kind: string; message: string; source: string }

/**
 * The likely reason for the TV's current outage (offline now) or its latest one: the TV's own events from just
 * before it went quiet onwards, read in order of how much they explain. `cause` is null when the TV said nothing.
 */
export function explain(events: Ev[], lastSeen: string | null, online: boolean, store?: StoreTvs): { current: boolean; since: string | null; outage: string | null; cause: string | null } | null {
  const sorted = [...events].sort((a, b) => a.at.localeCompare(b.at));
  if (!online) {
    const since = lastSeen ? new Date(lastSeen) : null;
    const near = since ? sorted.filter((e) => e.source !== "server" && new Date(e.at).getTime() >= since.getTime() - 3 * 60_000) : [];
    return { current: true, since: lastSeen, outage: null, cause: (since ? reason(near, sorted, since) : null) ?? (store ? storeHint(store) : null) };
  }
  const offline = [...sorted].reverse().find((e) => e.kind === "offline");
  if (!offline) return null;
  const from = new Date(offline.at);
  const near = sorted.filter((e) => e.source !== "server" && new Date(e.at).getTime() >= from.getTime() - 3 * 60_000);
  const notRunning = /menu wasn't running: /.test(offline.message);
  return { current: false, since: offline.at, outage: offline.message.replace(/ \(.*\)$/, ""),
    cause: reason(near, sorted, from) ?? (notRunning
      ? "The TV was switched off, in standby or unplugged (or the Boardly app was closed): the menu wasn't running, so it wasn't the internet or Boardly."
      : /couldn't reach Boardly/.test(offline.message) ? "The TV was on but couldn't reach Boardly (the store's internet or Wi-Fi)." : null) };
}

/** The store's other TVs, for a TV that's offline now and said nothing: are they online, and did they go together? */
export interface StoreTvs { others: number; othersOnline: number; wentTogether: number }

function storeHint(s: StoreTvs): string | null {
  if (!s.others) return null;
  if (s.othersOnline > 0) return `The store's other TV${s.othersOnline === 1 ? " is" : "s are"} online, so its internet works: this TV is most likely switched off, in standby or unplugged, or has lost its own Wi-Fi.`;
  if (s.wentTogether === s.others) return "All of the store's TVs went offline within minutes of each other: most likely the store's internet or power went out.";
  return null;
}

function reason(window: Ev[], all: Ev[], from: Date): string | null {
  const has = (k: string) => window.find((e) => e.kind === k);
  // the box starts after it lost power, so a start from before the TV went quiet isn't this outage's
  const boot = window.find((e) => e.kind === "box_boot" && new Date(e.at).getTime() > from.getTime());
  if (boot) {
    const clean = all.some((e) => e.kind === "box_shutdown" && new Date(e.at) <= new Date(boot.at) && new Date(e.at).getTime() >= from.getTime() - 3 * 60_000);
    return clean ? "The box was turned off or restarted (a clean shutdown), then started again." : "The box lost power (a power cut, or it was unplugged) and started again by itself.";
  }
  if (has("box_shutdown")) return "The box was turned off or restarted.";
  if (has("screen_off")) return "The box went to standby: usually the TV was turned off with its remote (the box sleeps with it), or the box's own sleep timer.";
  if (has("app_background")) return `Someone left the Boardly app (Home button or another app): ${has("app_background")!.message || "the menu wasn't on screen"}.`;
  const exit = has("prev_exit");
  if (exit) return `Android closed the Boardly app: ${exit.message}.`;
  if (has("renderer_gone")) return "The menu page crashed (usually low memory) and the app rebuilt it.";
  if (has("network_lost") || has("browser_offline")) return "The TV lost its Wi-Fi or network connection.";
  const fail = has("checkin_failed");
  if (fail) return `The TV was on but couldn't reach Boardly: ${fail.message}.`;
  return null;
}

/** For the dashboard: a TV's latest readings and its log for the last `days` days. */
export async function tvLog(screenId: string, days = 7) {
  const s = await q1<{ vitals: Record<string, unknown> | null; vitals_at: string | null; last_seen_at: string | null; app_version: string | null }>(
    "select vitals, vitals_at, last_seen_at, app_version from screens where id = $1", [screenId]);
  const events = await q<Ev>(
    `select at, kind, message, source from tv_events where screen_id = $1 and at > now() - ($2 || ' days')::interval order by at desc limit 500`,
    [screenId, String(days)]);
  const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());
  return { vitals: s?.vitals ?? null, vitalsAt: iso(s?.vitals_at), lastSeen: iso(s?.last_seen_at),
    events: events.map((e) => ({ ...e, at: iso(e.at)! })) };
}
