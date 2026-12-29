import { notFound } from "next/navigation";
import { LiveRefresh } from "@/components/LiveRefresh";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { listScreensTree, treeMenus } from "@/lib/queries";
import { localToolsEnabled } from "@/lib/adb";
import { registerName } from "@/lib/pos";
import { ConnectTvButton, CreateMenuButton, EditLocationButton } from "@/components/forms";
import { StoreHead } from "@/components/StoreHead";
import { OfflineBanner } from "@/components/OfflineBanner";
import { TvWall } from "@/components/TvWall";

/** A store: its TVs, as pictures of what they show. Everything set once is on its Settings tab. */
export default async function StorePage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  let loc: any;
  // the PIN's hash never goes to the browser
  try { const { tv_pin_hash: _h, ...rest } = await getLocationFor(u, id); loc = rest; } catch (e) { if (e instanceof HttpError) notFound(); throw e; }

  const org = (await q1<{ name: string }>("select name from organizations where id = $1", [loc.org_id]))!;
  const [tvs, all] = await Promise.all([
    listScreensTree(u, loc.org_id).then((r) => r.filter((s) => s.location_id === loc.id)),
    treeMenus(u, loc.org_id),
  ]);
  const menus = all.filter((m) => !m.location_id || m.location_id === loc.id);
  const canManage = u.role !== "location_manager";
  const register = await registerName(loc.pos_connection_id);
  const here = `/admin/locations/${loc.id}`;
  const claimed = tvs.filter((s) => s.claimed).length;
  const connect = (look: { secondary?: boolean; card?: boolean } = {}) => (
    <ConnectTvButton locationId={loc.id} menus={menus} defaultMenuId={loc.default_menu_id} canInstall={localToolsEnabled() && canManage} {...look}
      screens={tvs.map((x) => ({ id: x.id, name: x.name, claimed: x.claimed }))} />
  );
  const edit = (label: string) => <EditLocationButton loc={loc} menus={menus} canDelete={false} redirect="/admin/locations" label={label} />;
  const steps = [
    { done: !!(loc.address && loc.city), title: "Add the store's address", text: "So your team can tell stores apart.", action: canManage && edit("Add address") },
    { done: !!loc.default_menu_id || tvs.some((s) => s.menu_id), title: "Choose a menu", text: "Pick one of your menus for this store, or make a new one.",
      action: <>{canManage && menus.length > 0 && edit("Pick a menu")}
        <CreateMenuButton orgId={loc.org_id} orgName={org.name} register={register} locations={[{ id: loc.id, name: loc.name }]} defaultLocationId={loc.id} lockedLocationId={canManage ? undefined : loc.id} from={here} secondary /></> },
    { done: claimed > 0, title: "Connect a TV", text: "Open the Boardly app on the TV and type the code it shows.", action: connect({ secondary: true }) },
  ];
  const done = steps.filter((x) => x.done).length;

  return (
    <>
      <StoreHead u={u} loc={loc} on="tvs" actions={connect()} />
      <LiveRefresh />
      <OfflineBanner scope={{ locationId: loc.id }} links={false} />

      {done < steps.length && (
        <section className="setup" aria-label="Store setup">
          <div className="setup-head">
            <div><h2>Set up {loc.name}</h2><p>{done} of {steps.length} done</p></div>
            <div className="meter" aria-hidden><i style={{ width: `${(done / steps.length) * 100}%` }} /></div>
          </div>
          <ol className="setup-steps">
            {steps.map((st, i) => (
              <li key={i} className={st.done ? "done" : ""}>
                <span className="tick" aria-hidden>{st.done ? "✓" : i + 1}</span>
                <div><b>{st.title}</b>{!st.done && <p>{st.text}</p>}</div>
                {!st.done && st.action && <div className="setup-act">{st.action}</div>}
              </li>
            ))}
          </ol>
        </section>
      )}

      <TvWall stores={[loc]} tvs={tvs} menus={menus} from={here} add={connect({ card: true })} manager={!canManage} />
    </>
  );
}
