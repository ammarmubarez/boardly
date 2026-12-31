import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { menuCards } from "@/lib/queries";
import { StoreHead } from "@/components/StoreHead";
import { MenuCards } from "@/components/MenuCards";
import { registerName } from "@/lib/pos";
import { CreateMenuButton } from "@/components/forms";
import { PhotoToMenuButton } from "@/components/PhotoToMenu";

/** Every menu a store can show: its own and the ones every store shares. */
export default async function StoreMenusPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const org = (await q1<{ name: string }>("select name from organizations where id = $1", [loc.org_id]))!;
  const manager = u.role === "location_manager";
  const [menus, tvs, stores] = await Promise.all([
    menuCards(loc.org_id, loc.id),
    // the other stores' TVs too, except for a store manager: a shared menu says where else it is
    q<{ id: string; name: string; location_id: string; store: string; menu: string | null; claimed: boolean }>(
      `select s.id, s.name, s.location_id, l.name as store, coalesce(s.menu_id, l.default_menu_id) as menu, (s.token_hash is not null) as claimed
         from screens s join locations l on l.id = s.location_id
        where l.org_id = $1 and ($2::uuid is null or l.id = $2) order by l.name, s.name, s.created_at`, [loc.org_id, manager ? loc.id : null]),
    manager ? [] : q<{ id: string; name: string }>("select id, name from locations where org_id = $1 and id <> $2 order by name", [loc.org_id, loc.id]),
  ]);
  const register = await registerName(loc.pos_connection_id);
  const here = `/admin/locations/${loc.id}/menus`;
  const create = (card?: boolean) => (
    <CreateMenuButton orgId={loc.org_id} orgName={org.name} register={register} locations={[{ id: loc.id, name: loc.name }]} defaultLocationId={loc.id}
      lockedLocationId={manager ? loc.id : undefined} from={here} card={card} />
  );
  return (
    <>
      <StoreHead u={u} loc={loc} on="menus" actions={<><PhotoToMenuButton orgId={loc.org_id} locationId={loc.id} /><Link className="btn secondary" href={`/admin/locations/${loc.id}/import`}>Import current menu</Link>{create()}</>} />
      <MenuCards menus={menus} from={here} create={create(true)} manager={manager} tvs={tvs} others={stores} store={{ id: loc.id, name: loc.name }} />
    </>
  );
}
