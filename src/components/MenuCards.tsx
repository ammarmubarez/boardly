"use client";
import { Fragment, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MenuCard } from "@/lib/queries";
import { api } from "@/lib/client";
import { FitThumb } from "./FitThumb";
import { CanaryRollout } from "./CanaryRollout";
import { Kebab, Modal, SearchBox } from "./ui";
import { Footer, useAction } from "./forms";
import { find } from "@/lib/match";

type Store = { id: string; name: string };
/** `menu`: what it shows now, its own pick or its store's default */
export interface MenuTv { id: string; name: string; location_id: string; store: string; menu: string | null; claimed: boolean }

/**
 * A store's menus as pictures, the ones on its TVs first: open one to edit it, or put it on TVs, copy or delete it from
 * its "···" menu. The menus every store shares are among them, and say so.
 */
export function MenuCards({ menus, tvs, store, others, from, create, manager }: {
  menus: MenuCard[]; store: Store;
  /** the franchise's TVs; for a store manager only their store's */
  tvs: MenuTv[];
  /** the franchise's other stores */
  others: Store[]; from: string; create: ReactNode;
  /** a store manager changes their own store's menus only: a shared one through a copy */
  manager?: boolean;
}) {
  const [term, setTerm] = useState("");
  const [dialog, setDialog] = useState<{ k: "tvs" | "own" | "copy" | "rollout"; menu: MenuCard } | null>(null);
  const [note, setNote] = useState("");
  const { error, run } = useAction();
  const t = term.trim();
  const found = find(menus, term, (m) => m.name);
  const elsewhere = (m: MenuCard) => new Set(tvs.filter((x) => x.menu === m.id && x.location_id !== store.id).map((x) => x.location_id)).size;
  function del(m: MenuCard) {
    const n = elsewhere(m);
    if (confirm(`Delete "${m.name}"?${n ? ` It's also on TVs at ${n} other store${n === 1 ? "" : "s"}.` : ""} TVs showing it fall back to their store's default menu.`)) run(() => api("DELETE", `/api/menus/${m.id}`));
  }
  const cards = (list: MenuCard[], last?: ReactNode) => (
    <div className="mcards">
      {list.map((m) => {
        const shared = !m.location_id, n = elsewhere(m);
        return <Card key={m.id} m={m} from={from} locked={manager && shared} onLocked={() => setDialog({ k: "own", menu: m })}
          shared={!shared || (!others.length && !manager) ? "" : n ? `Shared, also at ${n} other store${n === 1 ? "" : "s"}` : "Shared with every store"}
          items={[
            { label: "Show on TVs…", onClick: () => setDialog({ k: "tvs", menu: m }) },
            ...(shared && !manager && others.length ? [{ label: "Roll out in waves (canary)…", onClick: () => setDialog({ k: "rollout", menu: m }) }] : []),
            ...(shared && (others.length || manager) ? [{ label: "Make a copy for this store only…", onClick: () => setDialog({ k: "own", menu: m }) }] : []),
            ...(others.length ? [{ label: "Copy to other stores…", onClick: () => setDialog({ k: "copy", menu: m }) }] : []),
            ...(!manager || !shared ? [{ label: "Delete menu", danger: true, onClick: () => del(m) }] : []),
          ]} />;
      })}
      {last && <Fragment key="new">{last}</Fragment>}
    </div>
  );
  const on = menus.filter((m) => m.on.length), off = menus.filter((m) => !m.on.length);
  return (
    <>
      {menus.length > 8 && <div className="toolbar"><SearchBox value={term} onChange={setTerm} placeholder="Search menus" label="Search menus" /></div>}
      {error && <div className="err">{error}</div>}
      {note && <div className="notice ok" role="status">{note}</div>}
      {t ? (found.length ? cards(found) : <p className="muted">No menus match “{term}”.</p>)
        : on.length && off.length ? (
          <>
            <section className="sec"><div className="sec-head"><h2>On the TVs</h2></div>{cards(on)}</section>
            <section className="sec"><div className="sec-head"><h2>Not on a TV</h2></div>{cards(off, create)}</section>
          </>
        ) : cards(menus, create)}
      {dialog?.k === "tvs" && <PutOnTvs menu={dialog.menu} store={store} tvs={tvs.filter((x) => !dialog.menu.location_id || x.location_id === dialog.menu.location_id)} onClose={() => setDialog(null)} />}
      {dialog?.k === "own" && <OwnCopy menu={dialog.menu} store={store} from={from} onClose={() => setDialog(null)} />}
      {dialog?.k === "rollout" && <CanaryRollout menuId={dialog.menu.id} menuName={dialog.menu.name} stores={[store, ...others]} open onClose={() => setDialog(null)} />}
      {dialog?.k === "copy" && <CopyToStores menu={dialog.menu} stores={others} onClose={() => setDialog(null)}
        onDone={(names) => setNote(`Copied “${dialog.menu.name}” to ${names.length > 3 ? `${names.length} stores` : names.join(", ").replace(/, ([^,]*)$/, " and $1")}. It's on ${names.length === 1 ? "that store's" : "each store's"} Menus tab, ready to show on TVs.`)} />}
    </>
  );
}

/** A store's copy of a menu carries the store's name ("Drinks – Mokafé - Steinway"); on that store's page it's noise. */
const short = (m: MenuCard) => (m.location_name && m.name.endsWith(m.location_name) ? m.name.slice(0, -m.location_name.length).replace(/[\s–—·|:-]+$/, "") || m.name : m.name);

function Card({ m, from, shared, locked, onLocked, items }: {
  m: MenuCard; from: string; shared: string; locked?: boolean; onLocked: () => void; items: { label: string; danger?: boolean; onClick: () => void }[];
}) {
  const router = useRouter();
  const href = `/editor/${m.id}?from=${encodeURIComponent(from)}`;
  const about = [shared, `${m.slides} slide${m.slides === 1 ? "" : "s"}`, m.is_default && "store default"].filter(Boolean).join(" · ");
  const names = m.on.map((o) => o.name), n = names.length;
  const pic = <>
    {m.slide ? <FitThumb slide={m.slide} screen={m.screen} /> : <span className="tvc-blank">Empty</span>}
    <span className="mcard-edit" aria-hidden>Edit</span>
  </>;
  const text = <>
    <b><span className="cut">{short(m)}</span>{m.draft && !locked && <span className="pill warn" title="Unfinished changes are saved. The TVs still show the menu as it was.">Draft</span>}</b>
    <span className="tvc-menu">{about}</span>
    <span className={`tvc-state ${n ? "on" : "none"}`}><i aria-hidden />{n ? `On ${n <= 3 ? names.join(", ") : `${names.slice(0, 2).join(", ")} and ${n - 2} more`}` : "Not on a TV"}</span>
  </>;
  return (
    <article className="mcard">
      {locked ? <button type="button" className="mcard-pic" aria-label={`Edit ${m.name}`} onClick={onLocked}>{pic}</button>
        : <Link href={href} className="mcard-pic" aria-label={`Edit ${m.name}`}>{pic}</Link>}
      <div className="tvc-body">
        {locked ? <button type="button" className="tvc-text" title={m.name} tabIndex={-1} onClick={onLocked}>{text}</button> : <Link href={href} className="tvc-text" title={m.name}>{text}</Link>}
        <Kebab label={`${m.name} actions`} items={[...(locked ? [] : [{ label: "Edit", onClick: () => router.push(href) }]), ...items]} />
      </div>
    </article>
  );
}

/** A shared menu, changed for one store: its own copy, which takes the shared one's place on its TVs. */
export function OwnCopy({ menu, store, from, onClose }: { menu: { id: string; name: string }; store: Store; from: string; onClose: () => void }) {
  const { busy, error, run, router } = useAction();
  return (
    <Modal open onClose={onClose} title={`Change it for ${store.name} only`}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => {
        const c = await api<{ id: string }>("POST", `/api/menus/${menu.id}/copy`, { storeId: store.id, swap: true });
        router.push(`/editor/${c.id}?from=${encodeURIComponent(from)}`);
      }); }}>
        <p className="dialog-lead">“{menu.name}” is shared by your stores. {store.name} gets its own copy to change as you like: its TVs showing this menu switch to the copy, and other stores don&apos;t change.</p>
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} onCancel={onClose} submit="Make a copy and edit it" busyText="Copying…" /></div>
      </form>
    </Modal>
  );
}

