"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import type { ScreenCalibration } from "@/lib/design";

/** Per-screen display calibration (#6): overscan safe-margin, brightness, and contrast sliders. */
export function ScreenCalibrationCard({ screenId, initial }: { screenId: string; initial?: ScreenCalibration | null }) {
  const [overscan, setOverscan] = useState(initial?.overscan ?? 0);
  const [brightness, setBrightness] = useState(initial?.brightness ?? 1);
  const [contrast, setContrast] = useState(initial?.contrast ?? 1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function save(next = { overscan, brightness, contrast }) {
    setBusy(true); setMsg("");
    try {
      await api("PUT", `/api/screens/${screenId}/calibration`, next);
      setMsg("Saved — TV updates within 30s.");
    } catch (e: any) {
      setMsg(e.message || "Could not save calibration.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--line)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <strong style={{ fontSize: 13 }}>Display calibration (Overscan &amp; Brightness)</strong>
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => { setOverscan(0); setBrightness(1); setContrast(1); save({ overscan: 0, brightness: 1, contrast: 1 }); }}>Reset</button>
      </div>
      <div style={{ display: "grid", gap: 8, fontSize: 12.5 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ width: 92 }}>Safe margin</span>
          <input type="range" min={0} max={8} step={0.5} value={overscan} onChange={(e) => setOverscan(Number(e.target.value))} style={{ flex: 1, accentColor: "var(--accent)" }} />
          <span style={{ width: 42, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{overscan}%</span>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ width: 92 }}>Brightness</span>
          <input type="range" min={0.5} max={1.5} step={0.05} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} style={{ flex: 1, accentColor: "var(--accent)" }} />
          <span style={{ width: 42, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{Math.round(brightness * 100)}%</span>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ width: 92 }}>Contrast</span>
          <input type="range" min={0.5} max={1.5} step={0.05} value={contrast} onChange={(e) => setContrast(Number(e.target.value))} style={{ flex: 1, accentColor: "var(--accent)" }} />
          <span style={{ width: 42, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{Math.round(contrast * 100)}%</span>
        </label>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}>
        <button type="button" className="btn secondary sm" disabled={busy} onClick={() => save()}>{busy ? "Saving…" : "Apply to TV"}</button>
        {msg && <span className="muted small">{msg}</span>}
      </div>
    </div>
  );
}
