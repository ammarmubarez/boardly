"use client";
/**
 * Phone-only TV onboarding (no computer, no Downloader app):
 *  1. Instant TV Mode (iPhone & Android, any Smart TV browser): generates a 30-min Setup Pass (/go/CODE)
 *     that can be pasted via Google TV / Fire TV / SmartThings phone remote apps or typed on host/go.
 *  2. Android Phone Setup App (zero-Downloader native APK install): links the Android companion app
 *     (com.boardly.setup) via 1-tap deep-link so the phone itself scans Wi-Fi and installs boardly-player.apk.
 *  3. In-App Camera QR Scanner: scans a TV's QR code directly inside Boardly's mobile web app.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { Field } from "./ui";

type Tab = "instant" | "android" | "scan";

interface PassResult {
  code: string;
  path: string;
  expiresInMin: number;
  screenName: string;
  locationName: string;
}

export function PhoneConnect({
  locationId,
  screens,
  menus,
  onConnected,
  onUseHelper,
  onBack,
}: {
  locationId: string;
  screens: { id: string; name: string; claimed: boolean }[];
  menus: { id: string; name: string }[];
  onConnected: (screenName: string) => void;
  onUseHelper: () => void;
  onBack: () => void;
}) {
  const isAndroid = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
  const [tab, setTab] = useState<Tab>(isAndroid ? "android" : "instant");
  const [origin, setOrigin] = useState("");
  useEffect(() => { setOrigin(window.location.origin); }, []);

  return (
    <div>
      <div className="seg" role="tablist" aria-label="Phone onboarding methods" style={{ marginBottom: 14, width: "100%", display: "grid", gridTemplateColumns: "1fr 1fr 1fr" }}>
        <button type="button" role="tab" aria-selected={tab === "instant"} className={tab === "instant" ? "on" : ""} onClick={() => setTab("instant")}>
          Instant TV
        </button>
        <button type="button" role="tab" aria-selected={tab === "android"} className={tab === "android" ? "on" : ""} onClick={() => setTab("android")}>
          Android Push
        </button>
        <button type="button" role="tab" aria-selected={tab === "scan"} className={tab === "scan" ? "on" : ""} onClick={() => setTab("scan")}>
          Scan QR
        </button>
      </div>

      {tab === "instant" && (
        <InstantPassTab locationId={locationId} screens={screens} menus={menus} origin={origin} onBack={onBack} />
      )}
      {tab === "android" && (
        <AndroidPhoneHelperTab locationId={locationId} origin={origin} onReady={onUseHelper} onBack={onBack} />
      )}
      {tab === "scan" && (
        <QrScannerTab locationId={locationId} screens={screens} menus={menus} onConnected={onConnected} onBack={onBack} />
      )}
    </div>
  );
}

function InstantPassTab({
  locationId,
  screens,
  menus,
  origin,
  onBack,
}: {
  locationId: string;
  screens: { id: string; name: string; claimed: boolean }[];
  menus: { id: string; name: string }[];
  origin: string;
  onBack: () => void;
}) {
  const [screenId, setScreenId] = useState(screens.find((s) => !s.claimed)?.id ?? "new");
  const [name, setName] = useState("");
  const [menuId, setMenuId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pass, setPass] = useState<PassResult | null>(null);
  const [copied, setCopied] = useState(false);

  const generate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const r = await api<PassResult>("POST", `/api/locations/${locationId}/setup-pass`, {
        screenId,
        name: screenId === "new" ? name : undefined,
        menuId: screenId === "new" && menuId ? menuId : undefined,
      });
      setPass(r);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create setup pass.");
    } finally {
      setBusy(false);
    }
  };

  if (pass) {
    const fullUrl = `${origin}${pass.path}`;
    const host = origin.replace(/^https?:\/\//, "");
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(fullUrl);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch { /* clipboard unavailable */ }
    };
    const share = async () => {
      try {
        if (navigator.share) await navigator.share({ title: `Boardly TV · ${pass.screenName}`, url: fullUrl });
      } catch { /* cancelled */ }
    };

    return (
      <div>
        <p className="dialog-lead">
          Setup pass ready for <b>{pass.screenName}</b> (works once, valid {pass.expiresInMin} min). No computer or Downloader needed:
        </p>
        <div style={{
          textAlign: "center", padding: "16px 12px", borderRadius: 12,
          background: "var(--surface-2, rgba(127,127,127,0.08))", border: "1px solid var(--line)", marginBottom: 14,
        }}>
          <div className="muted small" style={{ marginBottom: 4 }}>Setup code</div>
          <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: 5, fontFamily: "ui-monospace, monospace" }}>
            {pass.code.slice(0, 3)} {pass.code.slice(3)}
          </div>
          <div className="muted small" style={{ marginTop: 6, wordBreak: "break-all" }}>{fullUrl}</div>
          <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 12, flexWrap: "wrap" }}>
            <button type="button" className="primary sm" onClick={copy}>{copied ? "Copied link!" : "Copy link for TV Remote app"}</button>
            {typeof navigator !== "undefined" && "share" in navigator && (
              <button type="button" className="secondary sm" onClick={share}>Share link</button>
            )}
          </div>
        </div>
        <ol className="install-steps">
          <li>Open the built-in browser on the TV (Fire TV <b>Silk</b>, Samsung Internet, LG browser, or Google TV browser).</li>
          <li>Paste the link using your phone&apos;s <b>Google TV / Fire TV Remote app</b>, OR go to <code className="tv-url">{host}/go</code> and type <b>{pass.code.slice(0, 3)} {pass.code.slice(3)}</b>.</li>
          <li>The TV connects immediately and opens the live menu fullscreen.</li>
        </ol>
        <div className="dialog-foot inner">
          <button type="button" className="secondary" onClick={() => setPass(null)}>New code</button>
          <span className="sp" />
          <button type="button" className="primary" onClick={onBack}>Done</button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={generate}>
      <p className="dialog-lead">
        Works on <b>iPhone &amp; Android</b> with any smart TV browser — no computer, no Downloader app. Pick the TV first to get a 1-step setup link.
      </p>
      <Field label="Which TV is this?">
        <select value={screenId} onChange={(e) => setScreenId(e.target.value)}>
          {screens.map((x) => <option key={x.id} value={x.id}>{x.name}{x.claimed ? " (replaces current TV)" : ""}</option>)}
          <option value="new">A new TV…</option>
        </select>
      </Field>
      {screenId === "new" && (
        <>
          <Field label="Name this TV"><input value={name} onChange={(e) => setName(e.target.value)} placeholder={`TV ${screens.length + 1}`} maxLength={100} /></Field>
          <Field label="Shows">
            <select value={menuId} onChange={(e) => setMenuId(e.target.value)}>
              <option value="">Store default menu</option>
              {menus.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
        </>
      )}
      {error && <div className="err">{error}</div>}
      <div className="dialog-foot inner">
        <button type="button" className="secondary" onClick={onBack}>Back</button>
        <span className="sp" />
        <button type="submit" className="primary" disabled={busy}>{busy ? "Creating…" : "Create Setup Pass"}</button>
      </div>
    </form>
  );
}

