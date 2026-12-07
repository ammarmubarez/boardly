import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { menusFor, when } from "@/lib/queries";
import { MenuThumb } from "@/components/MenuThumb";
import { PageHead } from "@/components/page";
import { StoreTabs } from "@/components/StoreTabs";
import { CreateMenuButton, MenuRowActions } from "@/components/forms";

const W = 320;

/** Every menu a store can show (its own and the franchise's), as cards with a preview, plus a "New menu" card. */
export default async function StoreMenusPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const org = (await q1<{ name: string }>("select name from organizations where id = $1", [loc.org_id]))!;
  const menus = await menusFor(loc.org_id, loc.id);
  // which of this store's TVs show each menu (their own pick, or the store default)
  const screens = await q<{ name: string; menu: string | null }>(
    `select s.name, coalesce(s.menu_id, l.default_menu_id) as menu from screens s join locations l on l.id = s.location_id
      where s.location_id = $1 order by s.name, s.created_at`, [loc.id]);
  const canManage = u.role !== "location_manager";
  const here = `/admin/locations/${loc.id}/menus`;
  const own = menus.filter((m) => m.location_id === loc.id).length;
  const create = (card?: boolean) => (
    <CreateMenuButton orgId={loc.org_id} orgName={org.name} locations={[{ id: loc.id, name: loc.name }]} defaultLocationId={loc.id}
      lockedLocationId={canManage ? undefined : loc.id} from={here} card={card} />
  );

  return (
    <>
      <PageHead
        crumb={<>
          {u.role === "platform_admin" && <><Link href="/admin">Home</Link><i>/</i><Link href={`/admin/orgs/${loc.org_id}`}>{org.name}</Link><i>/</i></>}
          {u.role === "org_owner" && <><Link href={`/admin/orgs/${loc.org_id}`}>{org.name}</Link><i>/</i></>}
          <Link href={`/admin/locations/${loc.id}`}>{loc.name}</Link><i>/</i><span>Menus</span>
        </>}
        title={loc.name}
        sub={`${menus.length} menu${menus.length === 1 ? "" : "s"}: ${own} made for this store, ${menus.length - own} from ${org.name} for every store`}
        actions={<><Link className="btn secondary" href={`/admin/locations/${loc.id}/import`}>Import their current menu</Link>{create()}</>}
      />
      <StoreTabs id={loc.id} on="menus" />
      <div className="mcards">
        {menus.map((m) => {
          const href = `/editor/${m.id}?from=${encodeURIComponent(here)}`;
          const first = m.design?.slides?.[0];
          const n = m.design?.slides?.length ?? 0;
          const on = screens.filter((s) => s.menu === m.id).map((s) => s.name);
          return (
            <article key={m.id} className="mcard">
              <Link href={href} className="mcard-pic" aria-label={`Open ${m.name} in the editor`}>
                {first ? <MenuThumb slide={first} screen={m.design?.screen} w={W} /> : <span className="muted">Empty</span>}
              </Link>
              <div className="mcard-body">
                <div className="mcard-title">
                  <span className="mcard-name"><Link href={href} className="rowlink"><b>{m.name}</b></Link>
                    {m.id === loc.default_menu_id && <span className="pill on">Store default</span>}</span>
                  <MenuRowActions menu={m} href={href} canDelete={canManage || m.location_id === loc.id} />
                </div>
                <small className="muted">{m.location_id ? "Only this store" : `All ${org.name} stores`} · {n} slide{n === 1 ? "" : "s"} · updated {when(m.updated_at)}</small>
                <small className={on.length ? "mcard-on" : "muted"}>{on.length ? `On ${on.slice(0, 4).join(", ")}${on.length > 4 ? ` and ${on.length - 4} more` : ""}` : "Not on a TV here"}</small>
                <Link className="btn secondary sm mcard-open" href={href}>Open editor</Link>
              </div>
            </article>
          );
        })}
        {create(true)}
      </div>
    </>
  );
}
