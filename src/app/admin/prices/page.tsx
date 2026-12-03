import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { priceBook } from "@/lib/queries";
import { aiFor } from "@/lib/ai-config";
import { PageHead, Empty } from "@/components/page";
import { OrgPicker, PriceBoard } from "@/components/PriceBoard";

/** Franchise prices: the price every store charges unless it sets its own. One store's prices live on that store. */
export default async function FranchisePricesPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}/prices`);
  const orgs = u.role === "platform_admin"
    ? await q<{ id: string; name: string }>("select id, name from organizations order by name")
    : [];
  const orgId = u.role === "platform_admin" ? ((await searchParams).org || orgs[0]?.id) : u.org_id;
  const book = orgId ? await priceBook(u, orgId) : null;

  const switcher = orgs.length > 1 && (orgs.length <= 5 ? (
    <nav className="tabs" aria-label="Franchise">
      {orgs.map((o) => <Link key={o.id} href={`/admin/prices?org=${o.id}`} className={`tab${o.id === orgId ? " on" : ""}`} aria-current={o.id === orgId ? "page" : undefined}>{o.name}</Link>)}
    </nav>
  ) : <OrgPicker orgs={orgs} current={orgId!} />);
  return (
    <>
      <PageHead
        crumb={u.role === "platform_admin" && book
          ? <><Link href="/admin">Home</Link><i>/</i><Link href={`/admin/orgs/${book.org.id}`}>{book.org.name}</Link><i>/</i><span>Prices</span></>
          : <><Link href="/admin">Home</Link><i>/</i><span>Franchise prices</span></>}
        title="Franchise prices"
        sub={book ? `What every ${book.org.name} store charges, unless a store sets its own` : undefined}
        actions={orgs.length > 5 ? switcher : undefined} />
      {orgs.length <= 5 && switcher}
      {!book ? (
        <Empty title="No franchise yet" text="Create a franchise and a menu, and its prices show up here." />
      ) : !book.menus.some((m) => m.entries.length) ? (
        <Empty icon="menu" title="No franchise prices yet" text="Add a price table or price list to a franchise menu and its prices show up here, ready to change for every store at once. Menus made for one store are priced on that store's Prices tab." />
      ) : (
        <PriceBoard book={book} ai={!!(await aiFor(book.org.id))} />
      )}
    </>
  );
}
