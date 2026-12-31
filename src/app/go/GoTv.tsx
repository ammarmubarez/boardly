"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

const TOKEN_KEY = "boardly.token";

/**
 * Instant TV Mode (/go and /go/<code>):
 * Lets ANY smart TV with a built-in browser (Fire TV Silk, Samsung Internet, LG webOS, Google TV browser)
 * connect to Boardly with just a phone — no computer, no Downloader app, no APK required.
 *
 * - If opened with a pre-paired Setup Pass (/go/K7Q4MD), it claims the pass automatically and jumps straight
 *   into /player showing the store's live menu.
 * - If opened at /go, the user can type the 6-character code from their phone OR switch to QR code pairing.
 */
export function GoTv({ initialCode = "" }: { initialCode?: string }) {
  const router = useRouter();
  const [code, setCode] = useState(initialCode.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6));
  const [status, setStatus] = useState<"idle" | "claiming" | "done" | "error">(initialCode ? "claiming" : "idle");
  const [message, setMessage] = useState("");
  const [screenLabel, setScreenLabel] = useState("");
  const attempted = useRef(false);

  // Keep the TV screen awake when running in a smart TV browser
  useEffect(() => {
    let lock: { release?: () => Promise<void> } | null = null;
    const wl = (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release?: () => Promise<void> }> } }).wakeLock;
    wl?.request("screen").then((l) => { lock = l; }).catch(() => {});
    return () => { lock?.release?.().catch(() => {}); };
  }, []);

  // If this TV is already connected and no fresh code was passed, jump straight to the player
  useEffect(() => {
    if (initialCode) return;
    try {
      if (localStorage.getItem(TOKEN_KEY)) router.replace("/player");
    } catch { /* storage blocked */ }
  }, [initialCode, router]);

  const claim = useCallback(async (raw: string) => {
    const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    if (clean.length !== 6) {
      setStatus("error");
      setMessage("Enter the 6-character setup code from your phone.");
      return;
    }
    setStatus("claiming");
    setMessage("");
    try {
      const res = await fetch("/api/device/claim-pass", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code: clean,
          info: { ua: navigator.userAgent.slice(0, 180), w: window.screen.width, h: window.screen.height, mode: "instant_web" },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "That setup code didn't work.");
      try {
        localStorage.setItem(TOKEN_KEY, data.token);
      } catch { /* private mode */ }
      setScreenLabel(`${data.screenName} · ${data.locationName}`);
      setStatus("done");
      // Try entering fullscreen on TV browsers (best-effort)
      try { document.documentElement.requestFullscreen?.().catch(() => {}); } catch {}
      setTimeout(() => router.replace("/player"), 900);
    } catch (e) {
      setStatus("error");
      setMessage(e instanceof Error ? e.message : "Could not connect. Try again.");
    }
  }, [router]);

  useEffect(() => {
    if (initialCode && !attempted.current) {
      attempted.current = true;
      claim(initialCode);
    }
  }, [initialCode, claim]);

  const formatted = code.length > 3 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;

  return (
    <main style={{
      minHeight: "100vh", display: "grid", placeItems: "center", padding: "32px 20px",
      background: "radial-gradient(circle at 50% 0%, #1d2230 0%, #0b0d12 70%)",
      color: "#f5f7fb", fontFamily: "system-ui, -apple-system, sans-serif",
    }}>
      <div style={{
        width: "100%", maxWidth: 520, background: "rgba(255,255,255,0.05)",
        border: "1px solid rgba(255,255,255,0.12)", borderRadius: 20, padding: "36px 32px",
        textAlign: "center", boxShadow: "0 24px 64px rgba(0,0,0,0.45)",
      }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 10, fontWeight: 700, fontSize: 20, marginBottom: 20 }}>
          <span style={{
            width: 34, height: 34, borderRadius: 9, background: "#2563eb", color: "#fff",
            display: "grid", placeItems: "center", fontWeight: 800,
          }}>B</span>
          Boardly TV
        </div>

        {status === "done" ? (
          <>
            <h1 style={{ fontSize: 28, margin: "0 0 10px" }}>Connected!</h1>
            <p style={{ color: "#9fb0cc", fontSize: 17, margin: "0 0 16px" }}>{screenLabel}</p>
            <p style={{ color: "#7f92b0", fontSize: 14 }}>Loading your menu…</p>
          </>
        ) : status === "claiming" ? (
          <>
            <h1 style={{ fontSize: 26, margin: "0 0 10px" }}>Connecting this TV…</h1>
            <p style={{ color: "#9fb0cc", fontSize: 16 }}>Using setup pass <b style={{ letterSpacing: 2 }}>{formatted}</b></p>
          </>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); claim(code); }}>
            <h1 style={{ fontSize: 26, margin: "0 0 8px" }}>Connect with your phone</h1>
            <p style={{ color: "#9fb0cc", fontSize: 15, margin: "0 0 24px", lineHeight: 1.5 }}>
              Type the 6-character setup code shown on your phone, or switch to a QR code to scan from your phone.
            </p>
            <input
              value={formatted}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
              placeholder="K7Q 4MD"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              aria-label="6-character setup code"
              style={{
                width: "100%", boxSizing: "border-box", fontSize: 32, fontWeight: 700,
                letterSpacing: 6, textAlign: "center", padding: "14px 16px",
                borderRadius: 12, border: "2px solid rgba(255,255,255,0.22)",
                background: "rgba(0,0,0,0.35)", color: "#fff", outline: "none",
              }}
            />
            {status === "error" && message && (
              <div role="alert" style={{
                marginTop: 14, padding: "10px 12px", borderRadius: 10,
                background: "rgba(239,68,68,0.16)", border: "1px solid rgba(239,68,68,0.4)",
                color: "#fecaca", fontSize: 14,
              }}>{message}</div>
            )}
            <button
              type="submit"
              disabled={code.length !== 6}
              style={{
                width: "100%", marginTop: 18, padding: "14px 20px", borderRadius: 12,
                border: "none", background: code.length === 6 ? "#2563eb" : "rgba(255,255,255,0.12)",
                color: "#fff", fontSize: 17, fontWeight: 600, cursor: code.length === 6 ? "pointer" : "not-allowed",
              }}
            >
              Connect TV
            </button>
            <div style={{ marginTop: 20, paddingTop: 18, borderTop: "1px solid rgba(255,255,255,0.1)" }}>
              <button
                type="button"
                onClick={() => router.push("/player")}
                style={{
                  background: "transparent", border: "1px solid rgba(255,255,255,0.22)",
                  color: "#cbd5e1", padding: "10px 16px", borderRadius: 10, fontSize: 14, cursor: "pointer",
                }}
              >
                Show a QR code to scan instead
              </button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
