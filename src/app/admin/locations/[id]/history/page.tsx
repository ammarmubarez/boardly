import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { historyFilters, listActivity } from "@/lib/activity";
import { PageHead } from "@/components/page";
import { StoreTabs } from "@/components/StoreTabs";
import { History } from "@/components/History";

/** One store's history: changes to its menus, prices, screens and details, with Undo. */
export default async function StoreHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const org = (await q1<{ name: string }>("select name from organizations where id = $1", [loc.org_id]))!;
  const [initial, filters] = await Promise.all([listActivity(u, { storeId: loc.id }), historyFilters(u, { storeId: loc.id })]);
  return (
    <>
      <PageHead
        crumb={<>
          {u.role === "platform_admin" && <><Link href="/admin">Home</Link><i>/</i><Link href={`/admin/orgs/${loc.org_id}`}>{org.name}</Link><i>/</i></>}
          {u.role === "org_owner" && <><Link href={`/admin/orgs/${loc.org_id}`}>{org.name}</Link><i>/</i></>}
          <Link href={`/admin/locations/${loc.id}`}>{loc.name}</Link><i>/</i><span>History</span>
        </>}
        title={loc.name}
        sub={[org.name, [loc.address, loc.city, loc.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
      />
      <StoreTabs id={loc.id} on="history" />
      <History initial={initial} fixed={{ store: loc.id }} filters={filters} showStore={false} />
    </>
  );
}
