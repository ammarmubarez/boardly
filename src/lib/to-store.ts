import { redirect } from "next/navigation";
import { requireUser } from "./auth";
import { currentOrg } from "./current-org";
import { listLocations } from "./queries";

/**
 * Menus, Prices and Files used to have a page for the whole franchise; they're tabs of each store now. An old address
 * (a bookmark) goes to that tab of the store it names, or of the only store there is, else to the list of stores.
 */
export async function toStoreTab(tab: "menus" | "prices" | "files", store?: string): Promise<never> {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}/${tab}`);
  const { org } = await currentOrg();
  const stores = org ? await listLocations(u, org.id) : [];
  const to = stores.find((s) => s.id === store) ?? (stores.length === 1 ? stores[0] : null);
  redirect(to ? `/admin/locations/${to.id}/${tab}` : "/admin/locations");
}
