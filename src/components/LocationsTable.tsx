"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { LocationRow } from "@/lib/queries";
import { Empty } from "./page";

export function LocationsTable({ rows, showOrg, search = true, emptyAction }: { rows: LocationRow[]; showOrg: boolean; search?: boolean; emptyAction?: ReactNode }) {
  const [term, setTerm] = useState("");
  const router = useRouter();
  const t = term.trim().toLowerCase();
  const shown = t ? rows.filter((l) => [l.name, l.org_name, l.city, l.state, l.enroll_code].some((v) => v?.toLowerCase().includes(t))) : rows;
  if (rows.length === 0) return <Empty icon="store" title="No stores yet" text="Add a store to get its 8-digit code, then connect its TVs." action={emptyAction} />;
  return (
    <>
      {search && (
        <div className="toolbar">
          <label className="search">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search stores" aria-label="Search stores" />
          </label>
          <span className="muted small">{shown.length} of {rows.length}</span>
        </div>
      )}
      <div className="tbl-wrap"><table className="tbl">
        <thead>
          <tr><th>Store</th>{showOrg && <th>Franchise</th>}<th>City</th><th>TVs</th><th>Default menu</th><th>Store code</th><th /></tr>
        </thead>
        <tbody>
          {shown.map((l) => (
            // The whole row opens the store: that's where each TV's menu is chosen.
            <tr key={l.id} className="clickable" onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button")) router.push(`/admin/locations/${l.id}`); }}>
              <td><Link className="rowlink" href={`/admin/locations/${l.id}`}>{l.name}</Link></td>
              {showOrg && <td><Link className="link" href={`/admin/orgs/${l.org_id}`}>{l.org_name}</Link></td>}
              <td className="muted">{[l.city, l.state].filter(Boolean).join(", ") || "—"}</td>
              <td>
                {l.screens === 0 && l.waiting === 0 ? <span className="muted">None</span> : (
                  <span className="pills">
                    {l.screens > 0 && <span className={`pill ${l.online === l.screens ? "on" : l.online === 0 ? "off" : "wait"}`}>{l.online}/{l.screens} online</span>}
                    {l.waiting > 0 && <span className="pill none">{l.waiting} waiting for a TV</span>}
                  </span>
                )}
              </td>
              <td>{l.menu_name ?? <span className="muted">—</span>}</td>
              <td><code className="mono">{l.enroll_code.slice(0, 4)} {l.enroll_code.slice(4)}</code></td>
              <td className="right"><Link className="btn secondary sm" href={`/admin/locations/${l.id}`}>Screens &amp; menus</Link></td>
            </tr>
          ))}
          {shown.length === 0 && <tr><td colSpan={showOrg ? 7 : 6} className="muted center">No stores match “{term}”.</td></tr>}
        </tbody>
      </table></div>
    </>
  );
}
