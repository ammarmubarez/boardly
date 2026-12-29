import type { User } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { priceList } from "@/lib/price-list";
import { aiFor } from "@/lib/ai-config";
import { Empty } from "./page";
import { PriceBoard } from "./PriceBoard";

/** What one store charges: its Prices tab. */
export async function StorePrices({ u, loc }: { u: User; loc: { id: string; org_id: string; name: string } }) {
  const list = await priceList(u, loc.org_id, loc.id);
  if (!list?.items.length) return <Empty icon="menu" title="No prices yet" text="Add a price table or price list to a menu and its prices show up here." />;
  const others = u.role !== "location_manager" && !!(await q1("select 1 from locations where org_id = $1 and id <> $2 limit 1", [loc.org_id, loc.id]));
  return <PriceBoard key={loc.id} list={list} store={{ id: loc.id, name: loc.name }} others={others} ai={!!(await aiFor(list.org.id, loc.id))} />;
}
