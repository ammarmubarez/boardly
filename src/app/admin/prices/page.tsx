import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { currentOrg } from "@/lib/current-org";
import { listLocations } from "@/lib/queries";
import { priceList } from "@/lib/price-list";
import { aiFor } from "@/lib/ai-config";
import { Empty, PageHead } from "@/components/page";
import { PriceBoard } from "@/components/PriceBoard";
import { StorePrices } from "@/components/StorePrices";

/** Prices: every item once, with what every store charges and who differs; or what one store charges. */
export default async function PricesPage({ searchParams }: { searchParams: Promise<{ org?: string; store?: string }> }) {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}/prices`);
  const wanted = await searchParams;
  const orgId = (u.role === "platform_admin" && wanted.org) || (await currentOrg()).org?.id;
  if (!orgId) redirect("/admin");
  const stores = (await listLocations(u, orgId)).map(({ id, name, org_id }) => ({ id, name, org_id }));
  const store = stores.length === 1 ? stores[0] : stores.find((s) => s.id === wanted.store);
  const list = store ? null : await priceList(u, orgId);
  const pick = stores.map(({ id, name }) => ({ id, name }));
  return (
    <>
      <PageHead title="Prices" sub={store ? `What ${store.name} charges. Press a price to change it.` : "What every store charges. Press a price to change it everywhere, or an item to charge something else at one store."} />
      {store ? <StorePrices u={u} loc={store} pick={pick} />
        : list?.items.length ? <PriceBoard key="all" list={list} pick={pick} ai={!!(await aiFor(orgId))} />
        : <Empty icon="menu" title="No prices yet" text="Add a menu with a price list and its prices show up here." />}
    </>
  );
}
