import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { historyFilters, listActivity } from "@/lib/activity";
import { PageHead } from "@/components/page";
import { FranchiseTabs } from "@/components/FranchiseTabs";
import { History } from "@/components/History";

/** Everything changed across a franchise's stores, by whom, with Undo. */
export default async function FranchiseHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  if (u.role === "location_manager" || (u.role === "org_owner" && u.org_id !== id)) notFound();
  const org = await q1<{ id: string; name: string }>("select id, name from organizations where id = $1", [id]);
  if (!org) notFound();
  const [initial, filters] = await Promise.all([listActivity(u, { orgId: org.id }), historyFilters(u, { orgId: org.id })]);
  return (
    <>
      <PageHead
        crumb={u.role === "platform_admin" ? <><Link href="/admin">Home</Link><i>/</i><Link href={`/admin/orgs/${org.id}`}>{org.name}</Link><i>/</i><span>History</span></> : undefined}
        title={org.name}
        sub={`Every change at ${org.name}'s stores and who made it. Undo puts a change back.`} />
      <FranchiseTabs id={org.id} on="history" />
      <History initial={initial} fixed={{ org: org.id }} filters={filters} showStore />
    </>
  );
}