/** The same menu for other stores, each with its own copy. */
function CopyToStores({ menu, stores, onClose, onDone }: { menu: MenuCard; stores: Store[]; onClose: () => void; onDone: (names: string[]) => void }) {
  const { busy, error, run } = useAction();
  const [picked, setPicked] = useState<string[]>([]);
  const [term, setTerm] = useState("");
  const shown = find(stores, term, (s) => s.name, true);
  const all = shown.length > 0 && shown.every((s) => picked.includes(s.id));
  return (
    <Modal open onClose={onClose} title={`Copy “${short(menu)}” to`}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => {
        for (const id of picked) await api("POST", `/api/menus/${menu.id}/copy`, { storeId: id });
        onDone(stores.filter((s) => picked.includes(s.id)).map((s) => s.name));
      }, onClose); }}>
        {stores.length > 5 && <div className="toolbar"><SearchBox value={term} onChange={setTerm} placeholder="Find a store" label="Find a store" /><span className="sp" />
          <button type="button" className="linkbtn" onClick={() => setPicked((p) => (all ? p.filter((id) => !shown.some((s) => s.id === id)) : [...new Set([...p, ...shown.map((s) => s.id)])]))}>{all ? "Deselect all" : "Select all"}</button></div>}
        <div className="pick-list">
          {shown.map((s) => (
            <label key={s.id} className="radio-row"><input type="checkbox" checked={picked.includes(s.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))} /><span>{s.name}</span></label>
          ))}
          {!shown.length && <p className="muted small">No store matches.</p>}
        </div>
        <p className="muted small">Each store gets its own copy, so changing one later doesn&apos;t change the others. Nothing changes on their TVs yet.</p>
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} disabled={!picked.length} onCancel={onClose} submit={picked.length > 1 ? `Copy to ${picked.length} stores` : "Copy"} busyText="Copying…" /></div>
      </form>
    </Modal>
  );
}

