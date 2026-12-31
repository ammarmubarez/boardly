"use client";
import "./sim"; // the TV simulator, when this page runs inside it
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { canvasOf, movieOf, sceneIndex, type Design } from "@/lib/design";
import { Slideshow, type Rotation } from "@/components/Slideshow";
import { ClockEpoch } from "@/components/SlideView";
import { measure, serverNow } from "@/lib/clock";
import { qrCode } from "@/lib/qr";
import { PLAYER_VERSION } from "@/lib/player-version";
import { appHeader, followMove, ls, native } from "./native";
import { TvStage } from "./TvStage";
import { count, failReason, note, reloadBecause, sendDiag, watchPage } from "./diag";
import { Home } from "./Home";
import { boardlyScreen } from "@/lib/boardly-screen";
import { probeVideos } from "./probe";

const TOKEN_KEY = "boardly.token";
/** a device token made on this TV, waiting for someone to connect it from the dashboard */
const PENDING_KEY = "boardly.pendingToken";
const PAIR_POLL_MS = 3_000;
const CACHE_KEY = "boardly.config";
const POLL_MS = 30_000;
/** the last "Identify" request this TV showed, so each click shows the banner once */
const IDENTIFIED_KEY = "boardly.identified";
const UPDATE_KEY = "boardly.updateRequest";
/** the last "Restart the TV" and "See the screen" requests this TV answered, so each click is answered once */
const RESTART_KEY = "boardly.restartRequest";
const SNAPSHOT_KEY = "boardly.snapshotRequest";
/** how long to wait for the TV app's picture before sending what's shown without one */
const CAPTURE_WAIT_MS = 8_000;
const IDENTIFY_MS = 5_000;
const RELOADED_KEY = "boardly.reloadedAt";
/** a check-in that hangs (Wi-Fi up, internet down) counts as offline after this */
const FETCH_TIMEOUT_MS = 8_000;
/** when this TV started failing to reach Boardly (kept across restarts); sent with the next check-in that works */
const OFFLINE_SINCE_KEY = "boardly.offlineSince";

export interface Config {
  screenName: string; locationName: string; etag: string; design: Design | null;
  /** how the TV is mounted (90 / 270: on its side), and which part of a menu spread over several TVs it shows */
  rotation?: Rotation; part?: number | null;
  /** per-screen display calibration (#6): overscan safe-margin %, brightness, contrast */
  calibration?: { overscan?: number; brightness?: number; contrast?: number };
  /** "Out of sync": ms this TV runs ahead of the others showing the same menu, so each shows a different part */
  offset?: number;
}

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
    // pictures are kept as assetId (elements), poster (a video's cover), {{asset:ID}} (custom boards) or a full /api/assets/ID address
    // a video menu saved as one video needs that file, not its scenes' own files (only what's drawn on top of them)
    const kept = design && movieOf(design) ? { movie: design.movie, slides: design.slides.map((s) => {
      const c = canvasOf(design);
      return { elements: s.elements.slice(sceneIndex(s, c.w, c.h) + 1) };
    }) } : design;
    const ids = [...JSON.stringify(kept ?? {}).matchAll(/(?:(?:assetId|poster)\\?":\\?"|asset:|\/api\/assets\/)([0-9a-f]{8}-[0-9a-f-]{27})/g)].map((m) => m[1]);
    const urls = [...new Set(ids)].map((id) => `/api/assets/${id}`);
    const send = (sw: ServiceWorker | null | undefined) => sw?.postMessage({ type: "keep-assets", urls });
    navigator.serviceWorker.ready.then((r) => send(r.active)).catch(() => {});
  } catch {}
}

