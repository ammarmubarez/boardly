"use client";
import { Fragment, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MenuCard } from "@/lib/queries";
import { api } from "@/lib/client";
import { FitThumb } from "./FitThumb";
import { Kebab, Modal, SearchBox } from "./ui";
import { Footer, useAction } from "./forms";
import { StoreFolds } from "./StoreFold";

export interface MenuTv { id: string; name: string; location_id: string; store: string; menu_id: string | null; claimed: boolean }

/**
 * Menus as pictures: open one to edit it, or put it on TVs from its "···" menu. A store's own page (no `stores`)
 * shows what's on its TVs, then the rest. The franchise's page shows the menus every store can use, then one line
 * per store that has menus of its own, which opens to show them: however many stores there are, it stays short.
 */
export function MenuCards({ menus, tvs, stores, from, create, ownStore }: {
  menus: MenuCard[]; tvs: MenuTv[]; stores?: { id: string; name: string }[]; from: string; create: ReactNode;
  /** a store manager: only this store's own menus can be deleted */
  ownStore?: string;
}) {
  const [term, setTerm] = useState("");
  const [put, setPut] = useState<MenuCard | null>(null);
  const { error, run } = useAction();
  const t = term.trim().toLowerCase();
  const used = [...menus].sort((a, b) => Number(!!b.on.length) - Number(!!a.on.length));
  const found = used.filter((m) => `${m.name} ${m.location_name ?? ""}`.toLowerCase().includes(t));
  const actions = { from, ownStore, onPut: setPut, onDelete: (m: MenuCard) => {
    if (confirm(`Delete "${m.name}"? TVs showing it fall back to their store's default menu.`)) run(() => api("DELETE", `/api/menus/${m.id}`));
  } };
  const cards = (list: MenuCard[], where: Where, last?: ReactNode) => (
    <div className="mcards">{list.map((m) => <Card key={m.id} m={m} where={where} {...actions} />)}{last && <Fragment key="new">{last}</Fragment>}</div>
  );
  const shared = used.filter((m) => !m.location_id);
  const own = (stores ?? []).map((s) => ({ ...s, menus: used.filter((m) => m.location_id === s.id) })).filter((s) => s.menus.length);
  const on = used.filter((m) => m.on.length), off = used.filter((m) => !m.on.length);
  return (
    <>
      {(menus.length > 8 || own.length > 0) && <div className="toolbar"><SearchBox value={term} onChange={setTerm} placeholder={stores ? "Search menus or stores" : "Search menus"} label="Search menus" /></div>}
      {error && <div className="err">{error}</div>}
      {t ? (found.length ? cards(found, stores ? "found" : "store") : <p className="muted">No menus match “{term}”.</p>)
        : !stores ? (on.length && off.length ? (
          <>
            <section className="sec"><div className="sec-head"><h2>On the TVs</h2></div>{cards(on, "store")}</section>
            <section className="sec"><div className="sec-head"><h2>Not on a TV</h2></div>{cards(off, "store", create)}</section>
          </>
        ) : cards(used, "store", create))
        : (
          <>
            <section className="sec">
              {own.length > 0 && <div className="sec-head"><div><h2>For every store</h2><p>Change one of these and every TV showing it changes.</p></div></div>}
              {cards(shared, "franchise", create)}
            </section>
            {own.length > 0 && (
              <section className="sec">
                <div className="sec-head"><div><h2>For one store</h2><p>Menus made for a single store, or its own copy of a shared one.</p></div></div>
                <StoreFolds rows={own.map((s) => {
                  const on = s.menus.filter((m) => m.on.length).length;
                  return { id: s.id, name: s.name, note: `${s.menus.length} menu${s.menus.length === 1 ? "" : "s"} · ${on ? `${on} on its TVs` : "none on a TV"}`,
                    pics: s.menus.map((m) => <FitThumb key={m.id} slide={m.slide} screen={m.screen} />), children: () => cards(s.menus, "fold") };
                })} />
              </section>
            )}
          </>
        )}
      {put && <PutOnTvs menu={put} tvs={tvs.filter((x) => !put.location_id || x.location_id === put.location_id)} onClose={() => setPut(null)} />}
    </>
  );
}

/** the page a card is on: one store's, the franchise's shared ones, under a store there, or a search */
type Where = "store" | "franchise" | "fold" | "found";

/** A store's copy of a menu carries the store's name ("Drinks – Mokafé - Steinway"); under that store it's noise. */
const short = (m: MenuCard) => (m.location_name && m.name.endsWith(m.location_name) ? m.name.slice(0, -m.location_name.length).replace(/[\s–—·|:-]+$/, "") || m.name : m.name);

