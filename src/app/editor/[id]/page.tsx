import { notFound } from "next/navigation";
import { requireUser, getMenuFor, HttpError, managesFiles } from "@/lib/auth";
import { isId } from "@/lib/ids";
import { q, q1 } from "@/lib/db";
import { draftOf } from "@/lib/drafts";
import { registerStores } from "@/lib/menu-register";
import { PROVIDER_NAME as REGISTERS } from "@/lib/pos";
import { withIds } from "@/lib/row-ids";
import MenuEditor from "./MenuEditor";
import { aiFor } from "@/lib/ai-config";
import { canManageAi } from "@/lib/ai-access";
import { PROVIDER_NAME } from "@/lib/ai-providers";

export const dynamic = "force-dynamic";

export default async function EditorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; tab?: string; store?: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  const { from, tab, store } = await searchParams;
  let menu: any;
  try { menu = await getMenuFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const org = await q1<{ name: string }>("select name from organizations where id = $1", [menu.org_id]);
  const loc = menu.location_id ? await q1<{ name: string }>("select name from locations where id = $1", [menu.location_id]) : null;

  // Back goes to the store / franchise page the editor was opened from; otherwise the menu's own store or Home.
  let back = { href: "/admin", label: "Home" };
  const fromStore = from?.match(/^\/admin\/locations\/([0-9a-f-]{36})(?:\/[a-z]+)?$/)?.[1];
  const fromOrg = from?.match(/^\/admin\/orgs\/([0-9a-f-]{36})(?:\/[a-z]+)?$/)?.[1];
  if (u.role !== "location_manager" && from === "/admin") {
    // Home, as it is
  } else if (fromStore) {
    const l = await q1<{ name: string }>("select name from locations where id = $1 and org_id = $2", [fromStore, menu.org_id]);
    if (l) back = { href: from!, label: l.name };
  } else if (fromOrg && u.role !== "location_manager" && fromOrg === menu.org_id) {
    back = { href: from!, label: org?.name ?? "Franchise" };
  } else if (u.role === "location_manager") {
    back = { href: `/admin/locations/${u.location_id}`, label: "My store" };
  } else if (menu.location_id && loc) {
    back = { href: `/admin/locations/${menu.location_id}`, label: loc.name };
  }

  // a store's own menu uses that store's AI key; a franchise-wide menu the franchise's
  const ai = await aiFor(menu.org_id, menu.location_id);
  // where a picture of a menu can be rebuilt (Import works per store): the menu's own store, or the franchise's stores
  const importStores = menu.location_id && loc
    ? [{ id: menu.location_id as string, name: loc.name }]
    : u.role === "location_manager"
      ? await q<{ id: string; name: string }>("select id, name from locations where id = $1 and org_id = $2", [u.location_id, menu.org_id])
      : await q<{ id: string; name: string }>("select id, name from locations where org_id = $1 order by name", [menu.org_id]);
  // the TVs showing this menu (as their store's own or chosen menu), for "Out of sync": which scene each starts with.
  // In each store, in the order of their names (as /api/device/config spreads them)
  const tvs = await q<{ id: string; name: string; storeId: string; store: string }>(
    `select s.id, s.name, l.id as "storeId", l.name as store
       from screens s join locations l on l.id = s.location_id
      where coalesce(s.menu_id, l.default_menu_id) = $1 and l.org_id = $2 and ($3::uuid is null or l.id = $3)
      order by lower(l.name), l.id, lower(s.name), s.created_at, s.id`,
    [menu.id, menu.org_id, u.role === "location_manager" ? u.location_id : null]);
  // the store it was opened for. On a menu other stores' TVs show too, Save asks whether they should change as well
  const at = menu.location_id ?? (u.role === "location_manager" ? u.location_id : store && isId(store) ? store : fromStore);
  const here = at ? await q1<{ id: string; name: string }>("select id, name from locations where id = $1 and org_id = $2", [at, menu.org_id]) : null;
  const others = new Set(tvs.filter((t) => t.storeId !== here?.id).map((t) => t.storeId)).size;
  menu.design = withIds(menu.design);
  const draft = await draftOf(menu);
  if (draft) draft.design = withIds(draft.design);
  // the stores whose register's items can go on this menu, the one it was opened for first
  const registers = await registerStores(u, menu), at1 = registers.find((r) => r.id === here?.id) ?? registers[0];
  return (
    <MenuEditor
      key={menu.id}
      draft={draft}
      menu={{ id: menu.id, name: menu.name, version: menu.version, design: menu.design, orgId: menu.org_id, locationId: menu.location_id }}
      filesHref={here && managesFiles(u) ? `/admin/locations/${here.id}/files` : null}
      share={!menu.location_id && here && others ? { id: here.id, name: here.name, others, from: from ?? `/admin/locations/${here.id}/menus` } : null}
      scopeLabel={loc ? `${org?.name} · ${loc.name} only` : `${org?.name} · all stores`}
      back={back}
      startTab={tab === "looks" ? "looks" : tab === "register" && at1 ? "register" : undefined}
      register={at1 ? { provider: REGISTERS[at1.provider] ?? "Square", store: at1.id } : null}
      importStores={importStores}
      tvs={tvs}
      ai={ai ? PROVIDER_NAME[ai.provider] : null}
      aiSetup={{
        href: canManageAi(u, menu.org_id) ? (menu.location_id ? `/admin/locations/${menu.location_id}/ai` : `/admin/orgs/${menu.org_id}/ai`) : null,
        scope: loc ? loc.name : org?.name ?? "this franchise",
        store: !!loc,
      }}
    />
  );
}
