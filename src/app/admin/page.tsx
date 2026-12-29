import Link from "next/link";
import { redirect } from "next/navigation";
import { LiveRefresh } from "@/components/LiveRefresh";
import { requireUser } from "@/lib/auth";
import { currentOrg } from "@/lib/current-org";
import { listLocations, listScreensTree, storeFormOrgs, treeMenus } from "@/lib/queries";
import { tvsNeedingOk } from "@/lib/tvs";
import { usage } from "@/lib/usage";
import { CreateLocationButton, CreateMenuButton, CreateOrgButton } from "@/components/forms";
import { Empty, PageHead } from "@/components/page";
import { OfflineBanner } from "@/components/OfflineBanner";
import { TvViews } from "@/components/TvViews";
import { TvWall } from "@/components/TvWall";
import { UsageBanner } from "@/components/Usage";

/** how many stores Home draws; the rest are on the Stores page */
const STORES_SHOWN = 12;

/** Home: every TV of the franchise as a picture of what it's showing, and anything that needs doing. */
export default async function Home() {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}`);
  const { org } = await currentOrg();
  // what running Boardly uses against the hosting plans: only the Boardly team sees it, and here only when it's nearly used up
  const meters = u.role === "platform_admin" ? await usage() : null;
  if (!org) return (
    <>
      <PageHead title="Welcome to Boardly" />
      <Empty icon="org" title="No franchises yet" text="Create the first brand and give its owner a login." action={<CreateOrgButton />} />
    </>
  );
  const [stores, tvs, menus, formOrgs, needOk] = await Promise.all([
    listLocations(u, org.id), listScreensTree(u, org.id), treeMenus(u, org.id), storeFormOrgs(u, org.id), tvsNeedingOk(org.id)]);
  const connected = stores.reduce((n, s) => n + s.screens, 0), online = stores.reduce((n, s) => n + s.online, 0);
  const down = connected - online;
  // stores with TVs come first, and with many stores the ones with a TV off before the rest
  const many = stores.length > STORES_SHOWN;
  const shown = [...stores].sort((a, b) => (many ? (b.screens - b.online) - (a.screens - a.online) : 0) || +(b.screens > 0) - +(a.screens > 0)).slice(0, STORES_SHOWN);
  const ids = new Set(shown.map((s) => s.id));
  const tvsShown = tvs.filter((t) => ids.has(t.location_id));
  const used = new Set([...tvsShown.map((t) => t.menu_id), ...shown.map((s) => s.default_menu_id)]);

  return (
    <>
      <PageHead
        title={!connected ? "Your TVs" : down ? `${down} of ${connected} TVs ${down === 1 ? "is" : "are"} offline` : connected === 1 ? "Your TV is on" : `All ${connected} TVs are on`}
        sub={stores.length ? `${org.name} · ${stores.length} store${stores.length === 1 ? "" : "s"}` : org.name}
        actions={stores.length > 0 && <>
          {connected > 0 && <TvViews on="wall" />}
          <CreateMenuButton orgId={org.id} orgName={org.name} locations={stores.map((l) => ({ id: l.id, name: l.name }))} from="/admin" />
        </>} />
      <LiveRefresh every={20} />
      <OfflineBanner scope={{ orgId: org.id }} />
      {meters && <UsageBanner meters={meters} />}
      {needOk > 0 && (
        <div className="todo">
          <span><b>{needOk === 1 ? "1 TV needs" : `${needOk} TVs need`} an OK to update the Boardly app.</b> Someone at the store presses it once on the remote.</span>
          <Link className="btn secondary sm" href={`/admin/orgs/${org.id}/tv#tvs`}>See {needOk === 1 ? "it" : "them"}</Link>
        </div>
      )}
      {stores.length === 0
        ? <Empty icon="store" title="Add your first store" text="Then connect its TVs and choose what each one shows." action={<CreateLocationButton orgs={formOrgs} orgId={org.id} />} />
        // every menu goes along (the pictures in Change menu), except with many stores: then only what the stores drawn here can show
        : <TvWall stores={shown} tvs={tvsShown} headings from="/admin"
            menus={many ? menus.filter((m) => !m.location_id || ids.has(m.location_id) || used.has(m.id)) : menus} />}
      {many && <p className="wall-more"><Link className="btn secondary" href="/admin/locations">See all {stores.length} stores</Link></p>}
    </>
  );
}
