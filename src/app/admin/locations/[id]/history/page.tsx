import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { historyFilters, listActivity } from "@/lib/activity";
import { StoreHead } from "@/components/StoreHead";
import { History } from "@/components/History";

/** One store's history: changes to its menus, prices, screens and details, with Undo. */
export default async function StoreHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const [initial, filters] = await Promise.all([listActivity(u, { storeId: loc.id }), historyFilters(u, { storeId: loc.id })]);
  return (
    <>
      <StoreHead u={u} loc={loc} on="history" />
      <History initial={initial} fixed={{ store: loc.id }} filters={filters} showStore={false} />
    </>
  );
}
