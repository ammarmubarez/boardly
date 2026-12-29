"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { LocationRow, StoreFormOrg } from "@/lib/queries";
import { CreateLocationDialog, CreateOrgButton, EditOrgDialog } from "./forms";
import { Empty } from "./page";
import { pickOrg } from "@/lib/pick-org";
import { Kebab, SearchBox } from "./ui";

/** Matching stores named under a company while searching; the rest are a click away on its stores list. */
const STORES_NAMED = 5;
export const storesOf = (id: string) => `/admin/locations?franchise=${id}`;

/** Every company using Boardly, one row each; a row opens its stores. Searching finds a company, or a store in one. */
export function OrgsTable({ orgs, stores }: { orgs: StoreFormOrg[]; stores: Pick<LocationRow, "id" | "org_id" | "name" | "address" | "city" | "state" | "enroll_code" | "screens" | "online" | "waiting">[] }) {
  const [term, setTerm] = useState("");
  const [dialog, setDialog] = useState<{ k: "store" | "name"; org: StoreFormOrg } | null>(null);
  const router = useRouter();
  if (orgs.length === 0) return <Empty icon="org" title="No franchises yet" text="Create the first brand and give its owner a login." action={<CreateOrgButton />} />;
  const words = term.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (...v: string[]) => { const t = v.join(" ").toLowerCase(); return words.every((w) => t.includes(w)); };
  const rows = orgs.map((org) => {
    const list = stores.filter((s) => s.org_id === org.id);
    const found = words.length ? list.filter((s) => hit(s.name, s.address, s.city, s.state, s.enroll_code)) : [];
    return { org, list, found, show: !words.length || hit(org.name) || found.length > 0 };
  }).filter((r) => r.show);
  // these pages are about the franchise being worked in, so it becomes this one
  const go = (id: string, href: string) => { pickOrg(id); router.push(href); router.refresh(); };
  return (
    <>
      <div className="toolbar filters">
        <SearchBox value={term} onChange={setTerm} placeholder="Search franchises and stores" label="Search franchises and stores" />
        {orgs.length > 1 && <Link className="btn secondary" href="/admin/locations?franchise=all">All stores in one list</Link>}
      </div>
      <div className="tbl-wrap"><table className="tbl roomy">
        <thead><tr><th>Franchise</th><th>Stores</th><th>TVs</th><th /></tr></thead>
        <tbody>
          {rows.map(({ org, list, found }) => {
            const tvs = list.reduce((n, s) => n + s.screens, 0), on = list.reduce((n, s) => n + s.online, 0), waiting = list.reduce((n, s) => n + s.waiting, 0);
            return (
              <tr key={org.id} className="clickable" onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button")) router.push(storesOf(org.id)); }}>
                <td><Link className="rowlink" href={storesOf(org.id)}>{org.name}</Link>
                  {found.length > 0 && (
                    <ul className="found">
                      {found.slice(0, STORES_NAMED).map((s) => <li key={s.id}><Link className="link small" href={`/admin/locations/${s.id}`}>{s.name}</Link></li>)}
                      {found.length > STORES_NAMED && <li className="muted small">and {found.length - STORES_NAMED} more</li>}
                    </ul>
                  )}</td>
                <td>{list.length || <span className="muted">None</span>}</td>
                <td>
                  {tvs + waiting === 0 ? <span className="muted">None</span> : (
                    <span className="pills">
                      {tvs > 0 && <span className={`pill ${on === tvs ? "on" : on === 0 ? "off" : "wait"}`}>{on} of {tvs} online</span>}
                      {waiting > 0 && <span className="pill none">{waiting} not connected</span>}
                    </span>
                  )}
                </td>
                <td className="right" onClick={(e) => e.stopPropagation()}>
                  <Kebab label={`${org.name} actions`} items={[
                    { label: "Stores", onClick: () => router.push(storesOf(org.id)) },
                    { label: "Add store", onClick: () => setDialog({ k: "store", org }) },
                    { label: "Team", onClick: () => go(org.id, "/admin/team") },
                    { label: "History", onClick: () => go(org.id, "/admin/history") },
                    { label: "Settings", onClick: () => router.push(`/admin/orgs/${org.id}`) },
                    { label: "Rename", onClick: () => setDialog({ k: "name", org }) },
                  ]} />
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && <tr><td colSpan={4} className="muted center">No franchise or store matches “{term}”.</td></tr>}
        </tbody>
      </table></div>
      {dialog?.k === "store" && <CreateLocationDialog orgs={orgs} orgId={dialog.org.id} onClose={() => setDialog(null)} />}
      {dialog?.k === "name" && <EditOrgDialog org={dialog.org} onClose={() => setDialog(null)} />}
    </>
  );
}
