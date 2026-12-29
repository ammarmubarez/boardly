import Link from "next/link";
import type { User } from "@/lib/auth";
import { priceBook } from "@/lib/queries";
import { aiFor } from "@/lib/ai-config";
import { squareKeys } from "@/lib/pos";
import { Empty } from "./page";
import { PriceBoard } from "./PriceBoard";

/** One store's prices: the franchise price unless the store sets its own. On its Prices tab, and on the franchise's Prices page. */
export async function StorePrices({ u, loc }: { u: User; loc: { id: string; org_id: string } }) {
  const [book, sq] = await Promise.all([priceBook(u, loc.org_id, loc.id), squareKeys(loc.id)]);
  if (!book?.menus.some((m) => m.entries.length)) return <Empty icon="menu" title="No prices yet" text="Add a price table or price list to a menu and its prices show up here." />;
  return (
    <>
      {sq && sq.keys.size > 0 && <div className="notice">{sq.keys.size} price{sq.keys.size === 1 ? "" : "s"} here follow {sq.merchant} in {sq.provider} (marked {sq.provider}):
        change them in {sq.provider} and the TVs show the new price within {sq.every === 1 ? "a minute" : `${sq.every} minutes`}. A price typed here is replaced at the next sync.
        {" "}<Link className="link" href={`/admin/locations/${loc.id}/pos`}>Point of sale</Link></div>}
      <PriceBoard book={book} ai={!!(await aiFor(book.org.id, loc.id))} square={sq ? { merchant: sq.merchant, provider: sq.provider, keys: [...sq.keys] } : undefined} />
    </>
  );
}
