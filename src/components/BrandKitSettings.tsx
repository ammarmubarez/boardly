"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { FONTS, type BrandKit } from "@/lib/design";

/** Franchise Brand Kit editor (#10): official colors, fonts, and price format. */
export function BrandKitSettings({ orgId }: { orgId: string }) {
  const [colors, setColors] = useState<string[]>(["#1f5a33", "#e5b869", "#141414", "#ffffff"]);
  const [fonts, setFonts] = useState<string[]>([FONTS[5].value, FONTS[0].value]);
  const [priceStyle, setPriceStyle] = useState("$0.00");
  const [pick, setPick] = useState("#1f5a33");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    api<BrandKit>("GET", `/api/orgs/${orgId}/brand-kit`)
      .then((kit) => {
        if (kit.colors?.length) setColors(kit.colors);
        if (kit.fonts?.length) setFonts(kit.fonts);
        if (kit.priceStyle) setPriceStyle(kit.priceStyle);
      })
      .catch(() => {});
  }, [orgId]);

  const addColor = () => {
    const c = pick.toLowerCase();
    if (!colors.includes(c) && colors.length < 12) setColors([...colors, c]);
  };

  async function save() {
    setBusy(true); setMsg("");
    try {
      await api("PUT", `/api/orgs/${orgId}/brand-kit`, { colors, fonts, priceStyle });
      setMsg("Brand Kit saved — swatches now appear in the Menu Editor.");
    } catch (e: any) {
      setMsg(e.message || "Could not save Brand Kit.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" style={{ padding: 20, marginTop: 18 }}>
      <h2 style={{ margin: "0 0 4px" }}>Brand Kit</h2>
      <p className="muted small" style={{ marginBottom: 14 }}>Official franchise colors and fonts appear as one-click swatches in the Menu Editor so every store stays on-brand.</p>
      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Palette</div>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          {colors.map((c) => (
            <span key={c} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 8px", borderRadius: 999, border: "1px solid var(--line)", fontSize: 12 }}>
              <i style={{ width: 14, height: 14, borderRadius: "50%", background: c, border: "1px solid rgba(0,0,0,0.2)", display: "inline-block" }} />
              <code>{c}</code>
              <button type="button" onClick={() => setColors(colors.filter((x) => x !== c))} style={{ background: "none", border: 0, cursor: "pointer", padding: 0, color: "var(--muted)" }} aria-label={`Remove ${c}`}>×</button>
            </span>
          ))}
          <input type="color" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Pick brand color" style={{ width: 32, height: 28, padding: 0, border: "1px solid var(--line)", borderRadius: 6 }} />
          <button type="button" className="btn secondary sm" onClick={addColor}>+ Add color</button>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 14 }}>
        <div>
          <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Primary font</label>
          <select value={fonts[0] ?? FONTS[0].value} onChange={(e) => setFonts([e.target.value, fonts[1] ?? FONTS[0].value])} style={{ width: "100%" }}>
            {FONTS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
        </div>
        <div>
          <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Price format</label>
          <select value={priceStyle} onChange={(e) => setPriceStyle(e.target.value)} style={{ width: "100%" }}>
            <option value="$0.00">$5.50 (dollar + cents)</option>
            <option value="0.00">5.50 (no currency sign)</option>
            <option value="$0">$6 (whole dollars)</option>
          </select>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button type="button" className="btn primary sm" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save Brand Kit"}</button>
        {msg && <span className="muted small">{msg}</span>}
      </div>
    </section>
  );
}
