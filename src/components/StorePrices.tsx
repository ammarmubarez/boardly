import type { User } from "@/lib/auth";
import { priceList } from "@/lib/price-list";
import { aiFor } from "@/lib/ai-config";
import { Empty } from "./page";
import { PriceBoard } from "./PriceBoard";

/** What one store charges: on its Prices tab, and on the franchise's Prices page with that store picked. */
export async function StorePrices({ u, loc, pick }: { u: User; loc: { id: string; org_id: string }; pick?: { id: string; name: string }[] }) {
  const list = await priceList(u, loc.org_id, loc.id);
  if (!list?.items.length) return <Empty icon="menu" title="No prices yet" text="Add a price table or price list to a menu and its prices show up here." />;
  return <PriceBoard key={loc.id} list={list} pick={pick} ai={!!(await aiFor(list.org.id, loc.id))} />;
}
