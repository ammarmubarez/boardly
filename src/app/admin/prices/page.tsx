import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { priceBook } from "@/lib/queries";
import { aiFor } from "@/lib/ai-config";
import { PageHead, Empty } from "@/components/page";
import { OrgPicker, PriceBoard } from "@/components/PriceBoard";

export default async function PricesPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const u = await requireUser();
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
      <PageHead title="Prices" sub={book ? `Every price on ${book.org.name}'s menus, store by store` : undefined} actions={orgs.length > 5 ? switcher : undefined} />
      {orgs.length <= 5 && switcher}
      {!book ? (
        <Empty title="No franchise yet" text="Create a franchise and a menu, and its prices show up here." />
      ) : !book.menus.some((m) => m.entries.length) ? (
        <Empty title="No prices yet" text="Add a price table or price list to a menu and its prices show up here, ready to change for every store at once." />
      ) : (
        <PriceBoard book={book} ai={!!(await aiFor(book.org.id))} />
      )}
    </>
  );
}
