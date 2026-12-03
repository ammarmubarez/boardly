import Link from "next/link";
import type { LocationRow } from "@/lib/queries";

export function LocationsTable({ rows, showOrg }: { rows: LocationRow[]; showOrg: boolean }) {
  if (rows.length === 0) return <div className="empty">No stores yet.</div>;
  return (
    <table>
      <thead>
        <tr>
          <th>Store</th>{showOrg && <th>Franchise</th>}<th>City</th><th>Screens</th><th>Default menu</th><th>Store code</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((l) => (
          <tr key={l.id}>
            <td><Link className="rowlink" href={`/admin/locations/${l.id}`}>{l.name}</Link></td>
            {showOrg && <td><Link href={`/admin/orgs/${l.org_id}`}>{l.org_name}</Link></td>}
            <td>{[l.city, l.state].filter(Boolean).join(", ") || "—"}</td>
            <td>
              {l.screens === 0 && l.waiting === 0 ? <span className="muted">None</span> : (
                <>
                  {l.screens > 0 && <span className={`pill ${l.online === l.screens ? "on" : l.online === 0 ? "off" : ""}`}><i />{l.online}/{l.screens} online</span>}
                  {l.waiting > 0 && <span className="muted small"> {l.screens > 0 ? "· " : ""}{l.waiting} waiting for a TV</span>}
                </>
              )}
            </td>
            <td>{l.menu_name ?? <span className="muted">—</span>}</td>
            <td><code>{l.enroll_code.slice(0, 4)} {l.enroll_code.slice(4)}</code></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
