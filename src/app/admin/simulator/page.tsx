import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { latestTvApp } from "@/lib/tv-app";
import { PageHead } from "@/components/page";
import { Simulator } from "./Simulator";

export const dynamic = "force-dynamic";

/** A pretend onn TV box running the real TV player, for trying changes without a TV nearby. Open to everyone signed in. */
export default async function SimulatorPage() {
  const u = await requireUser();
  const where = u.role === "platform_admin" ? "true" : u.role === "org_owner" ? "l.org_id = $1" : "l.id = $1";
  const param = u.role === "platform_admin" ? [] : u.role === "org_owner" ? [u.org_id] : [u.location_id];
  const stores = await q<{ id: string; name: string; enroll_code: string; franchise: string }>(
    `select l.id, l.name, l.enroll_code, o.name as franchise from locations l join organizations o on o.id = l.org_id
      where ${where} order by o.name, l.name limit 200`, param);
  return (
    <>
      <PageHead title="TV simulator"
        sub="A pretend onn TV box running the real Boardly TV app. Pair it with a store, then use the remote the way staff would: nothing here needs a TV nearby." />
      <Simulator stores={stores} latest={latestTvApp() ?? { versionCode: 5, versionName: "0.5.0" }} showFranchise={u.role === "platform_admin"} />
    </>
  );
}