function AndroidPhoneHelperTab({
  locationId,
  origin,
  onReady,
  onBack,
}: {
  locationId: string;
  origin: string;
  onReady: () => void;
  onBack: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [waiting, setWaiting] = useState(true);

  useEffect(() => {
    let stop = false;
    (async () => {
      try {
        const list = await api<{ helpers: { id: string; online: boolean }[] }>("GET", `/api/locations/${locationId}/helpers`);
        if (stop) return;
        if (list.helpers.some((h) => h.online)) { onReady(); return; }
        const r = await api<{ code: string }>("POST", `/api/locations/${locationId}/helpers`);
        if (!stop) setCode(r.code);
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : "Could not prepare phone setup.");
      }
    })();

    const poll = setInterval(async () => {
      try {
        const list = await api<{ helpers: { id: string; online: boolean }[] }>("GET", `/api/locations/${locationId}/helpers`);
        if (!stop && list.helpers.some((h) => h.online)) {
          setWaiting(false);
          onReady();
        }
      } catch { /* ignore transient */ }
    }, 2500);

    return () => { stop = true; clearInterval(poll); };
  }, [locationId, onReady]);

  const deepLink = code && origin ? `boardlysetup://link?server=${encodeURIComponent(origin)}&code=${encodeURIComponent(code)}` : "";

  return (
    <div>
      <p className="dialog-lead">
        Install the full native <b>Boardly TV app</b> (auto-boot after power cuts + offline cache) directly from an <b>Android phone</b> on the store&apos;s Wi-Fi — no computer, no Downloader.
      </p>
      <ol className="install-steps">
        <li>
          On your Android phone, <a href="/phone-setup" download>download Boardly Phone Setup</a> and install it once.
        </li>
        <li>
          {code ? (
            <>
              Tap to link it to this franchise:{" "}
              <a className="btn primary sm" href={deepLink} style={{ display: "inline-block", marginLeft: 4 }}>Open Phone Setup</a>
              <div className="muted small" style={{ marginTop: 4 }}>
                Or type code <code className="tv-url link-code">{code.slice(0, 3)} {code.slice(3)}</code> inside the app.
              </div>
            </>
          ) : (
            <span className="muted">Getting a link code…</span>
          )}
        </li>
        <li>Come back to this tab. As soon as your phone connects, Boardly scans the Wi-Fi and installs the TV app in one tap.</li>
      </ol>
      {waiting && code && <div className="helper-wait muted"><span className="spin" /> Waiting for Boardly Phone Setup on your phone…</div>}
      {error && <div className="err">{error}</div>}
      <div className="dialog-foot inner">
        <button type="button" className="secondary" onClick={onBack}>Back</button>
        <span className="sp" />
        <button type="button" className="linkish" onClick={onReady}>Already linked? Scan TVs</button>
      </div>
    </div>
  );
}

