import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { listLocations, when } from "@/lib/queries";
import { LocationsTable } from "@/components/LocationsTable";
import { CreateLocationForm, CreateLoginForm, DeleteButton } from "@/components/forms";

/** Franchise detail: platform admins see every location of a brand here. */
export default async function OrgPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  if (u.role !== "platform_admin") notFound();
  const { id } = await params;
  const org = await q1<{ id: string; name: string; created_at: string }>("select * from organizations where id = $1", [id]);
  if (!org) notFound();

  const locations = await listLocations(u, id);
  const owners = await q<{ id: string; email: string; name: string }>("select id, email, name from users where org_id = $1 and role = 'org_owner'", [id]);
  const menus = await q<{ id: string; name: string; location_name: string | null; updated_at: string }>(
    "select m.id, m.name, l.name as location_name, m.updated_at from menus m left join locations l on l.id = m.location_id where m.org_id = $1 order by m.name", [id]);

  return (
    <>
      <div className="crumb"><Link href="/admin">Overview</Link> / Franchises</div>
      <div className="head">
        <div><h1>{org.name}</h1><div className="muted">{locations.length} store{locations.length === 1 ? "" : "s"} · customer since {when(org.created_at)}</div></div>
        <DeleteButton url={`/api/orgs/${org.id}`} label="Delete franchise" redirect="/admin"
          confirmText={`Delete ${org.name} and ALL of its stores, screens and menus? This cannot be undone.`} />
      </div>

      <div className="card"><h2>Locations</h2><LocationsTable rows={locations} showOrg={false} /></div>
      <CreateLocationForm orgId={org.id} />

      <div className="card">
        <h2>Menus</h2>
        {menus.length === 0 ? <div className="empty">No menus yet.</div> : (
          <table>
            <thead><tr><th>Menu</th><th>Available at</th><th>Updated</th></tr></thead>
            <tbody>{menus.map((m) => (
              <tr key={m.id}><td><Link className="rowlink" href={`/editor/${m.id}`}>{m.name}</Link></td><td>{m.location_name ?? "All locations"}</td><td>{when(m.updated_at)}</td></tr>
            ))}</tbody>
          </table>
        )}
        <p className="muted small" style={{ marginBottom: 0 }}>As a platform admin you can open and edit any of these on the owner's behalf.</p>
      </div>

      <div className="card">
        <h2>Franchise owner logins</h2>
        {owners.length > 0 && <p>{owners.map((o) => o.email).join(", ")}</p>}
        <CreateLoginForm role="org_owner" orgId={org.id} label="Add an owner login" />
      </div>
    </>
  );
}
