"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Design } from "@/lib/design";
import { Slideshow } from "@/components/Slideshow";
import { measure } from "@/lib/clock";
import { PLAYER_VERSION } from "@/lib/player-version";

const TOKEN_KEY = "boardly.token";
/** a device token made on this TV, waiting for someone to connect it from the dashboard */
const PENDING_KEY = "boardly.pendingToken";
const PAIR_POLL_MS = 3_000;
const CACHE_KEY = "boardly.config";
const POLL_MS = 10_000;
/** the last "Identify" request this TV showed, so each click shows the banner once */
const IDENTIFIED_KEY = "boardly.identified";
const IDENTIFY_MS = 5_000;
const RELOADED_KEY = "boardly.reloadedAt";
/** a check-in that hangs (Wi-Fi up, internet down) counts as offline after this */
const FETCH_TIMEOUT_MS = 8_000;
/** the small "offline" note only shows after this long, so a short blip never shows anything */
export const OFFLINE_NOTE_MS = 60_000;

interface Config { screenName: string; locationName: string; etag: string; design: Design | null }

type State =
  | { kind: "loading" }
  | { kind: "enroll" }
  | { kind: "running"; config: Config; offline: boolean };

/**
 * Offline fallback: a service worker keeps this page, its code, fonts and the menu's pictures on the TV, so a TV that
 * starts while the internet or Boardly is down still shows its last menu (public/player-sw.js). Browsers only allow
 * it on https and localhost, and it is off in development (code there changes without new file names).
 */
function registerOffline() {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("/player-sw.js", { scope: "/player" }).catch(() => {});
}
/** Ask the service worker to keep the pictures and videos this menu shows (all slides, not only those shown so far). */
function keepAssets(design: Design | null) {
  try {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    // pictures are kept as assetId (elements), {{asset:ID}} (custom boards) or a full /api/assets/ID address
    const ids = [...JSON.stringify(design ?? {}).matchAll(/(?:assetId\\?":\\?"|asset:|\/api\/assets\/)([0-9a-f]{8}-[0-9a-f-]{27})/g)].map((m) => m[1]);
    const urls = [...new Set(ids)].map((id) => `/api/assets/${id}`);
    const send = (sw: ServiceWorker | null | undefined) => sw?.postMessage({ type: "keep-assets", urls });
    navigator.serviceWorker.ready.then((r) => send(r.active)).catch(() => {});
  } catch {}
}

/** Storage the Boardly TV app provides (Android). It outlives the server's address changing, which localStorage doesn't. */
type NativeStore = { get(k: string): string | null; set(k: string, v: string): void; remove(k: string): void; setServer?(url: string): void };
const native = (): NativeStore | null => {
  try { return (window as unknown as { BoardlyNative?: NativeStore }).BoardlyNative ?? null; } catch { return null; }
};

/**
 * This Boardly says it has moved online (BOARDLY_CLOUD_URL on the old one). The TV app saves the new address;
 * the device token travels with it in the app's storage, so the TV stays paired. Returns true when leaving.
 */
function followMove(moveTo: unknown): boolean {
  if (typeof moveTo !== "string") return false;
  let target: URL;
  try { target = new URL(moveTo); } catch { return false; }
  if (target.origin === window.location.origin || !/^https?:$/.test(target.protocol)) return false;
  const n = native();
  if (n?.setServer) n.setServer(target.href);
  else window.location.href = target.href;
  return true;
}

const ls = {
  get: (k: string) => {
    const n = native();
    try {
      const v = n?.get(k);
      if (v != null) return v;
    } catch {}
    let v: string | null = null;
    try { v = localStorage.getItem(k); } catch {}
    // a TV paired before the app kept the token: move it over
    if (v != null && n) { try { n.set(k, v); } catch {} }
    return v;
  },
  set: (k: string, v: string) => {
    try { native()?.set(k, v); } catch {}
    try { localStorage.setItem(k, v); } catch {}
  },
  del: (k: string) => {
    try { native()?.remove(k); } catch {}
    try { localStorage.removeItem(k); } catch {}
  },
};