function QrScannerTab({
  locationId,
  screens,
  menus,
  onConnected,
  onBack,
}: {
  locationId: string;
  screens: { id: string; name: string; claimed: boolean }[];
  menus: { id: string; name: string }[];
  onConnected: (screenName: string) => void;
  onBack: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [scanning, setScanning] = useState(false);
  const [supported, setSupported] = useState(true);
  const [code, setCode] = useState("");
  const [screenId, setScreenId] = useState(screens.find((s) => !s.claimed)?.id ?? "new");
  const [name, setName] = useState("");
  const [menuId, setMenuId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const extractCode = (raw: string): string | null => {
    const m = /\/connect\/([A-Z0-9]{6})/i.exec(raw) || /^\s*([A-Z0-9]{3})\s*-?\s*([A-Z0-9]{3})\s*$/i.exec(raw);
    if (!m) return null;
    return (m[2] ? m[1] + m[2] : m[1]).toUpperCase();
  };

  const stopCamera = useCallback(() => {
    const v = videoRef.current;
    const stream = v?.srcObject as MediaStream | null;
    stream?.getTracks().forEach((t) => t.stop());
    if (v) v.srcObject = null;
    setScanning(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const startScan = async () => {
    setError("");
    const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<{ rawValue?: string }[]> } }).BarcodeDetector;
    if (!BD || !navigator.mediaDevices?.getUserMedia) {
      setSupported(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      if (!videoRef.current) { stream.getTracks().forEach((t) => t.stop()); return; }
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setScanning(true);
      const detector = new BD({ formats: ["qr_code"] });
      let alive = true;
      const tick = async () => {
        if (!alive || !videoRef.current || !videoRef.current.srcObject) return;
        try {
          const hits = await detector.detect(videoRef.current);
          for (const h of hits) {
            const found = h.rawValue ? extractCode(h.rawValue) : null;
            if (found) {
              alive = false;
              stopCamera();
              setCode(found);
              return;
            }
          }
        } catch { /* frame not ready */ }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    } catch {
      setError("Camera access was blocked. Allow camera permission, or point your phone's normal Camera app at the TV's QR code.");
    }
  };

  const pair = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    if (clean.length !== 6) return;
    setBusy(true); setError("");
    try {
      const r = await api<{ name: string }>("POST", `/api/locations/${locationId}/pair`, {
        code: clean,
        screenId,
        name: screenId === "new" ? name : undefined,
        menuId: screenId === "new" && menuId ? menuId : undefined,
      });
      onConnected(r.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not connect.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={pair}>
      <p className="dialog-lead">
        Point your phone at the QR code shown on the TV to connect it immediately.
      </p>
      {!code && (
        <div style={{ marginBottom: 14 }}>
          {scanning ? (
            <div style={{ position: "relative", borderRadius: 12, overflow: "hidden", background: "#000", aspectRatio: "4 / 3" }}>
              <video ref={videoRef} playsInline muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              <button type="button" className="secondary sm" onClick={stopCamera} style={{ position: "absolute", top: 10, right: 10 }}>
                Stop camera
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              {supported && (
                <button type="button" className="primary" onClick={startScan}>Open camera to scan QR</button>
              )}
              {!supported && (
                <p className="muted small" style={{ margin: 0 }}>
                  This browser doesn&apos;t support in-page QR scanning. Point your phone&apos;s built-in Camera app at the TV&apos;s QR code, or type the 6 characters below.
                </p>
              )}
            </div>
          )}
        </div>
      )}
      <Field label="Code on the TV">
        <input
          className="pair-input"
          value={code.length > 3 ? `${code.slice(0, 3)} ${code.slice(3)}` : code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
          placeholder="K7Q 4MD"
          autoComplete="off"
          spellCheck={false}
        />
      </Field>
      <Field label="Which TV is this?">
        <select value={screenId} onChange={(e) => setScreenId(e.target.value)}>
          {screens.map((x) => <option key={x.id} value={x.id}>{x.name}{x.claimed ? " (replaces current TV)" : ""}</option>)}
          <option value="new">A new TV…</option>
        </select>
      </Field>
      {screenId === "new" && (
        <>
          <Field label="Name this TV"><input value={name} onChange={(e) => setName(e.target.value)} placeholder={`TV ${screens.length + 1}`} /></Field>
          <Field label="Shows">
            <select value={menuId} onChange={(e) => setMenuId(e.target.value)}>
              <option value="">Store default menu</option>
              {menus.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
        </>
      )}
      {error && <div className="err">{error}</div>}
      <div className="dialog-foot inner">
        <button type="button" className="secondary" onClick={() => { stopCamera(); onBack(); }}>Back</button>
        <span className="sp" />
        <button type="submit" className="primary" disabled={busy || code.length !== 6}>{busy ? "Connecting…" : "Connect TV"}</button>
      </div>
    </form>
  );
}
