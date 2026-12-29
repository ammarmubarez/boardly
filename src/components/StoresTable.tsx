"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { LocationRow, TreeMenu } from "@/lib/queries";
import { AiDialog } from "./AiDialog";
import { AddScreenDialog, EditLocationDialog } from "./forms";
import { Empty } from "./page";
import { Kebab } from "./ui";

/** A franchise's stores, one row each; a row opens its store, and its ··· menu edits it in place. */
export function StoresTable({ rows, menus, emptyAction }: { rows: LocationRow[]; menus: TreeMenu[]; emptyAction?: ReactNode }) {
  const [term, setTerm] = useState("");
  const [dialog, setDialog] = useState<{ k: "edit" | "screen" | "ai"; store: LocationRow } | null>(null);
  const router = useRouter();
  const t = term.trim().toLowerCase();
  const shown = t ? rows.filter((l) => [l.name, l.address, l.city, l.state, l.enroll_code].some((v) => v?.toLowerCase().includes(t))) : rows;
  const menusAt = (l: LocationRow) => menus.filter((m) => !m.location_id || m.location_id === l.id);
  const close = () => setDialog(null);
  if (rows.length === 0) return <Empty icon="store" title="No stores yet" text="Add a store, then connect its TVs." action={emptyAction} />;
  return (
    <>
      {rows.length > 5 && (
        <div className="toolbar">
          <label className="search">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search stores" aria-label="Search stores" />
          </label>
          <span className="muted small">{shown.length} of {rows.length}</span>
        </div>
      )}
      <div className="tbl-wrap"><table className="tbl roomy">
        <thead><tr><th>Store</th><th>TVs</th><th>Default menu</th><th>Store code</th><th /></tr></thead>
        <tbody>
          {shown.map((l) => (
            <tr key={l.id} className="clickable" onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button")) router.push(`/admin/locations/${l.id}`); }}>
              <td><Link className="rowlink" href={`/admin/locations/${l.id}`}>{l.name}</Link>
                <div className="muted small">{[l.address, l.city, l.state].filter(Boolean).join(", ") || "No address yet"}</div></td>
              <td>
                {l.screens === 0 && l.waiting === 0 ? <span className="muted">None</span> : (
                  <span className="pills">
                    {l.screens > 0 && <span className={`pill ${l.online === l.screens ? "on" : l.online === 0 ? "off" : "wait"}`}>{l.online} of {l.screens} online</span>}
                    {l.waiting > 0 && <span className="pill none">{l.waiting} not connected</span>}
                  </span>
                )}
              </td>
              <td>{l.menu_name ?? <span className="muted">None</span>}</td>
              <td><code className="mono">{l.enroll_code.slice(0, 4)} {l.enroll_code.slice(4)}</code></td>
              {/* the menu's own clicks mustn't reach the row */}
              <td className="right" onClick={(e) => e.stopPropagation()}>
                <Kebab label={`${l.name} actions`} items={[
                  { label: "TVs", onClick: () => router.push(`/admin/locations/${l.id}`) },
                  { label: "Menus", onClick: () => router.push(`/admin/locations/${l.id}/menus`) },
                  { label: "Prices", onClick: () => router.push(`/admin/locations/${l.id}/prices`) },
                  { label: "Files", onClick: () => router.push(`/admin/locations/${l.id}/files`) },
                  { label: "Edit store details", onClick: () => setDialog({ k: "edit", store: l }) },
                  { label: "Add a TV", onClick: () => setDialog({ k: "screen", store: l }) },
                  { label: "AI assistant", onClick: () => setDialog({ k: "ai", store: l }) },
                ]} />
              </td>
            </tr>
          ))}
          {shown.length === 0 && <tr><td colSpan={5} className="muted center">No stores match “{term}”.</td></tr>}
        </tbody>
      </table></div>
      {dialog?.k === "edit" && <EditLocationDialog loc={dialog.store} menus={menusAt(dialog.store)} canDelete redirect="/admin/locations" onClose={close} />}
      {dialog?.k === "screen" && <AddScreenDialog locationId={dialog.store.id} storeName={dialog.store.name} menus={menusAt(dialog.store)} defaultMenuId={dialog.store.default_menu_id} onClose={close} />}
      {dialog?.k === "ai" && <AiDialog orgId={dialog.store.org_id} storeId={dialog.store.id} name={dialog.store.name} onClose={close} />}
    </>
  );
}
