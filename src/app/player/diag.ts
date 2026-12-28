"use client";
import { roundTrips } from "@/lib/clock";
import { PLAYER_VERSION } from "@/lib/player-version";
import { ls, native } from "./native";

/**
 * The TV's side of its diagnostic log (src/lib/diagnostics.ts). The page notes what it sees: why it started, check-ins
 * failing and why, coming back, errors, being hidden. The TV app (0.8+) keeps its own log of power, Wi-Fi, standby
 * and crashes. Both are kept on the TV (they outlive restarts and outages) and sent to /api/device/diag when Boardly
 * is reachable: right after an outage, else every 5 minutes. Sent events are dropped from the TV.
 */
const KEY = "boardly.diag";
/** why the page is about to reload, for the next page's "Menu page started" */
export const RELOAD_REASON_KEY = "boardly.reloadReason";
const KEEP = 200;
const EVERY_MS = 5 * 60_000;
const PENDING_MS = 30_000;

type Ev = { id: string; t: number; k: string; m?: string; src?: "app" | "player" };

function load(): Ev[] {
  try { const v = JSON.parse(ls.get(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
function save(list: Ev[]) {
  try { ls.set(KEY, JSON.stringify(list.slice(-KEEP))); } catch {}
}

/** Add an entry to this TV's log. */
export function note(k: string, m = "") {
  const list = load();
  list.push({ id: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, t: Date.now(), k, m: m.slice(0, 300) });
  save(list);
}

/** Before a reload: say why, so the next page can note it. */
export function reloadBecause(reason: string) {
  try { ls.set(RELOAD_REASON_KEY, reason); } catch {}
}

/**
 * Why a check-in failed, in words for the log: the TV off its Wi-Fi, the internet down (Google's always-on address
 * doesn't answer either), or the internet fine and Boardly not answering.
 */
export async function failReason(e: unknown): Promise<string> {
  const err = e as { name?: string; message?: string };
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "the TV isn't connected to Wi-Fi or a network";
  const what = err?.name === "AbortError" ? "didn't answer within 8 seconds"
    : /^\d{3}$/.test(err?.message ?? "") ? `answered with an error (${err!.message})` : "couldn't be reached";
  return (await internetWorks())
    ? `the internet works, but Boardly ${what}`
    : "no internet: the TV is on its Wi-Fi, but the store's internet is down";
}

async function internetWorks(): Promise<boolean> {
  try {
    await fetch("https://www.gstatic.com/generate_204", { mode: "no-cors", cache: "no-store", signal: AbortSignal.timeout(5_000) });
    return true;
  } catch { return false; }
}

let errors = 0;
let watching = false;

/**
 * What could show as a flicker, counted since the page opened: clock corrections, times the whole menu was drawn from
 * scratch (once is normal), freezes (over half a second without a new picture while the page is showing), and times the
 * box's graphics were reset under the page.
 */
const steady = { clockFixes: 0, menuDraws: 0, freezes: 0, longestFreezeMs: 0, graphicsLost: 0 };
export const count = (what: "clockFixes" | "menuDraws") => { steady[what]++; };
function watchFrames() {
  let last = 0;
  const frame = (now: number) => {
    const gap = now - last;
    // (the first seconds, while everything loads, and time spent in the background don't count)
    if (last && now > 15_000 && gap > 500) { steady.freezes++; steady.longestFreezeMs = Math.max(steady.longestFreezeMs, Math.round(gap)); }
    last = now;
    requestAnimationFrame(frame);
  };
  document.addEventListener("visibilitychange", () => { last = 0; });
  // (this event doesn't bubble: caught on its way down)
  window.addEventListener("contextlost", () => { steady.graphicsLost++; }, true);
  requestAnimationFrame(frame);
}
/** Start of the page: note why it started, and watch for errors, network changes and being hidden. */
export function watchPage() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  const why = ls.get(RELOAD_REASON_KEY);
  if (why) ls.del(RELOAD_REASON_KEY);
  note("page_start", why || "the app or browser opened it");
  watchFrames();
  const err = (text: string) => { if (++errors <= 5) note("js_error", text); };
  window.addEventListener("error", (e) => err(`${e.message || "error"}${e.filename ? ` (${e.filename.split("/").pop()}:${e.lineno})` : ""}`));
  window.addEventListener("unhandledrejection", (e) => err(String((e.reason as Error)?.message ?? e.reason ?? "promise rejected")));
  window.addEventListener("offline", () => note("browser_offline", "the TV says it has no network"));
  window.addEventListener("online", () => note("browser_online", ""));
  // what each video does (SlideView): a problem up to 3 times per video for each page, its first picture once (and
  // once more after a problem), so a looping slideshow doesn't flood the log
  const seen = new Map<string, number>();
  window.addEventListener("boardly:video", (e) => {
    const d = (e as CustomEvent<{ k: string; assetId: string; m: string }>).detail;
    if (!d) return;
    const k = `${d.k}:${d.assetId}`, n = seen.get(k) ?? 0;
    if (n >= (d.k === "video_playing" ? 1 : 3) || seen.size > 80) return;
    seen.set(k, n + 1);
    if (d.k !== "video_playing") seen.delete(`video_playing:${d.assetId}`);
    note(d.k, `video ${d.assetId}: ${d.m}`);
  });
  // the TV ran out of video decoders: Android only gives them back when the app ends, so the TV app (0.9+) restarts
  // itself, at most once in 10 minutes (the app keeps count); older apps can only wait for a restart by hand
  let restarting = false;
  window.addEventListener("boardly:video", (e) => {
    const d = (e as CustomEvent<{ m: string }>).detail;
    if (restarting || !/TooManyDecoders|too many decoders/i.test(d?.m ?? "")) return;
    const n = native();
    if (!n?.restartFor) return;
    restarting = true;
    const why = "the TV ran out of video decoders";
    reloadBecause(`Boardly restarted the app: ${why}`);
    setTimeout(() => {
      let ok = false;
      try { ok = n.restartFor!(why); } catch {}
      if (!ok) { ls.del(RELOAD_REASON_KEY); note("app_restart_skipped", `${why}, but the app already restarted itself in the last 10 minutes`); }
    }, 1500);
  });
  document.addEventListener("visibilitychange", () => note(document.hidden ? "page_hidden" : "page_visible",
    document.hidden ? "the menu page went to the background (another app, Home, or standby)" : ""));
}

let sending = false;
let lastSent = 0;
/** Send what's waiting (forced right after an outage); otherwise at most every 5 minutes, or 30 s with events waiting. */
export async function sendDiag(token: string, force = false) {
  if (sending) return;
  const mine = load();
  const wait = mine.length ? PENDING_MS : EVERY_MS;
  if (!force && Date.now() - lastSent < wait) return;
  sending = true;
  lastSent = Date.now();
  try {
    const n = native();
    let app: { events?: Ev[]; vitals?: Record<string, unknown> } = {};
    if (n?.diagnostics) { try { app = JSON.parse(n.diagnostics()); } catch {} }
    const appEvents = (app.events ?? []).map((e) => ({ ...e, src: "app" as const }));
    const res = await fetch("/api/device/diag", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ events: [...appEvents, ...mine], vitals: { ...(app.vitals ?? {}), ...pageVitals() } }),
      cache: "no-store",
    });
    if (res.ok) {
      const sent = new Set(mine.map((e) => e.id));
      save(load().filter((e) => !sent.has(e.id)));
      const upTo = appEvents.reduce((m, e) => Math.max(m, e.t), 0);
      if (upTo && n?.diagnosticsSent) n.diagnosticsSent(String(upTo));
    }
  } catch {} finally { sending = false; }
}

function pageVitals(): Record<string, unknown> {
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  return {
    player: PLAYER_VERSION,
    pageUpMin: Math.round(performance.now() / 60_000),
    ...(mem ? { pageMemMb: Math.round(mem.usedJSHeapSize / 1048576), pageMemLimitMb: Math.round(mem.jsHeapSizeLimit / 1048576) } : {}),
    screen: `${window.innerWidth}×${window.innerHeight}`,
    online: navigator.onLine,
    ...steady, ...roundTrips(),
  };
}
