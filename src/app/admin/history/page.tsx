import { requireUser } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { historyFilters, listActivity } from "@/lib/activity";
import { PageHead } from "@/components/page";
import { History } from "@/components/History";

/** Every change the signed-in person may see: all franchises (admins), the franchise (owners) or the store (managers). */
export default async function HistoryPage() {
  const u = await requireUser();
  const [initial, filters] = await Promise.all([listActivity(u), historyFilters(u)]);
  const store = u.role === "location_manager" ? (await q1<{ name: string }>("select name from locations where id = $1", [u.location_id]))?.name : null;
  return (
    <>
      <PageHead title="History"
        sub={store ? `Every change made to ${store}'s menus, prices and screens, by you, your franchise owner or the Boardly team. Undo puts a change back.`
          : "Every change to menus, prices, stores and screens, and who made it. Undo puts a change back — store managers can undo changes at their own store."} />
      <History initial={initial} fixed={{}} filters={filters} showStore={u.role !== "location_manager"} />
    </>
  );
}
