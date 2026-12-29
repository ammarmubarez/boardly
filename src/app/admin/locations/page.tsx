import { redirect } from "next/navigation";
import { LiveRefresh } from "@/components/LiveRefresh";
import { requireUser } from "@/lib/auth";
import { currentOrg } from "@/lib/current-org";
import { listLocations, storeFormOrgs, treeMenus } from "@/lib/queries";
import { CreateLocationButton } from "@/components/forms";
import { StoresTable } from "@/components/StoresTable";
import { PageHead } from "@/components/page";

/** The franchise's stores. */
export default async function StoresPage() {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}`);
  const { org } = await currentOrg();
  if (!org) redirect("/admin");
  const [rows, orgs, menus] = await Promise.all([listLocations(u, org.id), storeFormOrgs(u, org.id), treeMenus(u, org.id)]);
  const add = <CreateLocationButton orgs={orgs} orgId={org.id} />;
  return (
    <>
      <PageHead title="Stores" sub={org.name} actions={add} />
      <LiveRefresh every={20} />
      <StoresTable rows={rows} menus={menus} emptyAction={add} />
    </>
  );
}
