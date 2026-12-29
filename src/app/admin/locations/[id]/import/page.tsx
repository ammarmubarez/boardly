import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { StoreHead } from "@/components/StoreHead";
import { ImportWizard } from "@/components/ImportWizard";
import { PROVIDER_NAME, type Provider } from "@/lib/pos";
import { aiFor } from "@/lib/ai-config";
import { isId } from "@/lib/ids";

/**
 * Import a store's current menu: the files from their TV's USB stick (pictures, PDF, videos) or photos of the TV,
 * a menu list or HTML design from someone's own AI, or the point of sale's items. See ImportWizard.
 */
export default async function ImportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ asset?: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  const { asset } = await searchParams;
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const org = (await q1<{ name: string }>("select name from organizations where id = $1", [loc.org_id]))!;
  const pos = loc.pos_connection_id
    ? await q1<{ id: string; provider: Provider; catalog: any[] }>("select id, provider, catalog from pos_connections where id = $1", [loc.pos_connection_id])
    : null;
  const screens = await q<{ id: string; name: string; menu_id: string | null }>(
    "select id, name, menu_id from screens where location_id = $1 order by name, created_at", [loc.id]);
  const catalog = (pos?.catalog ?? []).map((i: any) => ({
    name: String(i.name ?? ""), category: String(i.category ?? ""),
    variations: (i.variations ?? []).map((v: any) => ({ name: String(v.name ?? ""), cents: typeof v.cents === "number" ? v.cents : null })),
  }));
  // reading pictures needs AI (the store's own key, or Boardly's); the other ways in don't
  const aiReady = !!(await aiFor(loc.org_id, loc.id));
  // a picture of a menu to rebuild, handed over from the editor: only one of this franchise's own pictures
  const start = asset && isId(asset)
    ? await q1<{ id: string; filename: string }>("select id, filename from assets where id = $1 and org_id = $2 and mime like 'image/%'", [asset, loc.org_id])
    : null;
  return (
    <>
      <StoreHead u={u} loc={loc} on="menus" inside="Import their current menu" sub="Boardly rebuilds the menu the store has now as one you can edit, with prices that can follow the point of sale." />
      <ImportWizard
        store={{ id: loc.id, name: loc.name, brand: org.name, orgId: loc.org_id, defaultMenuId: loc.default_menu_id ?? null }}
        pos={pos ? { id: pos.id, name: PROVIDER_NAME[pos.provider] ?? "Square", catalog } : null}
        screens={screens}
        aiReady={aiReady}
        start={start ? { assetId: start.id, name: start.filename } : null}
      />
    </>
  );
}
