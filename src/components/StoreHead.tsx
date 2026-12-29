import Link from "next/link";
import type { ReactNode } from "react";
import type { User } from "@/lib/auth";
import { PageHead } from "./page";

type Tab = "tvs" | "menus" | "prices" | "history" | "settings";
const TITLE: Record<Tab, string> = { tvs: "TVs", menus: "Menus", prices: "Prices", history: "History", settings: "Settings" };

/**
 * The top of every page of a store. Owners and admins get the store's name and its tabs; a store manager has only
 * this store, with the same pages in the sidebar, so theirs is just the page's name.
 * `inside`: a page reached from Settings (Point of sale, AI assistant) or Menus (Import).
 */
export function StoreHead({ u, loc, on, inside, sub, actions }: {
  u: User; loc: { id: string; name: string; address?: string; city?: string; state?: string }; on: Tab;
  inside?: string; sub?: ReactNode; actions?: ReactNode;
}) {
  const base = `/admin/locations/${loc.id}`;
  const href = (t: Tab) => (t === "tvs" ? base : `${base}/${t}`);
  const manager = u.role === "location_manager";
  const place = [loc.address, loc.city, loc.state].filter(Boolean).join(", ");
  return (
    <>
      <PageHead
        crumb={inside ? <>{!manager && <><Link href="/admin/locations">Stores</Link><i>/</i><Link href={base}>{loc.name}</Link><i>/</i></>}<Link href={href(on)}>{TITLE[on]}</Link><i>/</i><span>{inside}</span></>
          : manager ? undefined : <><Link href="/admin/locations">Stores</Link><i>/</i><span>{loc.name}</span></>}
        title={inside ?? (manager ? (on === "tvs" ? loc.name : TITLE[on]) : loc.name)}
        sub={sub ?? (place || undefined)} actions={actions} />
      {!manager && !inside && (
        <nav className="tabs" aria-label="Store">
          {(Object.keys(TITLE) as Tab[]).map((t) => <Link key={t} href={href(t)} className={`tab${t === on ? " on" : ""}`} aria-current={t === on ? "page" : undefined}>{TITLE[t]}</Link>)}
        </nav>
      )}
    </>
  );
}
