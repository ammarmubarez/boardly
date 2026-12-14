import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { listLocations, storeFormOrgs } from "@/lib/queries";
import { PageHead } from "@/components/page";
import { AddTeamLogin, TeamTable, type TeamRow } from "@/components/Team";

/** Everyone who can sign in: one login per person, for a whole franchise or for one store. */
export default async function TeamPage() {
  const u = await requireUser();
  if (u.role === "location_manager") redirect("/admin");
  const admin = u.role === "platform_admin";
  const rows = await q<TeamRow>(
    `select u.id, u.name, u.email, u.avatar_color, u.role, u.org_id, o.name as org_name, u.location_id, l.name as location_name,
            u.must_change_password, u.last_login_at, u.manage_files
       from users u
       join organizations o on o.id = u.org_id
       left join locations l on l.id = u.location_id
      where u.role in ('org_owner', 'location_manager') ${admin ? "" : "and u.org_id = $1"}
      order by o.name, (u.role = 'org_owner') desc, l.name nulls first, lower(coalesce(nullif(u.name, ''), u.email))`,
    admin ? [] : [u.org_id],
  );
  const stores = (await listLocations(u)).map((l) => ({ id: l.id, name: l.name, org_id: l.org_id }));
  const orgs = (await storeFormOrgs(u)).map(({ id, name }) => ({ id, name }));
  const team = rows.map((r) => ({ ...r, last_login_at: r.last_login_at && new Date(r.last_login_at).toISOString() }));
  return (
    <>
      <PageHead title="Team"
        sub={admin ? "One login per person. Owners see every store of their franchise; managers see only their store."
          : "One login per person. Owners see every store; managers see only their own store."}
        actions={<AddTeamLogin orgs={orgs} stores={stores} showOrg={admin} />} />
      <TeamTable rows={team} me={u.id} orgs={orgs} stores={stores} showOrg={admin} />
    </>
  );
}
