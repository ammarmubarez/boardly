import { redirect } from "next/navigation";
import { LiveRefresh } from "@/components/LiveRefresh";
import { requireUser } from "@/lib/auth";
import { listLocations, listScreensTree, storeFormOrgs, treeMenus } from "@/lib/queries";
import { StoreTree } from "@/components/StoreTree";
import { CreateLocationButton } from "@/components/forms";
import { PageHead } from "@/components/page";

export default async function LocationsPage() {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}`);
  if (u.role === "org_owner") redirect(`/admin/orgs/${u.org_id}`);
  const [rows, screens, orgs, menus] = await Promise.all([listLocations(u), listScreensTree(u), storeFormOrgs(u), treeMenus(u)]);
  const admin = u.role === "platform_admin";
  const action = <CreateLocationButton orgs={orgs} />;
  const tvs = rows.reduce((n, l) => n + l.screens, 0);
  return (
    <>
      <PageHead title="Stores"
        sub={`${admin ? `${orgs.length} franchise${orgs.length === 1 ? "" : "s"} · ` : ""}${rows.length} store${rows.length === 1 ? "" : "s"} · ${tvs} TV${tvs === 1 ? "" : "s"}`}
        actions={action} />
      <LiveRefresh />
      <StoreTree orgs={orgs.map(({ id, name }) => ({ id, name }))} stores={rows} screens={screens} showOrg={admin} emptyAction={action} menus={menus} formOrgs={orgs} />
    </>
  );
}