/** 32 random bytes, base64url. getRandomValues works on plain http (crypto.subtle / randomUUID don't). */
function newDeviceToken(): string {
  const a = new Uint8Array(32);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * The setup screens are laid out on a 1920x1080 canvas and scaled to the TV. A 1080p Android TV box
 * usually gives its WebView a 960x540 viewport, so fixed pixel sizes would overflow without this.
 */
function TvStage({ children }: { children: React.ReactNode }) {
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return (
    <div className="player-bg">
      <div className="tv-stage" style={{ transform: `translate(-50%, -50%) scale(${scale})`, visibility: scale ? "visible" : "hidden" }}>{children}</div>
    </div>
  );
}

export default function Player() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [banner, setBanner] = useState<{ id: string; name: string } | null>(null);
  // bumped when this TV's idea of the server clock moves, so running shines restart in step with the others
  const [clockEpoch, setClockEpoch] = useState(0);
  const etag = useRef<string>("");
  const cached = useRef<Config | null>(null);

  const poll = useCallback(async () => {
    const token = ls.get(TOKEN_KEY);
    if (!token) return setState({ kind: "enroll" });
    try {
      const sent = Date.now();
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), FETCH_TIMEOUT_MS);
      const res = await fetch(`/api/device/config?etag=${encodeURIComponent(etag.current)}`, {
        headers: { authorization: `Bearer ${token}` }, cache: "no-store", signal: abort.signal,
      }).finally(() => clearTimeout(timer));
      const received = Date.now();
      if (res.status === 401) {
        // screen was removed or unpaired in the dashboard -> forget this device
        ls.del(TOKEN_KEY); ls.del(CACHE_KEY); etag.current = ""; cached.current = null;
        return setState({ kind: "enroll" });
      }
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      if (followMove(data.moveTo)) return;
      // the server has a newer player page: load it (at most once every 10 minutes, in case something is off)
      if (data.player && data.player !== PLAYER_VERSION) {
        const last = Number(ls.get(RELOADED_KEY) || 0);
        if (Date.now() - last > 10 * 60_000) { ls.set(RELOADED_KEY, String(Date.now())); window.location.reload(); return; }
      }
      if (measure(sent, received, Number(data.now))) setClockEpoch((n) => n + 1);
      if (data.unchanged && cached.current) {
        cached.current = { ...cached.current, screenName: data.screenName, locationName: data.locationName };
      } else {
        cached.current = { screenName: data.screenName, locationName: data.locationName, etag: data.etag, design: data.design };
        ls.set(CACHE_KEY, JSON.stringify(cached.current));
        keepAssets(data.design);
      }
      etag.current = data.etag;
      // "Identify" pressed in the dashboard: a small banner with this TV's name, once per click
      if (data.identifyId && data.identifyId !== ls.get(IDENTIFIED_KEY)) {
        ls.set(IDENTIFIED_KEY, data.identifyId);
        setBanner({ id: data.identifyId, name: data.screenName });
      }
      setState((prev) => {
        // keep the same object identity when nothing changed so the slideshow doesn't restart
        if (data.unchanged && prev.kind === "running" && !prev.offline) return prev;
        return { kind: "running", config: cached.current!, offline: false };
      });
    } catch {
      // network down: keep showing the last known menu
      if (cached.current) setState((prev) => (prev.kind === "running" && prev.offline ? prev : { kind: "running", config: cached.current!, offline: true }));
    }
  }, []);

  useEffect(() => {
    const raw = ls.get(CACHE_KEY);
    if (raw) { try { cached.current = JSON.parse(raw); etag.current = cached.current?.etag ?? ""; } catch {} }
    // a TV that was showing a menu shows it straight away, before (or without) reaching Boardly
    if (cached.current && ls.get(TOKEN_KEY)) {
      setState({ kind: "running", config: cached.current, offline: false });
      keepAssets(cached.current.design);
    }
    registerOffline();
    poll();
    const t = setInterval(poll, POLL_MS);
    return () => clearInterval(t);
  }, [poll]);

  // the banner also fades itself out with CSS, so it can't get stuck even if this timer doesn't fire
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), IDENTIFY_MS + 500);
    return () => clearTimeout(t);
  }, [banner]);

  if (state.kind === "loading") return <div className="player-bg" />;
  if (state.kind === "enroll") return <EnrollScreen onDone={() => { etag.current = ""; cached.current = null; poll(); }} />;

  const { config, offline } = state;
  const hasMenu = config.design && config.design.slides.length > 0;
  return (
    <>
      {hasMenu ? <Slideshow key={clockEpoch} design={config.design!} /> : (
        <TvStage>
          <div className="kicker">{config.locationName.toUpperCase()}</div>
          <p className="lead">“{config.screenName}” is connected.<br />Choose a menu for it in the Boardly dashboard.</p>
        </TvStage>
      )}
      {banner && <div key={banner.id} className="identify" role="status">{banner.name}</div>}
      {offline && <OfflineNote />}
    </>
  );
}

/** A small, quiet note in the corner once the TV has been offline for a minute: staff can see why prices aren't updating. */
function OfflineNote() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShow(true), OFFLINE_NOTE_MS);
    return () => clearTimeout(t);
  }, []);
  return show ? <div className="offline-note" role="status"><i aria-hidden />Offline · showing the saved menu</div> : null;
}

interface Choice { id: string; name: string }

