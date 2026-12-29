import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { StoreHead } from "@/components/StoreHead";
import { ImportWizard } from "@/components/ImportWizard";
import { aiFor } from "@/lib/ai-config";
import { isId } from "@/lib/ids";
import { menuRegister } from "@/lib/menu-register";

/**
 * Import a store's current menu: the files from their TV's USB stick (pictures, PDF, videos) or photos of the TV,
 * a menu list or HTML design from someone's own AI, or the point of sale's items. See ImportWizard.
 */
export default async function ImportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ asset?: string; from?: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  const { asset, from: way } = await searchParams;
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const org = (await q1<{ name: string }>("select name from organizations where id = $1", [loc.org_id]))!;
  // the store's register: its dishes at the prices this store's boards show
  const reg = await menuRegister({ role: "location_manager", location_id: loc.id }, { id: "", org_id: loc.org_id, location_id: loc.id, design: { slides: [] } });
  const from = way === "html" ? "html" as const : way === "pos" && reg ? "pos" as const : null;
  const [inside, sub] = from === "pos" ? [`New menu from ${reg!.provider}`, `Boardly lays out the items you pick from ${reg!.provider}, and their prices stay up to date.`]
    : from === "html" ? ["Bring an HTML design", "It keeps its exact look, and each price in it becomes one you can change."]
    : ["Import their current menu", "Boardly rebuilds the menu the store has now as one you can edit, with prices that can follow the point of sale."];
  const screens = await q<{ id: string; name: string; menu_id: string | null }>(
    "select id, name, menu_id from screens where location_id = $1 order by name, created_at", [loc.id]);
  // reading pictures needs AI (the store's own key, or Boardly's); the other ways in don't
  const aiReady = !!(await aiFor(loc.org_id, loc.id));
  // a picture of a menu to rebuild, handed over from the editor: only one of this franchise's own pictures
  const start = asset && isId(asset)
    ? await q1<{ id: string; filename: string }>("select id, filename from assets where id = $1 and org_id = $2 and mime like 'image/%'", [asset, loc.org_id])
    : null;
  return (
    <>
      <StoreHead u={u} loc={loc} on="menus" inside={inside} sub={sub} />
      <ImportWizard
        store={{ id: loc.id, name: loc.name, brand: org.name, orgId: loc.org_id, defaultMenuId: loc.default_menu_id ?? null }}
        pos={reg ? { id: loc.pos_connection_id, name: reg.provider, dishes: reg.dishes } : null}
        from={from}
        screens={screens}
        aiReady={aiReady}
        start={start ? { assetId: start.id, name: start.filename } : null}
      />
    </>
  );
}
