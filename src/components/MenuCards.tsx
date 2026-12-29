"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState, type ReactNode } from "react";
import type { MenuCard } from "@/lib/queries";
import { api } from "@/lib/client";
import { FitThumb } from "./FitThumb";
import { Footer, useAction } from "./forms";
import { Kebab, Modal } from "./ui";

export interface MenuTv { id: string; name: string; location_id: string; store: string; menu_id: string | null; claimed: boolean }

/**
 * Menus as pictures. Pressing one opens it in the editor; its ··· menu puts it on TVs or deletes it.
 * On the franchise's Menus page (`stores` given) they can be narrowed to what one store shows.
 */
export function MenuCards({ menus, tvs, stores, from, create, ownStore }: {
  menus: MenuCard[]; tvs: MenuTv[]; stores?: { id: string; name: string }[]; from: string; create: ReactNode;
  /** a store manager: only this store's own menus can be deleted */
  ownStore?: string;
}) {
  const [term, setTerm] = useState("");
  const [store, setStore] = useState("");
  const [put, setPut] = useState<MenuCard | null>(null);
  const { error, run } = useAction();
  const router = useRouter();
  const t = term.trim().toLowerCase();
  const shown = menus.filter((m) => (!store || !m.location_id || m.location_id === store) && (!t || m.name.toLowerCase().includes(t)));
  const many = !stores || stores.length > 1;
  return (
    <>
      {(menus.length > 8 || (stores?.length ?? 0) > 1) && (
        <div className="toolbar">
          <label className="search">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search menus" aria-label="Search menus" />
          </label>
          {stores && stores.length > 1 && (
            <select className="filter" value={store} onChange={(e) => setStore(e.target.value)} aria-label="Store">
              <option value="">Every store</option>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
        </div>
      )}
      {error && <div className="err">{error}</div>}
      <div className="mcards">
        {shown.map((m) => {
          const href = `/editor/${m.id}?from=${encodeURIComponent(from)}`;
          return (
            <article key={m.id} className="mcard">
              <Link href={href} className="mcard-pic" aria-label={`Edit ${m.name}`}>
                {m.slide ? <FitThumb slide={m.slide} screen={m.screen} /> : <span className="tvc-blank">Empty</span>}
                <span className="mcard-edit" aria-hidden>Edit</span>
              </Link>
              <div className="tvc-body">
                <Link href={href} className="tvc-text">
                  <b>{m.name}</b>
                  <span className="tvc-menu">{[m.location_id ? (many ? m.location_name : "This store only") : "Every store", `${m.slides} slide${m.slides === 1 ? "" : "s"}`, ...(m.is_default ? ["store default"] : [])].join(" · ")}</span>
                  <span className={`tvc-state ${m.on.length ? "on" : "none"}`}><i aria-hidden />{m.on.length ? `On ${names(m, many && !!stores)}` : "Not on a TV"}</span>
                </Link>
                <Kebab label={`${m.name} actions`} items={[
                  { label: "Edit", onClick: () => router.push(href) },
                  { label: "Show on TVs…", onClick: () => setPut(m) },
                  ...(!ownStore || m.location_id === ownStore ? [{ label: "Delete menu", danger: true, onClick: () => {
                    if (confirm(`Delete "${m.name}"? TVs showing it fall back to their store's default menu.`)) run(() => api("DELETE", `/api/menus/${m.id}`));
                  } }] : []),
                ]} />
              </div>
            </article>
          );
        })}
        {!t && <Fragment key="new">{create}</Fragment>}
      </div>
      {shown.length === 0 && t && <p className="muted">No menus match “{term}”.</p>}
      {put && <PutOnTvs menu={put} tvs={tvs.filter((x) => !put.location_id || x.location_id === put.location_id)} onClose={() => setPut(null)} />}
    </>
  );
}

function names(m: MenuCard, withStore: boolean) {
  const all = m.on.map((o) => (withStore && !m.location_id ? `${o.name} (${o.store})` : o.name));
  return all.length <= 3 ? all.join(", ") : `${all.slice(0, 2).join(", ")} and ${all.length - 2} more`;
}

/** Ticks the TVs a menu shows on, all at once, instead of going to each TV. */
function PutOnTvs({ menu, tvs, onClose }: { menu: MenuCard; tvs: MenuTv[]; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const was = new Set(menu.on.map((o) => o.id));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const stores = [...new Map(tvs.map((t) => [t.location_id, t.store])).entries()];
  const flip = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <Modal open onClose={onClose} title={`Show “${menu.name}” on`}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { for (const id of picked) await api("PATCH", `/api/screens/${id}`, { menuId: menu.id }); }, onClose); }}>
        {tvs.length === 0 && <p className="muted">{menu.location_name ?? "This franchise"} has no TVs yet. Connect one on the store&apos;s page first.</p>}
        {stores.map(([id, name]) => (
          <div key={id}>
            {stores.length > 1 && <div className="fld-group-label">{name}</div>}
            <div className="radio-list">
              {tvs.filter((t) => t.location_id === id).map((t) => (
                <label key={t.id} className="radio-row">
                  <input type="checkbox" checked={was.has(t.id) || picked.has(t.id)} disabled={was.has(t.id)} onChange={() => flip(t.id)} />
                  <span>{t.name}</span>
                  <span className="muted small">{was.has(t.id) ? "shows it now" : t.claimed ? "" : "no TV connected"}</span>
                </label>
              ))}
            </div>
          </div>
        ))}
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} disabled={!picked.size} onCancel={onClose} submit={picked.size > 1 ? `Show on ${picked.size} TVs` : "Show on this TV"} /></div>
      </form>
    </Modal>
  );
}
