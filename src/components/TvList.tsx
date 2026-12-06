"use client";
import Link from "next/link";
import { useState } from "react";
import type { TvRow } from "@/lib/tvs";
import { Kebab } from "./ui";
import { TvLog } from "./TvLog";
import { TvHardware, hardwareText, randomMac } from "./TvHardware";

/**
 * Every TV in the user's stores: which are down (store, its address, which TV, since when), and each box's serial
 * number and MAC address. Opened from the home page's *TVs offline* tile.
 */
export function TvList({ rows, showOrg, initial }: { rows: TvRow[]; showOrg: boolean; initial: "offline" | "all" }) {
  const [only, setOnly] = useState(initial);
  const [term, setTerm] = useState("");
  const [diag, setDiag] = useState<TvRow | null>(null);
  const [hw, setHw] = useState<TvRow | null>(null);
  const offline = rows.filter((r) => !r.online);
  const t = term.trim().toLowerCase();
  const shown = (only === "offline" ? offline : rows).filter((r) => !t ||
    [r.name, r.store, r.org_name, r.address, r.serial, r.mac, r.model].some((x) => x?.toLowerCase().includes(t)));
  const since = (r: TvRow) => {
    if (!r.last_seen_at) return "Never checked in";
    const d = new Date(r.last_seen_at);
    let zone = r.timezone;
    try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); } catch { zone = "America/New_York"; }
    const same = d.toDateString() === new Date().toDateString();
    return d.toLocaleString("en-US", { ...(same ? {} : { weekday: "short", month: "short", day: "numeric" }), hour: "numeric", minute: "2-digit", timeZone: zone });
  };
  return (
    <>
      <div className="toolbar">
        <div className="seg" role="group" aria-label="Show">
          <button type="button" className={only === "offline" ? "on" : ""} onClick={() => setOnly("offline")}>Offline {offline.length}</button>
          <button type="button" className={only === "all" ? "on" : ""} onClick={() => setOnly("all")}>All TVs {rows.length}</button>
        </div>
        <label className="search">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search stores, TVs, serial or MAC" aria-label="Search TVs" />
        </label>
      </div>
      {shown.length === 0 ? (
        <p className="muted tvs-none">{only === "offline" && !t ? "Every TV is online." : "No TVs match."}</p>
      ) : (
        <table className="tbl tvs">
          <thead>
            <tr><th>Store</th><th>TV</th><th>Status</th><th>Serial / MAC</th><th /></tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link className="rowlink" href={`/admin/locations/${r.location_id}`}>{r.store}</Link>
                  {showOrg && <span className="muted"> · {r.org_name}</span>}
                  <div className="muted small">{r.address || "No address yet"}</div>
                </td>
                <td>
                  <b>{r.name}</b>
                  <div className="muted small">{[r.model, r.app ? `app ${r.app}` : ""].filter(Boolean).join(" · ")}</div>
                </td>
                <td>
                  {r.online ? <span className="pill on">Online</span> : <span className="pill off">Offline</span>}
                  {!r.online && <div className="muted small">{r.last_seen_at ? `since ${since(r)}` : since(r)}{r.alerted ? " · during opening hours" : ""}</div>}
                </td>
                <td className="small">
                  {hardwareText(r) ? (
                    <>
                      {r.serial && <div className="mono">SN {r.serial}</div>}
                      {r.mac && <div className="mono">MAC {r.mac}{randomMac(r.mac) && <span className="muted" title="A private Wi-Fi address the TV uses on this network"> (private)</span>}</div>}
                    </>
                  ) : <button type="button" className="link" onClick={() => setHw(r)}>Add</button>}
                </td>
                <td className="right">
                  <Kebab items={[
                    { label: "Diagnostic log", onClick: () => setDiag(r) },
                    { label: "Serial number and MAC…", onClick: () => setHw(r) },
                    { label: "Open the store", onClick: () => { location.href = `/admin/locations/${r.location_id}`; } },
                  ]} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {diag && <TvLog screenId={diag.id} name={`${diag.name}, ${diag.store}`} onClose={() => setDiag(null)} />}
      {hw && <TvHardware screen={hw} onClose={() => setHw(null)} />}
    </>
  );
}
