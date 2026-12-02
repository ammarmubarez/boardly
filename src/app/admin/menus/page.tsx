import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { listLocations, listMenus, when } from "@/lib/queries";
import { CreateMenuForm } from "@/components/forms";

export default async function MenusPage() {
  const u = await requireUser();
  const menus = await listMenus(u);
  const locations = await listLocations(u);
  const orgs = u.role === "platform_admin"
    ? await q<{ id: string; name: string }>("select id, name from organizations order by name")
    : [];
  const showOrg = u.role === "platform_admin";

  return (
    <>
      <div className="head"><div><h1>Menus</h1><div className="muted">Design once, show on any screen. Edits go live on the TVs within a minute.</div></div></div>
      <div className="card">
        {menus.length === 0 ? <div className="empty">No menus yet — create your first below.</div> : (
          <table>
            <thead><tr><th>Menu</th>{showOrg && <th>Franchise</th>}<th>Available at</th><th>Updated</th><th /></tr></thead>
            <tbody>{menus.map((m) => (
              <tr key={m.id}>
                <td><Link className="rowlink" href={`/editor/${m.id}`}>{m.name}</Link></td>
                {showOrg && <td>{m.org_name}</td>}
                <td>{m.location_name ?? <span className="pill">All locations</span>}</td>
                <td>{when(m.updated_at)}</td>
                <td style={{ textAlign: "right" }}><Link className="btn" href={`/editor/${m.id}`}>Open editor</Link></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {(u.role !== "platform_admin" || orgs.length > 0) && (
        <CreateMenuForm
          orgs={orgs}
          canPickOrg={u.role === "platform_admin"}
          locations={u.role === "location_manager" ? [] : locations.map((l) => ({ id: l.id, name: l.name, org_id: l.org_id }))}
        />
      )}
    </>
  );
}
