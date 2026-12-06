import Link from "next/link";
import { LiveRefresh } from "@/components/LiveRefresh";
import { requireUser } from "@/lib/auth";
import { listTvs } from "@/lib/tvs";
import { PageHead } from "@/components/page";
import { TvList } from "@/components/TvList";

export const dynamic = "force-dynamic";

/** Every TV in the user's stores, offline ones first: the home page's *TVs offline* tile opens it. */
export default async function TvsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const u = await requireUser();
  const rows = await listTvs(u);
  const show = (await searchParams).show;
  const down = rows.filter((r) => !r.online).length;
  return (
    <>
      <PageHead title="TVs" crumb={<Link href="/admin">Home</Link>} actions={<LiveRefresh button />}
        sub={down ? `${down} of ${rows.length} TV${rows.length === 1 ? " is" : "s are"} offline. Open a TV's diagnostic log to see why.` : `All ${rows.length} TV${rows.length === 1 ? " is" : "s are"} online.`} />
      <TvList rows={rows} showOrg={u.role === "platform_admin"} initial={show === "all" || (!show && down === 0) ? "all" : "offline"} />
    </>
  );
}
