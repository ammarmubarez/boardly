import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { currentOrg } from "@/lib/current-org";
import { listLocations, listScreensTree, menuCards } from "@/lib/queries";
import { CreateMenuButton } from "@/components/forms";
import { MenuCards } from "@/components/MenuCards";
import { PageHead } from "@/components/page";

/** Every menu of the franchise: the ones for all its stores and each store's own. */
export default async function MenusPage() {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}/menus`);
  const { org } = await currentOrg();
  if (!org) redirect("/admin");
  const [menus, stores, screens] = await Promise.all([menuCards(org.id), listLocations(u, org.id), listScreensTree(u, org.id)]);
  const names = new Map(stores.map((s) => [s.id, s.name]));
  const create = (card?: boolean) => <CreateMenuButton orgId={org.id} orgName={org.name} locations={stores.map((l) => ({ id: l.id, name: l.name }))} from="/admin/menus" card={card} />;
  return (
    <>
      <PageHead title="Menus" sub={org.name} actions={create()} />
      <MenuCards menus={menus} stores={stores.map(({ id, name }) => ({ id, name }))} from="/admin/menus" create={create(true)}
        tvs={screens.map((t) => ({ id: t.id, name: t.name, location_id: t.location_id, store: names.get(t.location_id) ?? "", menu_id: t.menu_id, claimed: t.claimed }))} />
    </>
  );
}
