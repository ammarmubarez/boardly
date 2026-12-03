import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { listLocations, when } from "@/lib/queries";
import { LocationsTable } from "@/components/LocationsTable";
import { AddLoginButton, CreateLocationButton, OrgActions } from "@/components/forms";
import { Empty, PageHead, Section, Tile, Tiles } from "@/components/page";

/** Franchise detail: platform admins see every location of a brand here. */
export default async function OrgPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  if (u.role !== "platform_admin") notFound();
  const { id } = await params;
  const org = await q1<{ id: string; name: string; created_at: string }>("select * from organizations where id = $1", [id]);
  if (!org) notFound();

  const locations = await listLocations(u, id);
  const owners = await q<{ id: string; email: string; name: string }>("select id, email, name from users where org_id = $1 and role = 'org_owner' order by email", [id]);
  const menus = await q<{ id: string; name: string; location_name: string | null; updated_at: string }>(
    "select m.id, m.name, l.name as location_name, m.updated_at from menus m left join locations l on l.id = m.location_id where m.org_id = $1 order by m.name", [id]);
  const screens = locations.reduce((a, l) => a + l.screens, 0);
  const online = locations.reduce((a, l) => a + l.online, 0);

  return (
    <>
      <PageHead
        crumb={<><Link href="/admin">Home</Link><i>/</i><span>{org.name}</span></>}
        title={org.name}
        sub={`Customer since ${new Date(org.created_at).toLocaleDateString("en-US", { month: "long", year: "numeric" })}`}
        actions={<><OrgActions org={org} /><CreateLocationButton orgId={org.id} /></>}
      />
      <Tiles>
        <Tile label="Stores" value={locations.length} />
        <Tile label="TVs connected" value={screens} />
        <Tile label="Online now" value={online} tone={screens === 0 ? undefined : online < screens ? "bad" : "ok"} />
        <Tile label="Menus" value={menus.length} />
      </Tiles>

      <Section title="Stores">
        <LocationsTable rows={locations} showOrg={false} search={locations.length > 6} emptyAction={<CreateLocationButton orgId={org.id} />} />
      </Section>

      <Section title="Menus" sub="You can open and edit any of these on the owner's behalf." aside={<Link className="link" href="/admin/menus">All menus</Link>}>
        {menus.length === 0 ? <Empty icon="menu" title="No menus yet" text="Create one from the Menus page and pick this franchise." /> : (
          <table className="tbl">
            <thead><tr><th>Menu</th><th>Available at</th><th>Updated</th><th className="right" /></tr></thead>
            <tbody>{menus.map((m) => (
              <tr key={m.id}>
                <td><Link className="rowlink" href={`/editor/${m.id}`}>{m.name}</Link></td>
                <td>{m.location_name ?? <span className="pill none">All locations</span>}</td>
                <td className="muted">{when(m.updated_at)}</td>
                <td className="right"><Link className="btn secondary sm" href={`/editor/${m.id}`}>Open</Link></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Section>

      <Section title="Owner logins" sub="Franchise owners see every store of this brand." aside={<AddLoginButton role="org_owner" orgId={org.id} label="Add owner login" />}>
        {owners.length === 0 ? <p className="muted">No owner logins yet.</p> : (
          <ul className="list">{owners.map((o) => <li key={o.id}><b>{o.name || o.email}</b>{o.name && <span className="muted"> · {o.email}</span>}</li>)}</ul>
        )}
      </Section>
    </>
  );
}
