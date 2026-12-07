import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { priceBook } from "@/lib/queries";
import { aiFor } from "@/lib/ai-config";
import { squareKeys } from "@/lib/pos";
import { Empty, PageHead } from "@/components/page";
import { PriceBoard } from "@/components/PriceBoard";
import { StoreTabs } from "@/components/StoreTabs";

/** A store's prices: what its TVs charge, franchise price unless the store sets its own. */
export default async function StorePricesPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const org = (await q1<{ name: string }>("select name from organizations where id = $1", [loc.org_id]))!;
  const book = await priceBook(u, loc.org_id, loc.id);
  if (!book) notFound();
  const sq = await squareKeys(loc.id);
  const franchiseHref = u.role === "location_manager" ? undefined : `/admin/prices?org=${loc.org_id}`;

  return (
    <>
      <PageHead
        crumb={<>
          {u.role === "platform_admin" && <><Link href="/admin">Home</Link><i>/</i><Link href={`/admin/orgs/${loc.org_id}`}>{org.name}</Link><i>/</i></>}
          {u.role === "org_owner" && <><Link href={`/admin/orgs/${loc.org_id}`}>{org.name}</Link><i>/</i></>}
          <Link href={`/admin/locations/${loc.id}`}>{loc.name}</Link><i>/</i><span>Prices</span>
        </>}
        title={loc.name}
        sub={[org.name, [loc.address, loc.city, loc.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
      />
      <StoreTabs id={loc.id} on="prices" />
      {!book.menus.some((m) => m.entries.length) ? (
        <Empty icon="menu" title="No prices yet" text="Add a price table or price list to a menu and its prices show up here." />
      ) : (
        <>
          {sq && sq.keys.size > 0 && <div className="notice">{sq.keys.size} price{sq.keys.size === 1 ? "" : "s"} here follow {sq.merchant} in {sq.provider} (marked {sq.provider}):
            change them in {sq.provider} and the TVs show the new price within {sq.every === 1 ? "a minute" : `${sq.every} minutes`}. A price typed here is replaced at the next sync.
            {" "}<Link className="link" href={`/admin/locations/${loc.id}/pos`}>Point of sale</Link></div>}
          <PriceBoard book={book} ai={!!(await aiFor(book.org.id, loc.id))} franchiseHref={franchiseHref} square={sq ? { merchant: sq.merchant, provider: sq.provider, keys: [...sq.keys] } : undefined} />
        </>
      )}
    </>
  );
}