/** Ticks the store's TVs a menu shows on, all at once; a shared menu's can be put on other stores' TVs from here too. */
function PutOnTvs({ menu, store, tvs, onClose }: { menu: MenuCard; store: Store; tvs: MenuTv[]; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const was = new Set(tvs.filter((t) => t.menu === menu.id).map((t) => t.id));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [more, setMore] = useState(false);
  const here = tvs.filter((t) => t.location_id === store.id);
  const rest = [...new Map(tvs.filter((t) => t.location_id !== store.id).map((t) => [t.location_id, t.store])).entries()].map(([id, name]) => ({ id, name, tvs: tvs.filter((t) => t.location_id === id) }));
  const flip = (ids: string[], on: boolean) => setPicked((p) => { const n = new Set(p); for (const id of ids) { if (on) n.add(id); else n.delete(id); } return n; });
  const row = (t: MenuTv) => (
    <label key={t.id} className="radio-row">
      <input type="checkbox" checked={was.has(t.id) || picked.has(t.id)} disabled={was.has(t.id)} onChange={(e) => flip([t.id], e.target.checked)} />
      <span>{t.name}</span>
      <span className="muted small">{was.has(t.id) ? "shows it now" : t.claimed ? "" : "no TV connected"}</span>
    </label>
  );
  return (
    <Modal open onClose={onClose} title={`Show “${short(menu)}” on`}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { for (const id of picked) await api("PATCH", `/api/screens/${id}`, { menuId: menu.id }); }, onClose); }}>
        {here.length ? <div className="radio-list">{here.map(row)}</div> : <p className="muted">{store.name} has no TVs yet. Connect one on its TVs tab first.</p>}
        {rest.length > 0 && !more && <button type="button" className="linkbtn put-more" onClick={() => setMore(true)}>Also at other stores…</button>}
        {more && (
          <div className="put-stores">
            {rest.map((s) => {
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
          </div>
        )}
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} disabled={!picked.size} onCancel={onClose} submit={picked.size > 1 ? `Show on ${picked.size} TVs` : "Show on this TV"} /></div>
      </form>
    </Modal>
  );
}
