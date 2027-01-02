"use client";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import type { LocationRow, StoreFormOrg, TreeMenu } from "@/lib/queries";
import { CreateLocationDialog, CreateOrgButton, EditOrgDialog } from "./forms";
import { AddStoresDialog } from "./AddStores";
import { Empty } from "./page";
import { TvPills, useStoreFilters, useStoreRow } from "./StoreRows";
import { pickOrg } from "@/lib/pick-org";
import { Kebab } from "./ui";
import { find } from "@/lib/match";

/** The stores a branch opens with; a longer one has a button for the rest. */
const FIRST = 25;

/**
 * Every company using Boardly, each a branch: pressing one shows its stores under it, and pressing a store opens it.
 * Searching or filtering opens the branches with a match and leaves only the stores that match. Which are open is in
 * the address (?open=id,id), so Back from a store returns to its branch.
 */
export function FranchiseTree({ orgs, stores, menus }: { orgs: StoreFormOrg[]; stores: LocationRow[]; menus: TreeMenu[] }) {
  const router = useRouter();
  const list = useStoreFilters(stores, "Search franchises and stores");
  const store = useStoreRow(menus, orgs);
  const [dialog, setDialog] = useState<{ k: "store" | "several" | "name"; org: StoreFormOrg } | null>(null);
  const [whole, setWhole] = useState<string[]>([]);
  // branches closed by hand while a search has them open; the next search starts over
  const [shut, setShut] = useState<string[]>([]);
  const found = `${list.term}|${list.picked}`;
  useEffect(() => setShut([]), [found]);
  if (orgs.length === 0) return <Empty icon="org" title="No franchises yet" text="Create the first brand and give its owner a login." action={<CreateOrgButton />} />;

  // with a single company there's nothing to choose between, so it starts open
  const kept = list.open === "" ? (orgs.length === 1 ? [orgs[0].id] : []) : list.open === "all" ? orgs.map((o) => o.id) : list.open.split(",");
  const isOpen = (id: string) => (list.narrowed ? !shut.includes(id) : kept.includes(id));
  const keep = (ids: string[]) => list.setOpen(ids.length === 0 ? "none" : ids.length === orgs.length && orgs.length > 1 ? "all" : ids.join(","));
  const toggle = (id: string) => {
    if (list.narrowed) setShut((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
    else keep(kept.includes(id) ? kept.filter((x) => x !== id) : [...kept, id]);
  };
  const named = new Set(list.picked ? [] : find(orgs, list.term, (o) => o.name, true));
  const rows = orgs.map((org) => ({ org, all: stores.filter((s) => s.org_id === org.id), here: list.shown.filter((s) => s.org_id === org.id) }))
    .filter((r) => !list.narrowed || r.here.length > 0 || named.has(r.org));
  const anyOpen = kept.some((id) => orgs.some((o) => o.id === id));
  // these pages are about the franchise being worked in, so it becomes this one
  const go = (id: string, href: string) => { pickOrg(id); router.push(href); router.refresh(); };
  return (
    <>
      {list.bar(orgs.length > 1 && <button type="button" className="linkbtn" onClick={() => keep(anyOpen ? [] : orgs.map((o) => o.id))}>{anyOpen ? "Close all" : "Open all"}</button>)}
      <div className="tbl-wrap"><table className="tbl roomy tree">
        <thead><tr><th>Franchise</th><th>TVs</th><th>Default menu</th><th>Store code</th><th /></tr></thead>
        <tbody>
          {rows.map(({ org, all, here }) => {
            const open = isOpen(org.id), sum = (k: "screens" | "online" | "waiting") => all.reduce((n, s) => n + s[k], 0);
            const shown = whole.includes(org.id) || here.length <= FIRST + 5 ? here : here.slice(0, FIRST);
            return (
              <Fragment key={org.id}>
                <tr className={`clickable branch${open ? " open" : ""}`} onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button")) toggle(org.id); }}>
                  <td>
                    <button type="button" className="branch-btn" aria-expanded={open} onClick={() => toggle(org.id)}>
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 5 7 7-7 7" /></svg>
                      <span><b>{org.name}</b><small>{all.length ? `${all.length} store${all.length === 1 ? "" : "s"}` : "No stores yet"}</small></span>
                    </button>
                  </td>
                  <td><TvPills screens={sum("screens")} online={sum("online")} waiting={sum("waiting")} /></td>
                  <td /><td />
                  <td className="right" onClick={(e) => e.stopPropagation()}>
                    <Kebab label={`${org.name} actions`} items={[
                      { label: "Add store", onClick: () => setDialog({ k: "store", org }) },
                      { label: "Add several stores", onClick: () => setDialog({ k: "several", org }) },
                      { label: "Team", onClick: () => go(org.id, "/admin/team") },
                      { label: "History", onClick: () => go(org.id, "/admin/history") },
                      { label: "Settings", onClick: () => router.push(`/admin/orgs/${org.id}`) },
                      { label: "Rename", onClick: () => setDialog({ k: "name", org }) },
                    ]} />
                  </td>
                </tr>
                {open && shown.map((l) => store.row(l, "leaf"))}
                {open && shown.length < here.length && (
                  <tr className="leaf more"><td colSpan={5}><button type="button" className="linkbtn" onClick={() => setWhole([...whole, org.id])}>Show all {here.length} stores</button></td></tr>
                )}
                {open && !list.narrowed && (
                  <tr className="leaf more"><td colSpan={5}><button type="button" className="linkbtn" onClick={() => setDialog({ k: "store", org })}>Add store</button> <button type="button" className="linkbtn" onClick={() => setDialog({ k: "several", org })}>Add several stores</button></td></tr>
                )}
              </Fragment>
            );
          })}
          {rows.length === 0 && <tr><td colSpan={5} className="muted center">No franchise or store matches. <button type="button" className="linkbtn" onClick={list.clear}>Clear search and filters</button></td></tr>}
        </tbody>
      </table></div>
      {store.windows}
      {dialog?.k === "store" && <CreateLocationDialog orgs={orgs} orgId={dialog.org.id} onClose={() => setDialog(null)} />}
      {dialog?.k === "several" && <AddStoresDialog org={dialog.org} onClose={() => setDialog(null)} />}
      {dialog?.k === "name" && <EditOrgDialog org={dialog.org} onClose={() => setDialog(null)} />}
    </>
  );
}