function Card({ m, where, from, ownStore, onPut, onDelete }: {
  m: MenuCard; where: Where; from: string; ownStore?: string; onPut: (m: MenuCard) => void; onDelete: (m: MenuCard) => void;
}) {
  const router = useRouter();
  const href = `/editor/${m.id}?from=${encodeURIComponent(from)}`;
  const about = [
    ...(where === "found" ? [m.location_name ?? "Every store"] : where === "store" ? [m.location_id ? "This store only" : "Shared by every store"] : []),
    `${m.slides} slide${m.slides === 1 ? "" : "s"}`, ...(m.is_default ? ["store default"] : []),
  ].join(" · ");
  return (
    <article className="mcard">
      <Link href={href} className="mcard-pic" aria-label={`Edit ${m.name}`}>
        {m.slide ? <FitThumb slide={m.slide} screen={m.screen} /> : <span className="tvc-blank">Empty</span>}
        <span className="mcard-edit" aria-hidden>Edit</span>
      </Link>
      <div className="tvc-body">
        <Link href={href} className="tvc-text" title={m.name}>
          <b>{short(m)}</b>
          <span className="tvc-menu">{about}</span>
          <span className={`tvc-state ${m.on.length ? "on" : "none"}`}><i aria-hidden />{m.on.length ? `On ${showing(m, (where === "franchise" || where === "found") && !m.location_id)}` : "Not on a TV"}</span>
        </Link>
        <Kebab label={`${m.name} actions`} items={[
          { label: "Edit", onClick: () => router.push(href) },
          { label: "Show on TVs…", onClick: () => onPut(m) },
          ...(!ownStore || m.location_id === ownStore ? [{ label: "Delete menu", danger: true, onClick: () => onDelete(m) }] : []),
        ]} />
      </div>
    </article>
  );
}

/** Where a menu is on: its TVs by name at one store, or how many TVs at how many stores. */
function showing(m: MenuCard, many: boolean) {
  const n = m.on.length, at = [...new Set(m.on.map((o) => o.store))];
  if (many) return `${n} TV${n === 1 ? "" : "s"} at ${at.length === 1 ? at[0] : `${at.length} stores`}`;
  const all = m.on.map((o) => o.name);
  return n <= 3 ? all.join(", ") : `${all.slice(0, 2).join(", ")} and ${n - 2} more`;
}

/** Ticks the TVs a menu shows on, all at once, store by store. A store opens to its TVs, or is ticked whole. */
function PutOnTvs({ menu, tvs, onClose }: { menu: MenuCard; tvs: MenuTv[]; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const was = new Set(menu.on.map((o) => o.id));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [term, setTerm] = useState("");
  const stores = [...new Map(tvs.map((t) => [t.location_id, t.store])).entries()].map(([id, name]) => ({ id, name, tvs: tvs.filter((t) => t.location_id === id) })).sort((a, b) => a.name.localeCompare(b.name));
  const shown = stores.filter((s) => s.name.toLowerCase().includes(term.trim().toLowerCase()));
  const flip = (ids: string[], on: boolean) => setPicked((p) => { const n = new Set(p); for (const id of ids) { if (on) n.add(id); else n.delete(id); } return n; });
  const row = (t: MenuTv) => (
    <label key={t.id} className="radio-row">
      <input type="checkbox" checked={was.has(t.id) || picked.has(t.id)} disabled={was.has(t.id)} onChange={(e) => flip([t.id], e.target.checked)} />
      <span>{t.name}</span>
      <span className="muted small">{was.has(t.id) ? "shows it now" : t.claimed ? "" : "no TV connected"}</span>
    </label>
  );
  return (
    <Modal open onClose={onClose} title={`Show “${menu.name}” on`}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { for (const id of picked) await api("PATCH", `/api/screens/${id}`, { menuId: menu.id }); }, onClose); }}>
        {tvs.length === 0 && <p className="muted">{menu.location_name ?? "This franchise"} has no TVs yet. Connect one on the store&apos;s page first.</p>}
        {stores.length > 5 && <div className="toolbar"><SearchBox value={term} onChange={setTerm} placeholder="Find a store" label="Find a store" /></div>}
        {stores.length === 1 ? <div className="radio-list">{stores[0].tvs.map(row)}</div> : stores.length > 1 && (
          <div className="put-stores">
            {shown.map((s) => {
              const free = s.tvs.filter((t) => !was.has(t.id)).map((t) => t.id), on = free.filter((id) => picked.has(id)).length;
              const all = on === free.length, some = !all && (on > 0 || free.length < s.tvs.length);
              return (
                <details key={s.id}>
                  <summary>
                    <input type="checkbox" aria-label={`All of ${s.name}'s TVs`} checked={all} disabled={!free.length} ref={(el) => { if (el) el.indeterminate = some; }}
                      onClick={(e) => e.stopPropagation()} onChange={() => flip(free, !all)} />
                    <span>{s.name}</span>
                    <small>{!free.length ? "shows it now" : on ? `${on} of ${s.tvs.length} TVs` : `${s.tvs.length} TV${s.tvs.length === 1 ? "" : "s"}`}</small>
                  </summary>
                  {s.tvs.map(row)}
                </details>
              );
            })}
            {!shown.length && <p className="muted small">No store matches.</p>}
          </div>
        )}
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} disabled={!picked.size} onCancel={onClose} submit={picked.size > 1 ? `Show on ${picked.size} TVs` : "Show on this TV"} /></div>
      </form>
    </Modal>
  );
}