/** Notes each time the menu is drawn from scratch: more than once for a page is a flash of black on the TV. */
function CountDraws({ children }: { children: React.ReactNode }) {
  useEffect(() => { count("menuDraws"); }, []);
  return <>{children}</>;
}
/** Load the page again: the TV app (0.9.1+) keeps a picture of the menu on the screen meanwhile, a browser just reloads. */
function refreshPage() {
  const n = native();
  if (n?.refresh) n.refresh(); else window.location.reload();
}
/** Calls `done` once what's on the page is really drawn: its fonts, pictures and videos are in (or after 10 s). */
function whenDrawn(done: () => void): () => void {
  let stopped = false;
  const until = Date.now() + 10_000;
  const check = () => {
    if (stopped) return;
    const ready = document.fonts?.status !== "loading" && [...document.images].every((i) => i.complete)
      && [...document.querySelectorAll("video")].every((v) => v.readyState >= 2 || v.error);
    if (!ready && Date.now() < until) return void setTimeout(check, 100);
    requestAnimationFrame(() => requestAnimationFrame(() => { if (!stopped) done(); }));
  };
  const t = setTimeout(check, 100);
  return () => { stopped = true; clearTimeout(t); };
}

/** 32 random bytes, base64url. getRandomValues works on plain http (crypto.subtle / randomUUID don't). */
function newDeviceToken(): string {
  const a = new Uint8Array(32);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export default function Player() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [banner, setBanner] = useState<{ id: string; name: string } | null>(null);
  // bumped when this TV's idea of the server clock moves, so slides and shines fall in step with the others again
  const [clockEpoch, setClockEpoch] = useState(0);
  const etag = useRef<string>("");
  const cached = useRef<Config | null>(null);
  const lastOk = useRef<number | null>(null);
  // the Home screen (Back, OK or Menu on the remote): store, menus, settings, update
  const [home, setHome] = useState(false);
  const [autoUpdate, setAutoUpdate] = useState(0); // set when the website asks this TV to update its app
  const quietUpdating = useRef(false); // an overnight update is under way
  const homeBack = useRef<() => boolean>(() => false);
  // what's on the screen now, for "See the screen" on the dashboard
  const shown = useRef({ slide: 0, slides: 0, home: false, menu: false });
  const onIndex = useCallback((slide: number, slides: number) => { shown.current.slide = slide; shown.current.slides = slides; }, []);

  const poll = useCallback(async () => {
    const token = ls.get(TOKEN_KEY);
    if (!token) return setState({ kind: "enroll" });
    try {
      const sent = Date.now();
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), FETCH_TIMEOUT_MS);
      const since = ls.get(OFFLINE_SINCE_KEY);
      const res = await fetch(`/api/device/config?etag=${encodeURIComponent(etag.current)}${since ? `&offlineSince=${since}` : ""}`, {
        headers: { authorization: `Bearer ${token}`, ...appHeader() }, cache: "no-store", signal: abort.signal,
      }).finally(() => clearTimeout(timer));
      const received = Date.now();
      if (res.status === 401) {
        // screen was removed or unpaired in the dashboard -> forget this device
        ls.del(TOKEN_KEY); ls.del(CACHE_KEY); etag.current = ""; cached.current = null;
        return setState({ kind: "enroll" });
      }
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      if (since) {
        ls.del(OFFLINE_SINCE_KEY);
        note("checkin_back", `after ${Math.max(1, Math.round((Date.now() - Number(since)) / 60_000))} min`);
      }
      sendDiag(token, !!since);
      lastOk.current = Date.now();
      if (followMove(data.moveTo)) return;
      // the server has a newer player page: load it (at most once every 10 minutes, in case something is off)
      if (data.player && data.player !== PLAYER_VERSION) {
        const last = Number(ls.get(RELOADED_KEY) || 0);
        if (Date.now() - last > 10 * 60_000) { ls.set(RELOADED_KEY, String(Date.now())); reloadBecause("a newer menu page from Boardly"); refreshPage(); return; }
      }
      if (measure(sent, received, Number(data.now))) { count("clockFixes"); setClockEpoch((n) => n + 1); }
      if (data.unchanged && cached.current) {
        const was = cached.current;
        cached.current = { ...was, screenName: data.screenName, locationName: data.locationName, rotation: data.rotation ?? 0, part: data.part ?? null, offset: data.offset ?? 0 };
        if (was.rotation !== cached.current.rotation || was.part !== cached.current.part) ls.set(CACHE_KEY, JSON.stringify(cached.current));
      } else {
        cached.current = { screenName: data.screenName, locationName: data.locationName, etag: data.etag, design: data.design, rotation: data.rotation ?? 0, part: data.part ?? null, offset: data.offset ?? 0 };
        ls.set(CACHE_KEY, JSON.stringify(cached.current));
        keepAssets(data.design);
      }
      etag.current = data.etag;
      // "Identify" pressed in the dashboard: a small banner with this TV's name, once per click
      if (data.identifyId && data.identifyId !== ls.get(IDENTIFIED_KEY)) {
        ls.set(IDENTIFIED_KEY, data.identifyId);
        setBanner({ id: data.identifyId, name: data.screenName });
      }
      // "Update the TV app" pressed on the website: open Home on Update and start it (TV app 0.4+), once per click
      if (data.updateId && data.updateId !== ls.get(UPDATE_KEY)) {
        ls.set(UPDATE_KEY, data.updateId);
        if (native()?.installUpdate) { setAutoUpdate(Number(data.updateId)); setHome(true); }
      }
      // "Restart the TV" on the dashboard: the app starts afresh (0.7+), or the page reloads; once per click
      if (data.restartId && data.restartId !== ls.get(RESTART_KEY)) {
        ls.set(RESTART_KEY, data.restartId);
        const n = native();
        reloadBecause("Restart the TV, from the dashboard");
        if (n?.restartApp) n.restartApp(); else window.location.reload();
        return;
      }
      // "See the screen" on the dashboard: a picture of the screen (app 0.7+) and which slide is showing, once per click
      if (data.snapshotId && data.snapshotId !== ls.get(SNAPSHOT_KEY)) {
        ls.set(SNAPSHOT_KEY, data.snapshotId);
        sendSnapshot(ls.get(TOKEN_KEY)!, data.etag, shown.current);
      }
      // the store's quiet hours and a newer app (0.6+, Android 12+): it installs itself, nothing shows on the TV
      // and it restarts on its menu; if Android wants an OK after all, nothing waits on screen till morning
      if (data.autoUpdate && !quietUpdating.current && native()?.installUpdateQuietly) {
        quietUpdating.current = true;
        const w = window as unknown as { boardlyQuietUpdate?: (s: unknown) => void };
        w.boardlyQuietUpdate = (raw) => {
          const st = (typeof raw === "string" ? JSON.parse(raw) : raw) as { state: string; message?: string };
          if (st.state !== "error" && st.state !== "needs-ok" && st.state !== "permission") return;
          quietUpdating.current = false;
          fetch("/api/device/update-status", {
            method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${ls.get(TOKEN_KEY)}` },
            body: JSON.stringify({ state: st.state, message: st.message ?? "" }),
          }).catch(() => {});
        };
        native()!.installUpdateQuietly!(`${location.origin}/tv`);
        setTimeout(() => { quietUpdating.current = false; }, 15 * 60_000); // no word back: Boardly may tell it again later
      }
      setState((prev) => {
        // keep the same object identity when nothing changed so the slideshow doesn't restart
        if (data.unchanged && prev.kind === "running" && !prev.offline && prev.config.rotation === cached.current!.rotation && prev.config.part === cached.current!.part && (prev.config.offset ?? 0) === (cached.current!.offset ?? 0)) return prev;
        return { kind: "running", config: cached.current!, offline: false };
      });
    } catch (e) {
      // network down: keep showing the last known menu, quietly (the outage is reported to Boardly once it's back)
      if (!ls.get(OFFLINE_SINCE_KEY)) { ls.set(OFFLINE_SINCE_KEY, String(Date.now())); failReason(e).then((why) => note("checkin_failed", why)); }
      if (cached.current) setState((prev) => (prev.kind === "running" && prev.offline ? prev : { kind: "running", config: cached.current!, offline: true }));
      else setState((prev) => (prev.kind === "loading" ? { kind: "loading", offline: true } as any : prev));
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
    watchPage();
    // once per player version: which ways of playing a video show a picture on this TV (its diagnostic log)
    probeVideos(() => cached.current?.design ?? null);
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

  // The TV app calls these on Back / Menu (app 0.4+); a browser uses the keyboard (Escape / Enter)
  const running = state.kind === "running";
  useEffect(() => {
    const w = window as unknown as { boardlyBack?: () => string; boardlyHome?: () => string };
    w.boardlyBack = () => {
      if (!running) return "none";
      if (home) { if (!homeBack.current()) setHome(false); return "handled"; }
      setHome(true); return "home";
    };
    w.boardlyHome = () => { if (!running) return "none"; setHome(true); return "home"; };
    const key = (e: KeyboardEvent) => {
      if (!running) return;
      // Backspace in a text box deletes a letter
      if (e.key === "Backspace" && (e.target as HTMLElement | null)?.tagName === "INPUT") return;
      if (e.key === "Escape" || e.key === "Backspace" || e.key === "GoBack" || e.key === "BrowserBack") { e.preventDefault(); w.boardlyBack!(); }
      else if (!home && (e.key === "Enter" || e.key === "ContextMenu")) { e.preventDefault(); setHome(true); }
    };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); delete w.boardlyBack; delete w.boardlyHome; };
  }, [running, home]);

  // the shared clock, shifted by this TV's place when its menu plays "out of sync"
  const shift = state.kind === "running" ? state.config.offset ?? 0 : 0;
  // (a new function when the clock is corrected: the slideshow works out its place again, without being redrawn)
  const clock = useCallback(() => serverNow() + shift, [shift, clockEpoch]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (state.kind !== "loading") return whenDrawn(() => native()?.painted?.()); }, [state.kind]);
  // nothing chosen, and no logo screen of its own: Boardly's logo (the same one while its name stays the same)
  const tvName = state.kind === "running" ? state.config.screenName : "", upright = state.kind === "running" && (state.config.rotation === 90 || state.config.rotation === 270);
  const blank = useMemo(() => boardlyScreen(`Choose a menu for “${tvName}” on the Boardly website`, upright), [tvName, upright]);
  if (state.kind === "loading") {
    const coldOffline = Boolean((state as { offline?: boolean }).offline);
    return (
      <div className="player-bg" style={coldOffline ? { display: "grid", placeItems: "center", color: "#f4f4f5", textAlign: "center", padding: 48 } : undefined}>
        {coldOffline && (
          <div style={{ maxWidth: 540 }}>
            <div style={{ fontSize: 28, fontWeight: 700, marginBottom: 10 }}>Waiting for Wi-Fi connection</div>
            <div style={{ fontSize: 18, opacity: 0.72 }}>This TV is paired and will load its menu automatically once it reaches Boardly.</div>
          </div>
        )}
      </div>
    );
  }
  if (state.kind === "enroll") return <EnrollScreen onDone={() => { etag.current = ""; cached.current = null; poll(); }} />;

  const { config, offline } = state;
  const hasMenu = config.design && config.design.slides.length > 0;
  shown.current.home = home; shown.current.menu = !!hasMenu;
  const cal = config.calibration;
  const overscan = cal?.overscan ? Math.max(0, Math.min(8, cal.overscan)) : 0;
  const bright = cal?.brightness && cal.brightness !== 1 ? cal.brightness : 1;
  const contr = cal?.contrast && cal.contrast !== 1 ? cal.contrast : 1;
  const calFilter = bright !== 1 || contr !== 1 ? `brightness(${bright}) contrast(${contr})` : undefined;
  const calStyle: React.CSSProperties | undefined = overscan || calFilter
    ? { position: "fixed", inset: 0, background: "#000", padding: overscan ? `${overscan}%` : undefined, boxSizing: "border-box", filter: calFilter }
    : undefined;
  const board = hasMenu ? <ClockEpoch.Provider value={clockEpoch}><CountDraws><Slideshow design={config.design!} paused={home} onIndex={onIndex} clock={clock}
    rotate={config.rotation ?? 0} part={config.part ?? null} /></CountDraws></ClockEpoch.Provider> : (
    <Slideshow design={blank} paused={home} clock={clock} rotate={config.rotation ?? 0} />
  );
  return (
    <>
      {/* never keyed by the clock: a new key throws the whole menu away and draws it again, a flash of black on a TV */}
      {calStyle ? <div style={calStyle}><div style={{ position: "relative", width: "100%", height: "100%" }}>{board}</div></div> : board}
      {banner && <div key={banner.id} className="identify" role="status">{banner.name}</div>}
      {home && <Home config={config} offline={offline} lastOk={lastOk.current} backRef={homeBack} autoUpdate={autoUpdate}
        onClose={() => { setHome(false); setAutoUpdate(0); }} onChosen={() => { setHome(false); poll(); }} />}
    </>
  );
}

/**
 * Answer "See the screen": the TV app (0.7+) takes a small picture of the screen; without one (a browser, an older
 * app, or no picture in time) the TV still says which slide of which menu it shows, and the dashboard draws that.
 */
function sendSnapshot(token: string, etag: string, now: { slide: number; slides: number; home: boolean; menu: boolean }) {
  const info = {
    menuId: etag.split(":")[0] || null, etag, slide: now.slide, slides: now.slides,
    state: now.home ? "home" : now.menu ? "menu" : "no-menu",
  };
  let sent = false;
  const send = (image: string | null) => {
    if (sent) return;
    sent = true;
    fetch("/api/device/snapshot", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...info, image: image && image.startsWith("data:image/jpeg;base64,") ? image : null }),
    }).catch(() => {});
  };
  const n = native();
  if (!n?.captureScreen) return send(null);
  (window as unknown as { boardlySnapshot?: (d: string | null) => void }).boardlySnapshot = (d) => send(d);
  setTimeout(() => send(null), CAPTURE_WAIT_MS);
  try { n.captureScreen(); } catch { send(null); }
}

interface Choice { id: string; name: string }

/** The code a phone's camera reads: black on white, with the empty border it needs. */
function Qr({ text }: { text: string }) {
  const rows = useMemo(() => (text ? qrCode(text) : null), [text]);
  const n = (rows?.length ?? 33) + 8;
  return (
    <svg className="qr" viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label="QR code to connect this TV" data-text={text}>
      <rect width={n} height={n} fill="#fff" />
      {rows && <path fill="#000" d={rows.flatMap((r, y) => r.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : ""))).join("")} />}
    </svg>
  );
}

function EnrollScreen({ onDone }: { onDone: () => void }) {
  const [digits, setDigits] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<{ locationName: string; options: Choice[] } | null>(null);
  const [pairCode, setPairCode] = useState("");
  const [site, setSite] = useState("");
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
        if (d.code) { setPairCode(d.code); setSite(d.site || ""); }
        else {
          const r2 = await fetch("/api/device/pair", {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ token: t, info: { ua: navigator.userAgent.slice(0, 200), w: screen.width, h: screen.height } }),
          });
          const d2 = await r2.json();
          if (stopped) return;
          if (d2.paired) return paired();
          setPairCode(d2.code || ""); setSite(d2.site || "");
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
          <p className="lead"><b>Scan with your phone&apos;s camera</b><br />and choose which TV this is</p>
          <Qr text={pairCode ? `${site || window.location.origin}/connect/${pairCode}` : ""} />
          <p className="hint">On a computer: open the store in Boardly, click <b>Connect a TV</b> and type</p>
          <div className="pair-code" aria-live="polite">{pairCode ? `${pairCode.slice(0, 3)} ${pairCode.slice(3)}` : "· · ·"}</div>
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
