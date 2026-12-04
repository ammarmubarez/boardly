import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { listLocations, menusFor, storeFormOrgs } from "@/lib/queries";
import { MenusTable } from "@/components/MenusTable";
import { LocationsTable } from "@/components/LocationsTable";
import { AddLoginButton, CreateLocationButton, CreateMenuButton, OrgActions } from "@/components/forms";
import { PageHead, Section, Tile, Tiles } from "@/components/page";

/** Franchise detail: platform admins see every location of a brand here. */
export default async function OrgPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  if (u.role !== "platform_admin") notFound();
  const { id } = await params;
  const org = await q1<{ id: string; name: string; created_at: string }>("select * from organizations where id = $1", [id]);
  if (!org) notFound();

  const locations = await listLocations(u, id);
  const owners = await q<{ id: string; email: string; name: string }>("select id, email, name from users where org_id = $1 and role = 'org_owner' order by email", [id]);
  const menus = await menusFor(id);
  const formOrgs = await storeFormOrgs(u, id);
  const here = `/admin/orgs/${id}`;
  const createMenu = <CreateMenuButton orgId={org.id} orgName={org.name} locations={locations.map((l) => ({ id: l.id, name: l.name }))} from={here} secondary />;
  const screens = locations.reduce((a, l) => a + l.screens, 0);
  const online = locations.reduce((a, l) => a + l.online, 0);

  return (
    <>
      <PageHead
        crumb={<><Link href="/admin">Home</Link><i>/</i><span>{org.name}</span></>}
        title={org.name}
        sub={`Customer since ${new Date(org.created_at).toLocaleDateString("en-US", { month: "long", year: "numeric" })}`}
        actions={<><OrgActions org={org} /><CreateLocationButton orgs={formOrgs} /></>}
      />
      <Tiles>
        <Tile label="Stores" value={locations.length} />
        <Tile label="TVs connected" value={screens} />
        <Tile label="Online now" value={online} tone={screens === 0 ? undefined : online < screens ? "bad" : "ok"} />
        <Tile label="Menus" value={menus.length} />
      </Tiles>

      <Section title="Stores">
        <LocationsTable rows={locations} showOrg={false} search={locations.length > 6} emptyAction={<CreateLocationButton orgs={formOrgs} secondary />} />
      </Section>

      <Section title="Menus" sub="Franchise-wide menus can go on any store's screens. You can edit any of them on the owner's behalf."
        aside={<><Link className="link" href={`/admin/prices?org=${org.id}`}>Franchise prices</Link>{menus.length > 0 && createMenu}</>}>
        <MenusTable rows={menus} from={here} canDelete={() => true} emptyAction={createMenu} />
      </Section>

      <Section title="Owner logins" sub="Franchise owners see every store of this brand." aside={<><Link className="link" href="/admin/team">Manage on Team</Link><AddLoginButton role="org_owner" orgId={org.id} label="Add owner login" /></>}>
        {owners.length === 0 ? <p className="muted">No owner logins yet.</p> : (
          <ul className="list">{owners.map((o) => <li key={o.id}><b>{o.name || o.email}</b>{o.name && <span className="muted"> · {o.email}</span>}</li>)}</ul>
        )}
      </Section>
    </>
  );
}
