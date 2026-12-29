import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { menuCards } from "@/lib/queries";
import { StoreHead } from "@/components/StoreHead";
import { MenuCards } from "@/components/MenuCards";
import { CreateMenuButton } from "@/components/forms";

/** Every menu a store can show: its own and the franchise's. */
export default async function StoreMenusPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const org = (await q1<{ name: string }>("select name from organizations where id = $1", [loc.org_id]))!;
  const [menus, tvs] = await Promise.all([
    menuCards(loc.org_id, loc.id),
    q<{ id: string; name: string; menu_id: string | null; claimed: boolean }>("select id, name, menu_id, (token_hash is not null) as claimed from screens where location_id = $1 order by name, created_at", [loc.id]),
  ]);
  const manager = u.role === "location_manager";
  const here = `/admin/locations/${loc.id}/menus`;
  const create = (card?: boolean) => (
    <CreateMenuButton orgId={loc.org_id} orgName={org.name} locations={[{ id: loc.id, name: loc.name }]} defaultLocationId={loc.id}
      lockedLocationId={manager ? loc.id : undefined} from={here} card={card} />
  );
  return (
    <>
      <StoreHead u={u} loc={loc} on="menus" actions={<><Link className="btn secondary" href={`/admin/locations/${loc.id}/import`}>Import current menu</Link>{create()}</>} />
      <MenuCards menus={menus} from={here} create={create(true)} ownStore={manager ? loc.id : undefined}
        tvs={tvs.map((t) => ({ ...t, location_id: loc.id, store: loc.name }))} />
    </>
  );
}
