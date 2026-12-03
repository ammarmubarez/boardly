import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { listLocations, listMenus } from "@/lib/queries";
import { CreateLocationForm, CreateOrgForm } from "@/components/forms";
import { LocationsTable } from "@/components/LocationsTable";

export default async function Overview() {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}`);

  const locations = await listLocations(u);
  const menus = await listMenus(u);
  const screens = locations.reduce((a, l) => a + l.screens, 0);
  const online = locations.reduce((a, l) => a + l.online, 0);

  const orgs =
    u.role === "platform_admin"
      ? await q<{ id: string; name: string; stores: number; screens: number; online: number; owners: string | null }>(
          `select o.id, o.name,
                  (select count(*)::int from locations l where l.org_id = o.id) as stores,
                  (select count(*)::int from screens s join locations l on l.id = s.location_id where l.org_id = o.id and s.token_hash is not null) as screens,
                  (select count(*)::int from screens s join locations l on l.id = s.location_id
                    where l.org_id = o.id and s.last_seen_at > now() - interval '90 seconds') as online,
                  (select string_agg(email, ', ') from users where org_id = o.id and role = 'org_owner') as owners
             from organizations o order by o.name`,
        )
      : [];

  return (
    <>
      <div className="head"><div><h1>Overview</h1><div className="muted">{u.role === "platform_admin" ? "Every franchise and store on the platform" : "All of your stores"}</div></div></div>

      <div className="grid stats">
        {u.role === "platform_admin" && <div className="stat"><b>{orgs.length}</b><span>Franchises</span></div>}
        <div className="stat"><b>{locations.length}</b><span>Stores</span></div>
        <div className="stat"><b>{screens}</b><span>Screens connected</span></div>
        <div className="stat"><b style={{ color: online < screens ? "var(--bad)" : "var(--ok)" }}>{online}</b><span>Screens online now</span></div>
        <div className="stat"><b>{menus.length}</b><span>Menus</span></div>
      </div>

      {u.role === "platform_admin" ? (
        <>
          <div className="card">
            <h2>Franchises</h2>
            {orgs.length === 0 ? <div className="empty">No franchises yet — add the first one below.</div> : (
              <table>
                <thead><tr><th>Franchise</th><th>Owner login</th><th>Stores</th><th>Screens</th></tr></thead>
                <tbody>
                  {orgs.map((o) => (
                    <tr key={o.id}>
                      <td><Link className="rowlink" href={`/admin/orgs/${o.id}`}>{o.name}</Link></td>
                      <td>{o.owners ?? <span className="muted">—</span>}</td>
                      <td>{o.stores}</td>
                      <td>{o.screens === 0 ? <span className="muted">0</span> : <span className={`pill ${o.online === o.screens ? "on" : o.online === 0 ? "off" : ""}`}><i />{o.online}/{o.screens} online</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <CreateOrgForm />
        </>
      ) : (
        <>
          <div className="card"><h2>Your stores</h2><LocationsTable rows={locations} showOrg={false} /></div>
          <CreateLocationForm />
        </>
      )}
    </>
  );
}
