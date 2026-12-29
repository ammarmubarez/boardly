"use client";
import type { ReactNode } from "react";
import type { LocationRow, StoreFormOrg, TreeMenu } from "@/lib/queries";
import { Empty } from "./page";
import { useStoreFilters, useStoreRow } from "./StoreRows";

/** An owner's stores, one row each, to search and filter; a row opens its store, and its ··· menu edits it in place. */
export function StoresTable({ rows, menus, emptyAction, orgs }: { rows: LocationRow[]; menus: TreeMenu[]; orgs: StoreFormOrg[]; emptyAction?: ReactNode }) {
  const list = useStoreFilters(rows);
  const store = useStoreRow(menus, orgs);
  if (rows.length === 0) return <Empty icon="store" title="No stores yet" text="Add a store, then connect its TVs." action={emptyAction} />;
  return (
    <>
      {list.bar()}
      <div className="tbl-wrap"><table className="tbl roomy">
        <thead><tr><th>Store</th><th>TVs</th><th>Default menu</th><th>Store code</th><th /></tr></thead>
        <tbody>
          {list.shown.map((l) => store.row(l))}
          {list.shown.length === 0 && <tr><td colSpan={5} className="muted center">No stores match. <button type="button" className="linkbtn" onClick={list.clear}>Clear search and filters</button></td></tr>}
        </tbody>
      </table></div>
      {store.windows}
    </>
  );
}
