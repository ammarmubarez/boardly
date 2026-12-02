"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Design } from "@/lib/design";
import { Slideshow } from "@/components/Slideshow";

const TOKEN_KEY = "boardly.token";
const CACHE_KEY = "boardly.config";
const POLL_MS = 30_000;

interface Config { screenName: string; locationName: string; etag: string; design: Design | null }

type State =
  | { kind: "loading" }
  | { kind: "enroll" }
  | { kind: "running"; config: Config; offline: boolean };

const ls = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} },
  del: (k: string) => { try { localStorage.removeItem(k); } catch {} },
};

export default function Player() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const etag = useRef<string>("");
  const cached = useRef<Config | null>(null);

  const poll = useCallback(async () => {
    const token = ls.get(TOKEN_KEY);
    if (!token) return setState({ kind: "enroll" });
    try {
      const res = await fetch(`/api/device/config?etag=${encodeURIComponent(etag.current)}`, {
        headers: { authorization: `Bearer ${token}` }, cache: "no-store",
      });
      if (res.status === 401) {
        // screen was removed in the dashboard -> forget this device
        ls.del(TOKEN_KEY); ls.del(CACHE_KEY); etag.current = ""; cached.current = null;
        return setState({ kind: "enroll" });
      }
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      if (data.unchanged && cached.current) {
        cached.current = { ...cached.current, screenName: data.screenName, locationName: data.locationName };
      } else {
        cached.current = { screenName: data.screenName, locationName: data.locationName, etag: data.etag, design: data.design };
        ls.set(CACHE_KEY, JSON.stringify(cached.current));
      }
      etag.current = data.etag;
      setState((prev) => {
        // keep the same object identity when nothing changed so the slideshow doesn't restart
        if (data.unchanged && prev.kind === "running" && !prev.offline) return prev;
        return { kind: "running", config: cached.current!, offline: false };
      });
    } catch {
      // network down: keep showing the last known menu
      if (cached.current) setState({ kind: "running", config: cached.current, offline: true });
    }
  }, []);

  useEffect(() => {
    const raw = ls.get(CACHE_KEY);
    if (raw) { try { cached.current = JSON.parse(raw); etag.current = cached.current?.etag ?? ""; } catch {} }
    poll();
    const t = setInterval(poll, POLL_MS);
    return () => clearInterval(t);
  }, [poll]);

  if (state.kind === "loading") return <div className="player-bg" />;
  if (state.kind === "enroll") return <EnrollScreen onDone={() => { etag.current = ""; cached.current = null; poll(); }} />;

  const { config } = state;
  if (!config.design || config.design.slides.length === 0) {
    return (
      <div className="player-bg center">
        <h1 style={{ fontSize: 56, margin: 0 }}>{config.locationName}</h1>
        <p style={{ fontSize: 32, opacity: 0.7 }}>{config.screenName} is connected. Assign a menu in the dashboard to start.</p>
      </div>
    );
  }
  return <Slideshow design={config.design} />;
}

function EnrollScreen({ onDone }: { onDone: () => void }) {
  const [digits, setDigits] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = useCallback(async () => {
    if (digits.length !== 8 || busy) return;
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/device/enroll", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: digits, info: { ua: navigator.userAgent.slice(0, 200), w: screen.width, h: screen.height } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not connect");
      ls.set(TOKEN_KEY, data.token);
      onDone();
    } catch (e: any) {
      setError(e.message || "Could not connect"); setDigits("");
    } finally { setBusy(false); }
  }, [digits, busy, onDone]);

  // physical remote / keyboard digits
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) setDigits((d) => (d.length < 8 ? d + e.key : d));
      else if (e.key === "Backspace") setDigits((d) => d.slice(0, -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pad = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "OK"];
  const shown = (digits + "________").slice(0, 8).split("");

  return (
    <div className="player-bg center">
      <div style={{ fontSize: 28, letterSpacing: 4, opacity: 0.6, marginBottom: 8 }}>BOARDLY</div>
      <h1 style={{ fontSize: 52, margin: "0 0 8px" }}>Connect this screen</h1>
      <p style={{ fontSize: 26, opacity: 0.7, margin: "0 0 28px" }}>Enter the 8-digit store code we gave you</p>
      <div style={{ display: "flex", gap: 10, marginBottom: 12 }} aria-live="polite">
        {shown.map((c, i) => (
          <div key={i} className="digit" style={{ borderColor: i === digits.length ? "#ffd166" : "#555" }}>{c === "_" ? "" : c}</div>
        ))}
      </div>
      <div style={{ height: 36, color: "#ff8a80", fontSize: 24 }}>{error}</div>
      <div className="keypad">
        {pad.map((k) => (
          <button
            key={k}
            autoFocus={k === "5"}
            className={k === "OK" ? "key ok" : "key"}
            disabled={busy || (k === "OK" && digits.length !== 8)}
            onClick={() => (k === "⌫" ? setDigits((d) => d.slice(0, -1)) : k === "OK" ? submit() : setDigits((d) => (d.length < 8 ? d + k : d)))}
          >
            {k}
          </button>
        ))}
      </div>
    </div>
  );
}
