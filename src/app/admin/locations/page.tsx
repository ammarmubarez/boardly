import { redirect } from "next/navigation";
import { LiveRefresh } from "@/components/LiveRefresh";
import { requireUser } from "@/lib/auth";
import { currentOrg } from "@/lib/current-org";
import { listLocations, storeFormOrgs, treeMenus } from "@/lib/queries";
import { CreateLocationButton } from "@/components/forms";
import { StoresTable } from "@/components/StoresTable";
import { PageHead } from "@/components/page";
import { AddStoresButton } from "@/components/AddStores";
import { PhotoToMenuButton } from "@/components/PhotoToMenu";
import { BrandKitSettings } from "@/components/BrandKitSettings";
import { PriceDriftPanel } from "@/components/GrowthTools";

/** An owner's stores. Boardly's team has them on Franchises, each company's under it. */
export default async function StoresPage({ searchParams }: { searchParams: Promise<{ franchise?: string }> }) {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}`);
  const { org } = await currentOrg();
  if (!org) redirect("/admin");
  if (u.role === "platform_admin") redirect(`/admin/franchises?open=${encodeURIComponent((await searchParams).franchise || org.id)}`);
  const [rows, orgs, menus] = await Promise.all([listLocations(u, org.id), storeFormOrgs(u, org.id), treeMenus(u, org.id)]);
  const add = <CreateLocationButton orgs={orgs} orgId={org.id} />;
  return (
    <>
      <PageHead
        title="Stores"
        sub={org.name}
        actions={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <PhotoToMenuButton orgId={org.id} />
            {orgs[0] && <AddStoresButton org={orgs[0]} />}
            {add}
          </div>
        }
      />
      <LiveRefresh every={20} />
      <StoresTable orgs={orgs} rows={rows} menus={menus} emptyAction={add} />
      <PriceDriftPanel orgId={org.id} />
      <BrandKitSettings orgId={org.id} />
    </>
  );
}
