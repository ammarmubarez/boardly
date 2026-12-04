"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { NativeStore } from "@/app/player/native";
import type { SimHost } from "@/app/player/sim";

/**
 * TV simulator. The real player (/player) runs in a frame drawn as a TV; this page plays the part of the Android TV
 * app around it (src/app/player/sim.ts installs the stand-in): storage per simulated TV, the app version and its
 * one-click update with Android's Install screen, the speech recogniser, the Back key (three presses on a page
 * without a Home screen open the server dialog, like the app), leaving with the Home button, and losing the internet.
 */

type Model = { id: string; name: string; android: string; viewport: string };
const MODELS: Model[] = [
  { id: "box4k", name: "onn. 4K Streaming Box", android: "12", viewport: "960x540" },
  { id: "pro", name: "onn. 4K Pro Streaming Device", android: "14", viewport: "960x540" },
  { id: "stick", name: "onn. Full HD Streaming Stick", android: "12", viewport: "960x540" },
];
const VIEWPORTS: { id: string; label: string }[] = [
  { id: "960x540", label: "960 × 540 (what most Android TV boxes report)" },
  { id: "1280x720", label: "1280 × 720" },
  { id: "1920x1080", label: "1920 × 1080" },
];

interface Device { id: string; name: string; model: string; viewport: string; appCode: number; appName: string; online: boolean; power: boolean }
type Latest = { versionCode: number; versionName: string };
type Store = { id: string; name: string; enroll_code: string; franchise: string };

const DEVICES_KEY = "boardly.sim.devices";
const newId = () => Math.random().toString(36).slice(2, 10);
const storeKey = (id: string, k: string) => `boardly.sim.${id}.${k}`;
const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };
const safeDel = (k: string) => { try { localStorage.removeItem(k); } catch {} };
const appName = (code: number, latest: Latest) => (code === latest.versionCode ? latest.versionName : `0.${code}.0`);

/** What Android shows on top of the app (or instead of it). */
type Overlay =
  | { kind: "boot" }
  | { kind: "launcher"; focus: number; dialog?: "downloader" }
  | { kind: "otherApp" }
  | { kind: "install"; focus: 0 | 1; from: "app" | "downloader" }
  | { kind: "download"; pct: number; from: "app" | "downloader" }
  | { kind: "server"; }
  | { kind: "voice"; text: string; listening: boolean }
  | { kind: "assistant" };

type Key = "up" | "down" | "left" | "right" | "ok" | "back" | "home";
const DOM_KEY: Record<"up" | "down" | "left" | "right" | "ok", string> = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", ok: "Enter" };
const LAUNCHER_TILES = ["Boardly", "Downloader", "Settings"] as const;

