import Link from "next/link";
import type { ReactNode } from "react";
import { managesFiles, type User } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { PageHead } from "./page";
import { StoreSwitch } from "./StoreSwitch";

type Tab = "tvs" | "menus" | "prices" | "files" | "history" | "settings";
const TITLE: Record<Tab, string> = { tvs: "TVs", menus: "Menus", prices: "Prices", files: "Files", history: "History", settings: "Settings" };

/**
 * The top of every page of a store. Owners and admins get the store's name, which switches to another store on the
 * same tab, and its tabs; a store manager has only this store, with the same pages in the sidebar, so theirs is just
 * the page's name.
 * `inside`: a page reached from Settings (Point of sale, AI assistant) or Menus (Import).
 */
export async function StoreHead({ u, loc, on, inside, sub, actions }: {
  u: User; loc: { id: string; org_id: string; name: string; address?: string; city?: string; state?: string }; on: Tab;
  inside?: string; sub?: ReactNode; actions?: ReactNode;
}) {
  const base = `/admin/locations/${loc.id}`;
  const href = (t: Tab) => (t === "tvs" ? base : `${base}/${t}`);
  const manager = u.role === "location_manager";
  const place = [loc.address, loc.city, loc.state].filter(Boolean).join(", ");
  const stores = manager || inside ? [] : await q<{ id: string; name: string }>("select id, name from locations where org_id = $1 order by name", [loc.org_id]);
  // where the store sits: the Boardly team came through its company, an owner from their stores
  const org = u.role === "platform_admin" ? await q1<{ name: string }>("select name from organizations where id = $1", [loc.org_id]) : null;
  const up = org ? <><Link href="/admin/franchises">Franchises</Link><i>/</i><Link href={`/admin/locations?franchise=${loc.org_id}`}>{org.name}</Link></> : <Link href="/admin/locations">Stores</Link>;
  const tabs = (Object.keys(TITLE) as Tab[]).filter((t) => t !== "files" || managesFiles(u));
  return (
    <>
      <PageHead
        crumb={inside ? <>{!manager && <>{up}<i>/</i><Link href={base}>{loc.name}</Link><i>/</i></>}<Link href={href(on)}>{TITLE[on]}</Link><i>/</i><span>{inside}</span></>
          : manager ? undefined : up}
        title={inside ?? (manager ? (on === "tvs" ? loc.name : TITLE[on]) : stores.length > 1 ? <StoreSwitch stores={stores} current={loc.id} tab={on === "tvs" ? "" : `/${on}`} /> : loc.name)}
        sub={sub ?? (place || undefined)} actions={actions} />
      {!manager && !inside && (
        <nav className="tabs" aria-label="Store">
          {tabs.map((t) => <Link key={t} href={href(t)} className={`tab${t === on ? " on" : ""}`} aria-current={t === on ? "page" : undefined}>{TITLE[t]}</Link>)}
        </nav>
      )}
    </>
  );
}
