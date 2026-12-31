"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { StoreUptime } from "@/lib/uptime";
import type { PriceDriftAlert } from "@/lib/price-drift";
import type { BestSellerRow } from "@/lib/best-sellers";

/** Proof-of-Play & Uptime SLA Scorecard (#7). */
export function UptimeScorecard({ orgId }: { orgId?: string }) {
  const [rows, setRows] = useState<StoreUptime[] | null>(null);
  useEffect(() => {
    const qs = orgId ? `?orgId=${encodeURIComponent(orgId)}&days=30` : "?days=30";
    api<{ stores: StoreUptime[] }>("GET", `/api/analytics/uptime${qs}`).then((r) => setRows(r.stores)).catch(() => setRows([]));
  }, [orgId]);

  if (!rows) return <p className="muted small">Loading 30-day uptime SLA scorecard…</p>;
  if (!rows.length) return null;

  return (
    <section className="card" style={{ padding: 20, marginTop: 18 }}>
      <h2 style={{ margin: "0 0 4px" }}>30-Day TV Uptime SLA (Open Hours)</h2>
      <p className="muted small" style={{ marginBottom: 12 }}>Proof-of-play uptime across each store&apos;s opening hours, lowest first so you can spot Wi-Fi issues fast.</p>
      <table className="tbl">
        <thead>
          <tr><th>Store</th><th>TVs Online</th><th>Outages</th><th>Downtime</th><th>Uptime</th><th>Grade</th></tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.locationId}>
              <td><strong>{s.storeName}</strong></td>
              <td>{s.onlineNow} / {s.screens}</td>
              <td>{s.outages}</td>
              <td>{s.downtimeMinutes} min</td>
              <td style={{ fontVariantNumeric: "tabular-nums" }}>{s.uptimePct.toFixed(2)}%</td>
              <td><span className={`pill ${s.uptimePct >= 98 ? "on" : s.uptimePct >= 95 ? "" : "off"}`}>{s.grade}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** POS Margin & Price-Drift Alerts (#25). */
export function PriceDriftPanel({ orgId }: { orgId: string }) {
  const [alerts, setAlerts] = useState<PriceDriftAlert[] | null>(null);
  useEffect(() => {
    api<{ alerts: PriceDriftAlert[] }>("GET", `/api/analytics/price-drift?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => setAlerts(r.alerts))
      .catch(() => setAlerts([]));
  }, [orgId]);

  if (!alerts || !alerts.length) return null;

  return (
    <section className="card" style={{ padding: 20, marginTop: 18 }}>
      <h2 style={{ margin: "0 0 4px" }}>Price-Drift Alerts (&gt;15% from Franchise Median)</h2>
      <p className="muted small" style={{ marginBottom: 12 }}>Catches stale store overrides, cash-discount mismatches, or accidental price typos across locations.</p>
      <table className="tbl">
        <thead>
          <tr><th>Item</th><th>Store</th><th>Store Price</th><th>Franchise Median</th><th>Drift</th></tr>
        </thead>
        <tbody>
          {alerts.slice(0, 25).map((a) => (
            <tr key={`${a.storeId}:${a.key}`}>
              <td>{a.label}</td>
              <td>{a.storeName}</td>
              <td style={{ fontVariantNumeric: "tabular-nums" }}><strong>{a.storePrice}</strong></td>
              <td style={{ fontVariantNumeric: "tabular-nums" }}>${(a.medianCents / 100).toFixed(2)}</td>
              <td>
                <span className={`pill ${a.direction === "low" ? "off" : ""}`}>
                  {a.driftPct > 0 ? `+${a.driftPct}%` : `${a.driftPct}%`}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Clover Auto "Best Seller" Tagging panel (1 Best Seller per category). */
export function BestSellersPanel({ connectionId, locationId, provider }: { connectionId: string; locationId: string; provider: string }) {
  const [rows, setRows] = useState<BestSellerRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [cat, setCat] = useState("");
  const [item, setItem] = useState("");

  useEffect(() => {
    api<{ bestSellers: BestSellerRow[] }>("GET", `/api/pos/${connectionId}/best-sellers?locationId=${encodeURIComponent(locationId)}`)
      .then((r) => setRows(r.bestSellers))
      .catch(() => {});
  }, [connectionId, locationId]);

  async function syncNow() {
    setBusy(true); setMsg("");
    try {
      const res = await api<{ ok: boolean; ordersScanned?: number; permissionMissing?: boolean; bestSellers: BestSellerRow[] }>(
        "POST",
        `/api/pos/${connectionId}/best-sellers`,
        { action: "sync", days: 30 },
      );
      setRows(res.bestSellers ?? []);
      setMsg(res.permissionMissing
        ? "Clover token needs Orders Read permission to auto-detect best sellers. You can still pin 1 per category manually below."
        : `Scanned ${res.ordersScanned ?? 0} recent Clover orders — tagged 1 Best Seller per category on TVs.`);
    } catch (e: any) {
      setMsg(e.message || "Could not sync best sellers.");
    } finally {
      setBusy(false);
    }
  }

  async function pinManual(e: React.FormEvent) {
    e.preventDefault();
    if (!cat.trim() || !item.trim()) return;
    setBusy(true); setMsg("");
    try {
      const res = await api<{ bestSellers: BestSellerRow[] }>("POST", `/api/pos/${connectionId}/best-sellers`, {
        action: "pin",
        locationId,
        category: cat.trim(),
        itemName: item.trim(),
      });
      setRows(res.bestSellers ?? []);
      setCat(""); setItem("");
      setMsg("Pinned ★ BEST SELLER badge — TVs update within 30s.");
    } finally {
      setBusy(false);
    }
  }

  async function clearCat(category: string) {
    const res = await api<{ bestSellers: BestSellerRow[] }>("POST", `/api/pos/${connectionId}/best-sellers`, {
      action: "clear",
      locationId,
      category,
    });
    setRows(res.bestSellers ?? []);
  }

  return (
    <section className="card" style={{ padding: 18, marginTop: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div>
          <h3 style={{ margin: "0 0 2px" }}>★ Best Seller Badges (1 per Category)</h3>
          <p className="muted small" style={{ margin: 0 }}>Automatically tags the #1 selling item in each category from Clover orders with a golden <strong>★ BEST SELLER</strong> badge on this store&apos;s TVs.</p>
        </div>
        {provider === "clover" && (
          <button type="button" className="btn primary sm" disabled={busy} onClick={syncNow}>
            {busy ? "Scanning Clover orders…" : "Auto-tag from Clover (30d)"}
          </button>
        )}
      </div>
      {msg && <div className="notice" style={{ marginTop: 10, marginBottom: 0 }}>{msg}</div>}
      {rows.length > 0 && (
        <div style={{ display: "grid", gap: 6, marginTop: 12 }}>
          {rows.map((r) => (
            <div key={r.category} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 10px", border: "1px solid var(--line)", borderRadius: 8, fontSize: 13 }}>
              <span>
                <span className="muted">{r.category}:</span> <strong>{r.item_name}</strong>{" "}
                <span style={{ background: "#f59e0b", color: "#18181b", fontSize: 10.5, fontWeight: 800, padding: "2px 6px", borderRadius: 999 }}>★ BEST SELLER</span>
                {r.sold_count > 0 && <span className="muted small" style={{ marginLeft: 8 }}>{r.sold_count} sold (30d)</span>}
                {r.manual && <span className="muted small" style={{ marginLeft: 8 }}>pinned</span>}
              </span>
              <button type="button" className="btn ghost sm" onClick={() => clearCat(r.category)}>Remove</button>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={pinManual} style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
        <input placeholder="Category (e.g. Hot Espresso)" value={cat} onChange={(e) => setCat(e.target.value)} style={{ flex: "1 1 160px" }} />
        <input placeholder="Item name (e.g. Cardamom Latte)" value={item} onChange={(e) => setItem(e.target.value)} style={{ flex: "1 1 180px" }} />
        <button type="submit" className="btn secondary sm" disabled={busy || !cat.trim() || !item.trim()}>Pin manually</button>
      </form>
    </section>
  );
}