function EnrollScreen({ onDone }: { onDone: () => void }) {
  const [digits, setDigits] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<{ locationName: string; options: Choice[] } | null>(null);
  const [pairCode, setPairCode] = useState("");
  const done = useRef(onDone);
  done.current = onDone;

  // "Connect from your laptop": show a short code until someone types it into the dashboard.
  useEffect(() => {
    let token = ls.get(PENDING_KEY);
    if (!token) { token = newDeviceToken(); ls.set(PENDING_KEY, token); }
    const t = token;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const paired = () => { ls.set(TOKEN_KEY, t); ls.del(PENDING_KEY); done.current(); };
    const tick = async () => {
      try {
        const res = await fetch("/api/device/pair", { headers: { authorization: `Bearer ${t}` }, cache: "no-store" });
        const d = await res.json();
        if (stopped) return;
        if (followMove(d.moveTo)) return;
        if (d.paired) return paired();
        if (d.code) setPairCode(d.code);
        else {
          const r2 = await fetch("/api/device/pair", {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ token: t, info: { ua: navigator.userAgent.slice(0, 200), w: screen.width, h: screen.height } }),
          });
          const d2 = await r2.json();
          if (stopped) return;
          if (d2.paired) return paired();
          setPairCode(d2.code || "");
        }
      } catch { /* server unreachable: keep the last code and try again */ }
      if (!stopped) timer = setTimeout(tick, PAIR_POLL_MS);
    };
    tick();
    return () => { stopped = true; clearTimeout(timer); };
  }, []);

  const send = useCallback(async (screenId?: string) => {
    if (digits.length !== 8 || busy) return;
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/device/enroll", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: digits, screenId, info: { ua: navigator.userAgent.slice(0, 200), w: screen.width, h: screen.height } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not connect");
      if (data.choose) { setPick({ locationName: data.locationName, options: data.choose }); return; }
      ls.set(TOKEN_KEY, data.token);
      ls.del(PENDING_KEY);
      onDone();
    } catch (e: any) {
      setError(e.message || "Could not connect"); setDigits(""); setPick(null);
    } finally { setBusy(false); }
  }, [digits, busy, onDone]);

  // physical remote / keyboard digits (only while entering the code)
  useEffect(() => {
    if (pick) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) setDigits((d) => (d.length < 8 ? d + e.key : d));
      else if (e.key === "Backspace") setDigits((d) => d.slice(0, -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pick]);

  if (pick) {
    return (
      <TvStage>
        <div className="kicker">{pick.locationName.toUpperCase()}</div>
        <h1>Which TV is this?</h1>
        <p className="lead">Pick its name. You can change it later from the dashboard.</p>
        <div className="choices">
          {pick.options.map((o, i) => (
            <button key={o.id} autoFocus={i === 0} className="choice" disabled={busy} onClick={() => send(o.id)}>
              {o.name}
              <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 5 7 7-7 7" /></svg>
            </button>
          ))}
          <button className="choice other" disabled={busy} onClick={() => send("new")}>+ Add as a new TV</button>
        </div>
        <div className="perr">{error}</div>
      </TvStage>
    );
  }

  const pad = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "OK"];
  const shown = (digits + "________").slice(0, 8).split("");

  return (
    <TvStage>
      <div className="kicker">BOARDLY</div>
      <h1>Connect this screen</h1>
      <div className="enroll-cols">
        <section className="enroll-col">
          <p className="lead">On your laptop, open the store in Boardly,<br />click <b>Connect a TV</b> and type:</p>
          <div className="pair-code" aria-live="polite">{pairCode ? `${pairCode.slice(0, 3)} ${pairCode.slice(3)}` : "· · ·"}</div>
          <p className="hint">Then choose which screen this TV is. That's all.</p>
        </section>
        <div className="enroll-or"><span>or</span></div>
        <section className="enroll-col">
          <p className="lead">Enter the 8-digit store code<br />with the remote</p>
      <div className="digits" aria-live="polite">
        {shown.map((c, i) => (
          <div key={i} className={`digit${i === digits.length ? " cur" : ""}`}>{c === "_" ? "" : c}</div>
        ))}
      </div>
      <div className="perr">{error}</div>
      <div className="keypad">
        {pad.map((k) => (
          <button
            key={k}
            autoFocus={k === "5"}
            className={k === "OK" ? "key ok" : "key"}
            disabled={busy || (k === "OK" && digits.length !== 8)}
            onClick={() => (k === "⌫" ? setDigits((d) => d.slice(0, -1)) : k === "OK" ? send() : setDigits((d) => (d.length < 8 ? d + k : d)))}
          >
            {k}
          </button>
        ))}
      </div>
        </section>
      </div>
    </TvStage>
  );
}
