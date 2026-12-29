import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { currentOrg } from "@/lib/current-org";
import { listLocations, priceBook } from "@/lib/queries";
import { aiFor } from "@/lib/ai-config";
import { Empty, PageHead } from "@/components/page";
import { PriceBoard } from "@/components/PriceBoard";
import { StorePrices } from "@/components/StorePrices";
import { PriceScope } from "@/components/PriceScope";

/** Prices: what every store charges, or one store's, picked at the top. */
export default async function PricesPage({ searchParams }: { searchParams: Promise<{ org?: string; store?: string }> }) {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}/prices`);
  const wanted = await searchParams;
  const orgId = (u.role === "platform_admin" && wanted.org) || (await currentOrg()).org?.id;
  if (!orgId) redirect("/admin");
  const stores = await listLocations(u, orgId);
  const store = stores.find((s) => s.id === wanted.store);
  const book = store ? null : await priceBook(u, orgId);
  const shared = !!book?.menus.some((m) => m.entries.length);
  return (
    <>
      <PageHead title="Prices" sub={store ? `What ${store.name} charges` : "What every store charges, unless a store has its own price"}
        actions={stores.length > 0 && <PriceScope stores={stores.map(({ id, name }) => ({ id, name }))} current={store?.id ?? ""} />} />
      {store ? <StorePrices u={u} loc={store} />
        : shared ? <PriceBoard book={book!} ai={!!(await aiFor(orgId))} />
        : <Empty icon="menu" title="No shared prices yet" text={stores.length ? "Prices on a menu made for every store show up here. For a menu made for one store, pick that store at the top." : "Add a menu with a price list and its prices show up here."} />}
    </>
  );
}
