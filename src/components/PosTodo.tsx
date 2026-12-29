import Link from "next/link";
import { q1 } from "@/lib/db";
import { providerName, type Todo } from "@/lib/pos";

/**
 * What the store's register changed that someone should see: new items that no menu has, items it stopped selling, and
 * (on Prices) prices that look like one of its items but don't follow it yet. Counted by the sync, so this only reads it.
 */
export async function PosTodo({ storeId, prices }: { storeId: string; prices?: boolean }) {
  const c = await q1<{ provider: "square" | "clover"; todo: Todo }>("select c.provider, c.todo from locations l join pos_connections c on c.id = l.pos_connection_id where l.id = $1", [storeId]);
  const t = c?.todo?.[storeId];
  if (!c || !t) return null;
  const name = providerName(c), href = `/admin/locations/${storeId}/pos`;
  const lines = [
    t.fresh > 0 && { text: t.fresh === 1 ? `1 new item in ${name} isn't on your menus` : `${t.fresh} new items in ${name} aren't on your menus`, href: `${href}?tab=new` },
    t.look > 0 && { text: t.look === 1 ? `1 item on your menus changed in ${name} and needs a look` : `${t.look} items on your menus changed in ${name} and need a look`, href },
    prices && t.suggested > 0 && { text: t.suggested === 1 ? `1 price here probably belongs to a ${name} item, but doesn't follow it yet` : `${t.suggested} prices here probably belong to ${name} items, but don't follow them yet`, href: `${href}?tab=menus` },
  ].filter((x): x is { text: string; href: string } => !!x);
  if (!lines.length) return null;
  return <div className="notice warn pos-todo">{lines.map((l) => <Link key={l.text} href={l.href}><span>{l.text}</span><b>Review</b></Link>)}</div>;
}