export function Simulator({ stores, latest, showFranchise }: { stores: Store[]; latest: Latest; showFranchise: boolean }) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [current, setCurrent] = useState("");
  const [boot, setBoot] = useState(0); // remounts the player (power cycle, app (re)installed, reset)
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [toast, setToast] = useState("");
  const [osd, setOsd] = useState<string>("");
  const [typing, setTyping] = useState<{ value: string } | null>(null);
  const [box, setBox] = useState({ w: 800, h: 450 });
  const [full, setFull] = useState<"" | "real" | "window">(""); // the browser's full screen, or filling the window where that isn't allowed
  const [remoteShown, setRemoteShown] = useState(true);
  const stage = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const backPresses = useRef<number[]>([]);
  const volume = useRef(12);

  // ---------- simulated TVs, kept in this browser ----------
  useEffect(() => {
    let list: Device[] = [];
    try { list = JSON.parse(safeGet(DEVICES_KEY) || "[]"); } catch {}
    if (!Array.isArray(list) || !list.length) list = [{ id: newId(), name: "Simulated TV 1", model: "box4k", viewport: "960x540", appCode: latest.versionCode, appName: latest.versionName, online: true, power: true }];
    setDevices(list);
    setCurrent((c) => c || list[0].id);
  }, [latest]);
  useEffect(() => { if (devices.length) safeSet(DEVICES_KEY, JSON.stringify(devices)); }, [devices]);
  const dev = devices.find((d) => d.id === current) ?? null;
  const devRef = useRef<Device | null>(null);
  devRef.current = dev;
  const patch = useCallback((p: Partial<Device>) => setDevices((ds) => ds.map((d) => (d.id === devRef.current?.id ? { ...d, ...p } : d))), []);
  const model = MODELS.find((m) => m.id === dev?.model) ?? MODELS[0];
  const [vw, vh] = (dev?.viewport ?? "960x540").split("x").map(Number);

  const flash = useCallback((m: string) => { setToast(m); window.setTimeout(() => setToast((t) => (t === m ? "" : t)), 3500); }, []);
  const win = () => frame.current?.contentWindow as (Window & typeof globalThis & Record<string, any>) | null | undefined;

  // ---------- the stand-in for the Android app (window.BoardlyNative in the frame) ----------
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;
  const host: SimHost = {
    online: (id) => devicesRef.current.find((d) => d.id === id)?.online !== false,
    userAgent: (id) => {
      const d = devicesRef.current.find((x) => x.id === id);
      const m = MODELS.find((x) => x.id === d?.model) ?? MODELS[0];
      return `Mozilla/5.0 (Linux; Android ${m.android}; ${m.name} Build/SIM; wv) BoardlySim AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36`;
    },
    native: (id) => {
      const d = devicesRef.current.find((x) => x.id === id);
      if (!d) return null;
      const m = MODELS.find((x) => x.id === d.model) ?? MODELS[0];
      const bridge: NativeStore & { isolated: true } = {
        isolated: true,
        get: (k) => safeGet(storeKey(id, k)),
        set: (k, v) => safeSet(storeKey(id, k), v),
        remove: (k) => safeDel(storeKey(id, k)),
        setServer: (url) => flashRef.current(`The TV app would move to ${url}`),
      };
      if (d.appCode >= 4) Object.assign(bridge, {
        appInfo: () => JSON.stringify({ versionCode: d.appCode, versionName: d.appName, model: m.name, manufacturer: "onn", android: m.android, needsPowerCut: false }),
        changeServer: () => setOverlay({ kind: "server" }),
        powerCutSetting: () => flashRef.current("Android's “Display over other apps” page would open (onn boxes don't need it)"),
        installUpdate: () => startDownload("app"),
      });
      if (d.appCode >= 5) Object.assign(bridge, {
        listen: () => setOverlay({ kind: "voice", text: "", listening: true }),
        canListen: () => true,
      });
      return bridge;
    },
  };
  const devicesRef = useRef(devices);
  devicesRef.current = devices;
  const flashRef = useRef(flash);
  flashRef.current = flash;
  if (typeof window !== "undefined") (window as unknown as { __boardlySim?: SimHost }).__boardlySim = host;

  const status = (s: { state: string; message: string; pct?: number }) => { try { win()?.boardlyUpdateStatus?.(s); } catch {} };

  // ---------- one-click update and the Downloader app: download, Android's Install screen, reinstall ----------
  const timer = useRef<number>(0);
  function startDownload(from: "app" | "downloader") {
    window.clearInterval(timer.current);
    let pct = 0;
    setOverlay(from === "downloader" ? { kind: "download", pct: 0, from } : null);
    timer.current = window.setInterval(() => {
      pct = Math.min(100, pct + 9);
      if (!devRef.current?.online) {
        window.clearInterval(timer.current);
        if (from === "app") status({ state: "error", message: "Couldn't download the update. Check the TV's internet and try again." });
        else { setOverlay({ kind: "launcher", focus: 1 }); flashRef.current("Downloader: the download failed (no internet)"); }
        return;
      }
      if (from === "app") status({ state: "downloading", message: "Downloading…", pct });
      else setOverlay({ kind: "download", pct, from });
      if (pct >= 100) {
        window.clearInterval(timer.current);
        if (from === "app") status({ state: "confirm", message: "Android is asking to install it — press OK on the remote." });
        setOverlay({ kind: "install", focus: 1, from });
      }
    }, 220);
  }
  function finishInstall(ok: boolean, from: "app" | "downloader") {
    if (!ok) {
      setOverlay(from === "downloader" ? { kind: "launcher", focus: 1 } : null);
      if (from === "app") status({ state: "error", message: "The update was cancelled." });
      return;
    }
    const wasOpen = from === "app";
    patch({ appCode: latest.versionCode, appName: latest.versionName });
    // Android replaces the app: the old one closes; the updated app opens again (as Boardly's updater does)
    // installing replaces the app, so the old one stops (behind the launcher, too) and starts afresh
    setBoot((b) => b + 1);
    setOverlay(wasOpen ? { kind: "boot" } : { kind: "launcher", focus: 0 });
    if (wasOpen) window.setTimeout(() => setOverlay((o) => (o?.kind === "boot" ? null : o)), 1200);
    flash(`Boardly ${latest.versionName} installed. The TV stays connected and keeps its menu.`);
  }

  // ---------- power, and switching between simulated TVs ----------
  useEffect(() => {
    setOverlay(dev?.power ? { kind: "boot" } : null);
    setTyping(null);
    const t = window.setTimeout(() => setOverlay((o) => (o?.kind === "boot" ? null : o)), 1200);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, dev?.power]);

  // ---------- fit the TV picture to the page (or to the whole screen) ----------
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [!!dev]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- full screen ----------
  useEffect(() => {
    const onChange = () => setFull((f) => (document.fullscreenElement ? "real" : f === "real" ? "" : f));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFull = useCallback(() => {
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
    if (fullRef.current === "window") { setFull(""); return; }
    const el = stage.current;
    if (el?.requestFullscreen) el.requestFullscreen({ navigationUI: "hide" }).catch(() => setFull("window"));
    else setFull("window"); // e.g. iPhone: fill the browser window instead
  }, []);
  const fullRef = useRef(full);
  fullRef.current = full;

  // ---------- the on-screen keyboard: shown while a text box on the TV has focus ----------
  useEffect(() => {
    const t = window.setInterval(() => {
      const el = win()?.document?.activeElement as HTMLInputElement | null | undefined;
      const isText = !!el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(button|checkbox|radio|submit)$/i.test(el.type)));
      const mine = document.activeElement?.id === "sim-kb"; // don't overwrite what's being typed
      setTyping((cur) => (!isText ? null : mine && cur ? cur : cur?.value === el!.value ? cur : { value: el!.value }));
    }, 400);
    return () => window.clearInterval(t);
  }, []);
  const typeInto = (value: string) => {
    const w = win();
    const el = w?.document?.activeElement as HTMLInputElement | null | undefined;
    if (!w || !el) return;
    const proto = el.tagName === "TEXTAREA" ? w.HTMLTextAreaElement.prototype : w.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
    el.dispatchEvent(new w.Event("input", { bubbles: true }));
    setTyping({ value });
  };

  // ---------- the remote ----------
  const appVisible = !!dev?.power && !overlay;
  function sendToApp(k: "up" | "down" | "left" | "right" | "ok") {
    const w = win();
    if (!w) return;
    try { w.focus(); } catch {}
    const doc = w.document;
    const target = (doc.activeElement as HTMLElement | null) ?? doc.body;
    const init = { key: DOM_KEY[k], code: DOM_KEY[k], bubbles: true, cancelable: true };
    const down = new w.KeyboardEvent("keydown", init);
    target.dispatchEvent(down);
    target.dispatchEvent(new w.KeyboardEvent("keyup", init));
    // Android's WebView moves the focus itself when the page doesn't (e.g. the code-entry keypad)
    if (k !== "ok" && !down.defaultPrevented) spatialNav(doc, target, k);
    // the TV's OK activates the focused button, as a real key press would
    if (k === "ok" && !down.defaultPrevented && target !== doc.body && target.matches("button, a[href], [role=button], input[type=checkbox], input[type=radio], summary")) target.click();
  }
  function appBack() {
    // like the app: ask the page (window.boardlyBack); a page without a Home screen counts presses instead
    let result = "none";
    try { const fn = win()?.boardlyBack; if (typeof fn === "function") result = String(fn()); } catch {}
    if (!result.includes("none")) { backPresses.current = []; return; }
    const now = Date.now();
    backPresses.current = [...backPresses.current.filter((t) => now - t <= 2000), now];
    if (backPresses.current.length >= 3) { backPresses.current = []; setOverlay({ kind: "server" }); }
  }

  function press(k: Key) {
    if (!dev?.power) return;
    const o = overlay;
    if (o?.kind === "boot" || o?.kind === "download") return;
    if (o?.kind === "install") {
      if (k === "left" || k === "right") setOverlay({ ...o, focus: k === "left" ? 0 : 1 });
      else if (k === "ok") finishInstall(o.focus === 1, o.from);
      else if (k === "back") finishInstall(false, o.from);
      else if (k === "home") { finishInstall(false, o.from); setOverlay({ kind: "launcher", focus: 0 }); }
      return;
    }
    if (o?.kind === "server" || o?.kind === "assistant") { if (k === "ok" || k === "back") setOverlay(null); else if (k === "home") setOverlay({ kind: "launcher", focus: 0 }); return; }
    if (o?.kind === "voice") {
      if (k === "back") { setOverlay(null); speech({ error: "Didn't catch that. Choose Speak to try again." }); }
      else if (k === "ok") { setOverlay(null); speech(o.text.trim() ? { text: o.text.trim() } : { error: "Didn't catch that. Choose Speak to try again." }); }
      return;
    }
    if (o?.kind === "otherApp") { if (k === "home" || k === "back") setOverlay({ kind: "launcher", focus: 0 }); return; }
    if (o?.kind === "launcher") {
      if (o.dialog === "downloader") {
        if (k === "ok") startDownload("downloader");
        else if (k === "back" || k === "home") setOverlay({ kind: "launcher", focus: 1 });
        return;
      }
      if (k === "left") setOverlay({ ...o, focus: Math.max(0, o.focus - 1) });
      else if (k === "right") setOverlay({ ...o, focus: Math.min(LAUNCHER_TILES.length - 1, o.focus + 1) });
      else if (k === "ok") {
        const tile = LAUNCHER_TILES[o.focus];
        if (tile === "Boardly") setOverlay(null); // back to the app, as it was (Android resumes it)
        else if (tile === "Downloader") setOverlay({ ...o, dialog: "downloader" });
        else flash("Google TV settings would open here (not part of Boardly).");
      }
      return;
    }
    if (k === "home") { setOverlay({ kind: "launcher", focus: 0 }); return; }
    if (k === "back") { appBack(); return; }
    sendToApp(k);
  }
  const pressRef = useRef(press);
  pressRef.current = press;

  function speech(r: { text?: string; error?: string }) {
    try { win()?.boardlySpeech?.(r); } catch {}
  }

  // the computer's keyboard works the remote too (when you're not typing in a box on this page)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.key === "f" || e.key === "F") { e.preventDefault(); toggleFull(); return; }
      if (e.key === "Escape" && fullRef.current === "window") { e.preventDefault(); setFull(""); return; }
      const k = ({ ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", Enter: "ok", Escape: "back", Backspace: "back", h: "home", H: "home" } as Record<string, Key>)[e.key];
      if (!k) return;
      e.preventDefault();
      pressRef.current(k);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const volumeOsd = (d: number) => {
    volume.current = d === 0 ? (volume.current ? 0 : 12) : Math.max(0, Math.min(100, volume.current + d));
    setOsd(volume.current ? `Volume ${volume.current}` : "Muted");
    window.setTimeout(() => setOsd(""), 1500);
  };

  // ---------- simulated TVs: add, reset, remove ----------
  const addDevice = () => {
    const d: Device = { id: newId(), name: `Simulated TV ${devices.length + 1}`, model: "box4k", viewport: "960x540", appCode: latest.versionCode, appName: latest.versionName, online: true, power: true };
    setDevices((ds) => [...ds, d]);
    setCurrent(d.id);
  };
  const forget = (id: string) => {
    try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k?.startsWith(`boardly.sim.${id}.`)) localStorage.removeItem(k); } } catch {}
  };
  const reset = () => {
    if (!dev || !confirm(`Reset “${dev.name}”? It forgets its store, as if Boardly were reinstalled. The screen stays on the dashboard until you delete it there.`)) return;
    forget(dev.id);
    setBoot((b) => b + 1);
    setOverlay({ kind: "boot" });
    window.setTimeout(() => setOverlay((o) => (o?.kind === "boot" ? null : o)), 1200);
  };
  const remove = () => {
    if (!dev || devices.length < 2) return;
    if (!confirm(`Remove “${dev.name}” from the simulator? Delete its screen on the store's page too.`)) return;
    forget(dev.id);
    const rest = devices.filter((d) => d.id !== dev.id);
    setDevices(rest);
    setCurrent(rest[0].id);
  };
  const typeCode = (code: string) => {
    if (!dev?.power) { flash("Turn the TV on first (Power on the remote)."); return; }
    setOverlay(null);
    const w = win();
    if (!w) return;
    try { w.focus(); } catch {}
    for (const ch of code) {
      const init = { key: ch, code: `Digit${ch}`, bubbles: true, cancelable: true };
      w.document.dispatchEvent(new w.KeyboardEvent("keydown", init));
      w.document.dispatchEvent(new w.KeyboardEvent("keyup", init));
    }
    // then the keypad's OK, as staff would choose it
    window.setTimeout(() => {
      const ok = w.document.querySelector<HTMLButtonElement>(".keypad .key.ok");
      if (ok && !ok.disabled) { ok.focus(); ok.click(); }
    }, 150);
    flash(`Entered ${code} on the TV. If it asks which screen this is, choose one and press OK.`);
  };

  if (!dev) return <div className="sim" />;
  // the picture: the page's width, or as big as fits the screen in full screen
  const width = full ? Math.max(100, Math.min(box.w, box.h * vw / vh)) : Math.max(100, box.w - 24);
  const scale = width / vw;
  const paired = !!safeGet(storeKey(dev.id, "boardly.token"));
  const voiceSupported = typeof window !== "undefined" && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  return (
    <div className="sim">
      <div className="sim-tabs" role="tablist" aria-label="Simulated TVs">
        {devices.map((d) => (
          <button key={d.id} role="tab" aria-selected={d.id === current} className={`sim-tab${d.id === current ? " on" : ""}`} onClick={() => setCurrent(d.id)}>
            <span className={`sim-dot ${d.power ? (d.online ? "on" : "warn") : "off"}`} aria-hidden />{d.name}
          </button>
        ))}
        <button className="sim-tab sim-add" onClick={addDevice}>+ Add a TV</button>
        <button className="secondary sm sim-full-btn" onClick={toggleFull} title="Full screen (F)">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
          Full screen
        </button>
      </div>

      <div className={`sim-stage${full ? " sim-full" : ""}${full && !remoteShown ? " sim-noremote" : ""}`} ref={stage}>
        {full && (
          <div className="sim-full-bar">
            <button onClick={() => setRemoteShown((r) => !r)}>{remoteShown ? "Hide remote" : "Show remote"}</button>
            <button onClick={toggleFull}>Exit full screen{full === "real" ? " (Esc)" : ""}</button>
          </div>
        )}
        <div className="sim-tv-wrap" ref={wrap}>
          <div className="sim-tv">
            <div className="sim-screen" ref={screen} style={{ width: full ? width : undefined, height: width * vh / vw }} onClick={() => { try { win()?.focus(); } catch {} }}>
              {dev.power && (
                <iframe key={`${dev.id}-${boot}`} ref={frame} title={`${dev.name} (simulated TV)`} src={`/player?sim=${dev.id}`}
                  style={{ width: vw, height: vh, transform: `scale(${scale})`, visibility: overlay && overlay.kind !== "voice" && overlay.kind !== "install" && overlay.kind !== "server" && overlay.kind !== "assistant" ? "hidden" : "visible" }} />
              )}
              {!dev.power && <div className="sim-off" />}
              {dev.power && overlay && <TvOverlay o={overlay} host={typeof window !== "undefined" ? window.location.host : ""} latest={latest}
                onVoiceText={(text) => setOverlay((cur) => (cur?.kind === "voice" ? { ...cur, text } : cur))}
                onVoiceDone={() => pressRef.current("ok")} voiceSupported={voiceSupported} />}
              {osd && dev.power && <div className="sim-osd">{osd}</div>}
              {toast && dev.power && <div className="sim-toast" role="status">{toast}</div>}
            </div>
            <div className="sim-brand-strip"><span className={`sim-led ${dev.power ? "on" : ""}`} aria-hidden /></div>
          </div>
          <div className="sim-stand" aria-hidden />

          <div className="sim-status">
            <span className={`pill ${dev.power ? (dev.online ? "on" : "warn") : "off"}`}>{dev.power ? (dev.online ? "On · internet" : "On · no internet") : "Off"}</span>
            <span>{model.name}</span><span>·</span><span>Boardly app {dev.appName}</span><span>·</span><span>{vw} × {vh}</span>
            <span>·</span><span>{paired ? "Paired to a store" : "Not paired yet"}</span>
          </div>

          {typing && appVisible && (
            <div className="sim-keyboard">
              <label htmlFor="sim-kb">On-screen keyboard</label>
              <input id="sim-kb" value={typing.value} placeholder="Type here to type on the TV"
                onChange={(e) => typeInto(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const w = win(); const el = w?.document.activeElement; if (w && el) el.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); } }} />
              <span className="hint">Enter sends, like the keyboard's Done key.</span>
            </div>
          )}
        </div>

        {(!full || remoteShown) && <Remote zoom={full ? Math.min(1, (box.h - 24) / 600) : 1} press={(k) => press(k)} power={() => patch({ power: !dev.power })}
          mic={() => { if (dev.power) setOverlay({ kind: "assistant" }); }}
          settings={() => dev.power && flash("Google TV settings would open here (not part of Boardly).")}
          volume={volumeOsd}
          app={() => { if (dev.power) setOverlay({ kind: "otherApp" }); }} />}
      </div>

      <div className="sim-panels">
        <section className="card sim-card">
          <h2>This TV</h2>
          <div className="sim-grid">
            <label>Name<input value={dev.name} onChange={(e) => patch({ name: e.target.value.slice(0, 40) })} /></label>
            <label>Device
              <select value={dev.model} onChange={(e) => { patch({ model: e.target.value }); setBoot((b) => b + 1); }}>
                {MODELS.map((m) => <option key={m.id} value={m.id}>{m.name} (Android {m.android})</option>)}
              </select>
            </label>
            <label>Screen the app sees
              <select value={dev.viewport} onChange={(e) => { patch({ viewport: e.target.value }); setBoot((b) => b + 1); }}>
                {VIEWPORTS.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>
            </label>
            <label>Boardly TV app installed
              <select value={dev.appCode} onChange={(e) => { const c = Number(e.target.value); patch({ appCode: c, appName: appName(c, latest) }); setBoot((b) => b + 1); }}>
                {Array.from(new Set([3, 4, 5, latest.versionCode])).filter((c) => c <= latest.versionCode).sort().map((c) => (
                  <option key={c} value={c}>{appName(c, latest)}{c === latest.versionCode ? " (newest)" : c === 3 ? " (can't update itself)" : ""}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="sim-actions">
            <button className="secondary" onClick={() => { patch({ online: !dev.online }); flash(dev.online ? "Internet off: the TV keeps showing its last menu." : "Internet back on."); }}>
              {dev.online ? "Turn off the internet" : "Turn the internet back on"}
            </button>
            <button className="secondary" onClick={() => patch({ power: !dev.power })}>{dev.power ? "Unplug" : "Plug in"}</button>
            <button className="secondary" onClick={reset}>Reset (forget the store)</button>
            {devices.length > 1 && <button className="secondary danger" onClick={remove}>Remove this TV</button>}
          </div>
          <p className="hint">Changing the device, screen or app version restarts the app, as reinstalling would. A simulated TV keeps its pairing in this
            browser only; on the dashboard its screen is marked <b>Simulated</b> and is left out of Analytics and outages.</p>
        </section>

        <section className="card sim-card">
          <h2>Pair with a store</h2>
          <p className="hint">On a new TV, Boardly shows the code-entry screen. Choose a store to type its code with the remote, or connect it from the
            store&apos;s page with the code on the TV, as you would with a real one.</p>
          {stores.length ? (
            <ul className="sim-stores">
              {stores.map((s) => (
                <li key={s.id}>
                  <div><b>{s.name}</b>{showFranchise && <span className="muted"> · {s.franchise}</span>}<div className="muted mono">{s.enroll_code}</div></div>
                  <button className="secondary sm" onClick={() => typeCode(s.enroll_code)}>Type code on the TV</button>
                </li>
              ))}
            </ul>
          ) : <p className="muted">No stores yet.</p>}
        </section>

        <section className="card sim-card">
          <h2>Remote and keys</h2>
          <ul className="sim-keys">
            <li><b>Arrows</b> move, <b>OK</b> (Enter) chooses.</li>
            <li><b>Back</b> (Esc) opens and closes Boardly&apos;s Home screen. Three quick presses on the code screen open the server box, like the app.</li>
            <li><b>Home</b> (H) leaves Boardly for the Google TV home; choose Boardly there to come back. <b>Downloader</b> installs the newest app, as staff do on a TV with 0.3.</li>
            <li><b>Mic</b> opens Google&apos;s assistant, outside Boardly. To talk to Boardly&apos;s AI, open the Editor and choose <b>Speak</b>{voiceSupported ? " (your computer's microphone works there)" : ""}.</li>
            <li><b>Full screen</b> (F) shows the TV as big as your screen; the remote and keyboard keep working. In full screen, use Backspace for Back (Esc leaves full screen).</li>
            <li>Click the TV picture to use the keyboard straight on the TV.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}

/** What Android's WebView does with the arrow keys on a page that doesn't handle them: focus the nearest control that way. */
function spatialNav(doc: Document, from: HTMLElement, k: "up" | "down" | "left" | "right") {
  const all = Array.from(doc.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]:not([tabindex='-1'])"))
    .filter((el) => !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden");
  if (!all.length) return;
  if (from === doc.body || !all.includes(from)) { all[0].focus(); return; }
  const a = from.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best: HTMLElement | null = null, bestScore = Infinity;
  for (const el of all) {
    if (el === from) continue;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const dx = x - ax, dy = y - ay;
    const along = k === "up" ? -dy : k === "down" ? dy : k === "left" ? -dx : dx;
    const across = k === "up" || k === "down" ? Math.abs(dx) : Math.abs(dy);
    if (along <= 1) continue;
    const score = along + across * 2;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  best?.focus();
}

function TvOverlay({ o, host, latest, onVoiceText, onVoiceDone, voiceSupported }: {
  o: Overlay; host: string; latest: Latest; onVoiceText: (t: string) => void; onVoiceDone: () => void; voiceSupported: boolean;
}) {
  const rec = useRef<any>(null);
  useEffect(() => {
    if (o.kind !== "voice" || !voiceSupported) return;
    const R = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    try {
      const r = new R();
      r.lang = navigator.language || "en-US";
      r.interimResults = true;
      r.onresult = (e: any) => {
        const text = Array.from(e.results as ArrayLike<any>).map((x: any) => x[0]?.transcript ?? "").join(" ");
        onVoiceText(text);
        if (e.results[e.results.length - 1]?.isFinal) window.setTimeout(onVoiceDone, 300);
      };
      r.start();
      rec.current = r;
    } catch {}
    return () => { try { rec.current?.abort(); } catch {} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.kind]);

  switch (o.kind) {
    case "boot":
      return <div className="sim-ov sim-boot"><div className="sim-spinner" aria-hidden /><p>Starting…</p></div>;
    case "launcher":
      return (
        <div className="sim-ov sim-launcher">
          <p className="sim-l-title">Your apps</p>
          <div className="sim-l-row">
            {LAUNCHER_TILES.map((t, i) => (
              <div key={t} className={`sim-l-tile${o.focus === i ? " focus" : ""}`}><span className="sim-l-icon" aria-hidden>{t === "Boardly" ? "B" : t === "Downloader" ? "↓" : "⚙"}</span>{t}</div>
            ))}
          </div>
          <p className="sim-l-hint">Google TV home (simulated): ◀ ▶ to choose, OK to open</p>
          {o.dialog === "downloader" && (
            <div className="sim-dialog">
              <p className="sim-d-title">Downloader</p>
              <p>Enter a URL or search term</p>
              <div className="sim-d-field">{host}/tv</div>
              <p className="sim-d-small">OK: Go — downloads Boardly {latest.versionName}. Back: cancel.</p>
            </div>
          )}
        </div>
      );
    case "otherApp":
      return <div className="sim-ov sim-other"><p>Another app is open.</p><p className="sim-d-small">Boardly keeps running behind it. Press Home, then choose Boardly.</p></div>;
    case "download":
      return (
        <div className="sim-ov sim-launcher">
          <div className="sim-dialog"><p className="sim-d-title">Downloader</p><p>Downloading boardly.apk… {o.pct}%</p><div className="sim-bar"><i style={{ width: `${o.pct}%` }} /></div></div>
        </div>
      );
    case "install":
      return (
        <div className="sim-ov sim-dim">
          <div className="sim-dialog sim-android">
            <p className="sim-d-title">Boardly</p>
            <p>Do you want to install an update to this existing app? Your existing data will not be lost.</p>
            <div className="sim-d-btns">
              <span className={o.focus === 0 ? "focus" : ""}>Cancel</span>
              <span className={o.focus === 1 ? "focus" : ""}>Install</span>
            </div>
          </div>
        </div>
      );
    case "server":
      return (
        <div className="sim-ov sim-dim">
          <div className="sim-dialog sim-android">
            <p className="sim-d-title">Boardly server</p>
            <p>This TV gets its menus from:</p>
            <div className="sim-d-field">{host}</div>
            <p className="sim-d-small">On a real TV you can type another address here. OK or Back closes it.</p>
          </div>
        </div>
      );
    case "voice":
      return (
        <div className="sim-ov sim-voice">
          <div className="sim-v-bar">
            <span className={`sim-v-mic${o.listening ? " live" : ""}`} aria-hidden>🎤</span>
            <div>
              <p className="sim-d-title">What should change on the menu?</p>
              <input autoFocus value={o.text} placeholder={voiceSupported ? "Listening… speak, or type here" : "Type what you'd say"}
                onChange={(e) => onVoiceText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); onVoiceDone(); } }} />
              <p className="sim-d-small">Android&apos;s speech screen (simulated). Enter or OK sends it; Back cancels.</p>
            </div>
          </div>
        </div>
      );
    case "assistant":
      return (
        <div className="sim-ov sim-voice">
          <div className="sim-v-bar"><span className="sim-v-mic" aria-hidden>🎤</span>
            <div><p className="sim-d-title">Google Assistant</p><p className="sim-d-small">The remote&apos;s mic button opens Google&apos;s assistant over Boardly — it can&apos;t change menus.
              To talk to Boardly&apos;s AI, open the Editor and choose Speak. Back closes this.</p></div>
          </div>
        </div>
      );
  }
}

/** An onn-style Google TV remote. Buttons keep the keyboard focus where it was (onMouseDown preventDefault). */
function Remote({ zoom = 1, press, power, mic, settings, volume, app }: {
  zoom?: number; press: (k: Key) => void; power: () => void; mic: () => void; settings: () => void; volume: (d: number) => void; app: () => void;
}) {
  const hold = (e: React.MouseEvent) => e.preventDefault();
  const btn = (k: Key, label: string, children: React.ReactNode, className = "") => (
    <button type="button" className={`rm-btn ${className}`} aria-label={label} title={label} onMouseDown={hold} onClick={() => press(k)}>{children}</button>
  );
  const icon = (d: string) => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
  return (
    <div className="remote" aria-label="Remote control" style={zoom < 1 ? { zoom } : undefined}>
      <div className="rm-row rm-top">
        <button type="button" className="rm-btn rm-power" aria-label="Power" title="Power" onMouseDown={hold} onClick={power}>{icon("M12 3v8M6.3 7.3a8 8 0 1 0 11.4 0")}</button>
        <button type="button" className="rm-btn" aria-label="Settings" title="Settings" onMouseDown={hold} onClick={settings}>{icon("M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.8-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.8H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 2.8-1.2V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.8 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.8H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z")}</button>
      </div>
      <div className="rm-row"><button type="button" className="rm-btn rm-mic" aria-label="Microphone (Google Assistant)" title="Microphone" onMouseDown={hold} onClick={mic}>{icon("M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3")}</button></div>
      <div className="rm-dpad">
        {btn("up", "Up", "▲", "rm-up")}
        {btn("left", "Left", "◀", "rm-left")}
        {btn("ok", "OK", "OK", "rm-ok")}
        {btn("right", "Right", "▶", "rm-right")}
        {btn("down", "Down", "▼", "rm-down")}
      </div>
      <div className="rm-row rm-three">
        {btn("back", "Back", icon("M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3"))}
        {btn("home", "Home", icon("M3 11 12 3l9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"))}
        <button type="button" className="rm-btn" aria-label="Live TV" title="Live TV" onMouseDown={hold} onClick={app}>{icon("M3 7h18v12H3zM8 3l4 4 4-4")}</button>
      </div>
      <div className="rm-row rm-vol">
        <div className="rm-rocker">
          <button type="button" className="rm-btn" aria-label="Volume up" title="Volume up" onMouseDown={hold} onClick={() => volume(4)}>+</button>
          <button type="button" className="rm-btn" aria-label="Volume down" title="Volume down" onMouseDown={hold} onClick={() => volume(-4)}>–</button>
        </div>
        <button type="button" className="rm-btn" aria-label="Mute" title="Mute" onMouseDown={hold} onClick={() => volume(0)}>{icon("M11 5 6 9H2v6h4l5 4zM23 9l-6 6M17 9l6 6")}</button>
      </div>
      <div className="rm-apps">
        {[0, 1, 2, 3].map((i) => <button key={i} type="button" className="rm-app" aria-label="Streaming app shortcut" title="Streaming app shortcut" onMouseDown={hold} onClick={app}>App</button>)}
      </div>
      <p className="rm-brand">onn-style remote</p>
    </div>
  );
}
