import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { currentOrg } from "@/lib/current-org";
import { q1 } from "@/lib/db";
import { historyFilters, listActivity } from "@/lib/activity";
import { PageHead } from "@/components/page";
import { History } from "@/components/History";

/** Every change the signed-in person may see: the franchise's, or the store's (managers). `?all=1`: every franchise's (admins). */
export default async function HistoryPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const u = await requireUser();
  const all = u.role === "platform_admin" && !!(await searchParams).all;
  const { org: current, orgs } = await currentOrg();
  const org = u.role === "platform_admin" && !all ? current : null;
  const only = org ? { orgId: org.id } : {};
  const [initial, filters] = await Promise.all([listActivity(u, only), historyFilters(u, only)]);
  const store = u.role === "location_manager" ? (await q1<{ name: string }>("select name from locations where id = $1", [u.location_id]))?.name : null;
  return (
    <>
      <PageHead title={all ? "History of every franchise" : "History"} sub={`Every change${store ? ` at ${store}` : org ? ` at ${org.name}` : ""} and who made it. Undo puts a change back.`}
        actions={u.role === "platform_admin" && orgs.length > 1 && <Link className="btn secondary" href={all ? "/admin/history" : "/admin/history?all=1"}>{all && current ? `Only ${current.name}` : "Every franchise"}</Link>} />
      <History initial={initial} fixed={org ? { org: org.id } : {}} filters={filters} showStore={u.role !== "location_manager"} />
    </>
  );
}
