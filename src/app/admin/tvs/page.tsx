import { redirect } from "next/navigation";
import { LiveRefresh } from "@/components/LiveRefresh";
import { requireUser } from "@/lib/auth";
import { currentOrg } from "@/lib/current-org";
import { listTvs } from "@/lib/tvs";
import { PageHead } from "@/components/page";
import { TvList } from "@/components/TvList";
import { TvViews } from "@/components/TvViews";

export const dynamic = "force-dynamic";

/** Home's list view: every TV with its store, box, serial number and MAC address, offline ones first. */
export default async function TvsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const u = await requireUser();
  const { org } = await currentOrg();
  if (!org) redirect("/admin");
  const rows = await listTvs(u, org.id);
  const down = rows.filter((r) => !r.online).length;
  return (
    <>
      <PageHead title="TV list" sub={org.name} actions={<><LiveRefresh button />{u.role !== "location_manager" && <TvViews on="list" />}</>} />
      <TvList rows={rows} initial={(await searchParams).show === "offline" && down ? "offline" : "all"} />
    </>
  );
}
