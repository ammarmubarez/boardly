"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { find } from "@/lib/match";
import type { AddPreview, OfferItem, OfferSection } from "@/lib/add-items";
import { canvasOf } from "@/lib/design";
import { MenuThumb } from "./MenuThumb";
import { FilterPill, Kebab, Modal, SearchBox } from "./ui";

export interface NewItem { id: string; name: string; category: string; prices: string; fresh: boolean; leftOff: boolean; /** when the register last changed it, in words */ changed: string }

/** What the register sells that this store's menus don't have: pick some, and put them on a menu or leave them off. */
export function PosNew({ conn, store, storeName, items, provider, canManage }: { conn: string; store: string; storeName: string; items: NewItem[]; provider: string; canManage: boolean }) {
  const router = useRouter();
  const fresh = items.filter((i) => i.fresh && !i.leftOff).length, left = items.filter((i) => i.leftOff).length;
  const [show, setShow] = useState(fresh ? "new" : "");
  const [cat, setCat] = useState("");
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [adding, setAdding] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const cats = useMemo(() => [...new Set(items.map((i) => i.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [items]);
  const pool = items.filter((i) => (show === "left" ? i.leftOff : !i.leftOff && (show !== "new" || i.fresh)) && (!cat || (cat === "-" ? !i.category : i.category === cat)));
  const shown = find(pool, text, (i) => `${i.name} ${i.category}`);
  const chosen = picked.filter((id) => shown.some((i) => i.id === id));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  async function leave(ids: string[], leftOff: boolean) {
    setBusy(true); setNote(null);
    try { await api("PATCH", `/api/pos/${conn}/items`, { ids, leftOff }); setPicked((p) => p.filter((x) => !ids.includes(x))); router.refresh(); }
    catch (e: any) { setNote({ ok: false, text: e.message }); } finally { setBusy(false); }
  }
  if (!items.length) return <p className="muted">Everything {provider} sells here is on {storeName}&apos;s menus.</p>;
  return (
    <>
      <div className="list-tools">
        <SearchBox value={text} onChange={setText} placeholder="Search items" label={`Search ${provider} items`} />
        <FilterPill label="Show" value={show} onChange={(v) => { setShow(v); setPicked([]); }}
          options={[{ value: "", label: `All ${items.length - left}` }, { value: "new", label: `New ${fresh}` }, ...(left || show === "left" ? [{ value: "left", label: `Left off ${left}` }] : [])]} />
        {cats.length > 1 && <FilterPill label="Category" value={cat} onChange={setCat} options={[{ value: "", label: "All" }, ...cats.map((c) => ({ value: c, label: c })), ...(items.some((i) => !i.category) ? [{ value: "-", label: "None" }] : [])]} />}
      </div>
      {note && <div className={`notice${note.ok ? " ok" : " bad"}`} role="status">{note.text}</div>}
      {shown.length === 0 ? <p className="muted small">{text ? "No item matches that." : show === "new" ? "No new items. Choose All to see everything that isn't on the menus." : "Nothing here."}</p> : (
        <div className="pos-list">
          {canManage && (
            <div className={`pos-bar${chosen.length ? " on" : ""}`}>
              <label className="check"><input type="checkbox" checked={chosen.length === shown.length} ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < shown.length; }}
                onChange={() => setPicked(chosen.length === shown.length ? [] : shown.map((i) => i.id))} /> {chosen.length ? `${chosen.length} selected${chosen.length > 40 && show !== "left" ? ", add up to 40 at a time" : ""}` : "Select all"}</label>
              <span className="sp" />
              {chosen.length > 0 && show !== "left" && <button type="button" className="secondary sm" disabled={busy} onClick={() => leave(chosen, true)}>Leave off</button>}
              {chosen.length > 0 && show === "left" && <button type="button" className="secondary sm" disabled={busy} onClick={() => leave(chosen, false)}>List again</button>}
              {show !== "left" && <button type="button" className="primary sm" disabled={!chosen.length || chosen.length > 40} title={chosen.length > 40 ? "Up to 40 at a time" : undefined} onClick={() => { setNote(null); setAdding(chosen); }}>Add to a menu</button>}
            </div>
          )}
          <ul>
            {shown.map((i) => (
              <li key={i.id}>
                {canManage && <input type="checkbox" checked={chosen.includes(i.id)} onChange={() => toggle(i.id)} aria-label={`Select ${i.name}`} />}
                <div className="pos-li" onClick={canManage ? () => toggle(i.id) : undefined}>
                  <div><b>{i.name}</b>{i.fresh && !i.leftOff && <span className="pill on">New</span>}
                    <span className="muted small">{[i.category, i.changed && `${i.fresh ? "added" : "changed"} ${i.changed}`].filter(Boolean).join(" · ")}</span></div>
                  <span className="pos-li-price">{i.prices}</span>
                </div>
                {canManage && <Kebab label={`More for ${i.name}`} items={i.leftOff ? [{ label: "List it again", onClick: () => leave([i.id], false) }]
                  : [{ label: "Add to a menu", onClick: () => { setNote(null); setAdding([i.id]); } }, { label: "Leave off the menus", onClick: () => leave([i.id], true) }]} />}
              </li>
            ))}
          </ul>
        </div>
      )}
      {adding && <AddDialog conn={conn} store={store} storeName={storeName} ids={adding} provider={provider} onClose={() => setAdding(null)}
        onDone={(t) => { setAdding(null); setPicked([]); setNote({ ok: true, text: t }); router.refresh(); }} />}
    </>
  );
}

/** Which section each item goes in and under what name, with the menu as it will look. */
function AddDialog({ conn, store, storeName, ids, provider, onClose, onDone }: { conn: string; store: string; storeName: string; ids: string[]; provider: string; onClose: () => void; onDone: (note: string) => void }) {
  const [offer, setOffer] = useState<{ sections: OfferSection[]; items: OfferItem[] } | null>(null);
  const [lines, setLines] = useState<{ id: string; section: string; name: string; typed: boolean }[]>([]);
  const [look, setLook] = useState<AddPreview | null>(null);
  const [only, setOnly] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const url = `/api/pos/${conn}/items`;
  useEffect(() => {
    api<{ sections: OfferSection[]; items: OfferItem[] }>("POST", url, { store, offer: ids }).then((o) => {
      setOffer(o);
      setLines(o.items.map((i) => ({ id: i.id, section: i.guess ?? "", name: i.guess ? i.names[i.guess] : i.name, typed: false })));
    }).catch((e) => setErr(e.message));
  }, [url, store, ids]);
  const ready = useMemo(() => lines.filter((l) => l.section && l.name.trim()).map(({ id, section, name }) => ({ id, section, name })), [lines]);
  const turn = useRef(0);
  useEffect(() => {
    const mine = ++turn.current;
    if (!ready.length) { setLook(null); return; }
    const t = setTimeout(() => {
      api<AddPreview>("POST", url, { store, preview: ready }).then((r) => { if (turn.current === mine) { setLook(r); setErr(""); } }).catch((e) => { if (turn.current === mine) setErr(e.message); });
    }, 350);
    return () => clearTimeout(t);
  }, [ready, url, store]);
  const set = (id: string, v: Partial<(typeof lines)[number]>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...v } : l)));
  const byMenu = useMemo(() => {
    const m = new Map<string, OfferSection[]>();
    for (const s of offer?.sections ?? []) m.set(s.menuId, [...(m.get(s.menuId) ?? []), s]);
    return [...m.values()];
  }, [offer]);
  const fits = look?.lines.filter((l) => l.ok).length ?? 0, wrong = look?.lines.some((l) => !l.ok);
  const shared = look?.menus.filter((m) => m.shared && m.others > 0) ?? [];
  async function add() {
    setBusy(true); setErr("");
    try {
      const r = await api<{ added: number; menus: string[] }>("POST", url, { store, add: ready, only: only === true });
      onDone(`Added ${r.added} item${r.added === 1 ? "" : "s"} to ${r.menus.map((n) => `“${n}”`).join(" and ")}. ${r.added === 1 ? "Its price follows" : "Their prices follow"} ${provider} from now on. You can undo this in History.`);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={ids.length === 1 ? "Add an item to a menu" : `Add ${ids.length} items to a menu`} width={820}
      footer={<>
        <span className="sp" />
        <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" disabled={busy || !fits || wrong || !look || ready.length < lines.length || (shared.length > 0 && only === null)} onClick={add}>{busy ? "Adding…" : "Add and show on the TVs"}</button>
      </>}>
      {err && <div className="err">{err}</div>}
      {!offer ? !err && <p className="muted">Finding where they go…</p> : !offer.sections.length ? <p className="muted">{storeName}&apos;s menus have no price list to add to. Make one in the menu editor first.</p> : (
        <div className="pos-add">
          <ul className="pos-add-lines">
            {lines.map((l) => {
              const item = offer.items.find((i) => i.id === l.id)!, says = l.section ? look?.lines.find((x) => x.id === l.id) : undefined;
              return (
                <li key={l.id}>
                  <div className="fld-row even">
                    <label className="fld"><span>Name on the menu</span><input value={l.name} maxLength={120} onChange={(e) => set(l.id, { name: e.target.value, typed: true })} /></label>
                    <label className="fld"><span>Section</span>
                      <select value={l.section} onChange={(e) => set(l.id, { section: e.target.value, ...(l.typed ? {} : { name: item.names[e.target.value] ?? item.name }) })}>
                        <option value="">Choose a section</option>
                        {byMenu.map((ss) => <optgroup key={ss[0].menuId} label={ss[0].tvs.length ? `${ss[0].menu} (on ${ss[0].tvs.join(", ")})` : ss[0].menu}>
                          {ss.map((s) => <option key={s.id} value={s.id}>{s.title}{s.columns ? ` · ${s.columns}` : ""}</option>)}</optgroup>)}
                      </select></label>
                  </div>
                  <p className={`small ${says && !says.ok ? "bad-text" : says?.warn ? "warn-text" : "muted"}`}>{says?.text ?? (l.section ? "Checking the room…" : `Boardly isn't sure where “${item.name}” goes: choose a section, or take it out.`)}
                    {lines.length > 1 && (!l.section || says?.ok === false) && <button type="button" className="link" onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))}>Take it out</button>}</p>
                </li>
              );
            })}
          </ul>
          {look?.menus.map((m) => m.slides.map((s) => (
            <figure key={`${m.id}-${s.at}`} className="pos-add-look"><Look slide={s.slide} screen={m.screen} /><figcaption className="muted small">“{m.name}” with the change</figcaption></figure>
          )))}
          {shared.length > 0 && (
            <fieldset className="pos-add-who">
              <legend className="small">{shared.map((m) => `“${m.name}”`).join(" and ")} {shared.length === 1 ? "is" : "are"} also on the TVs of {Math.max(...shared.map((m) => m.others))} other store{Math.max(...shared.map((m) => m.others)) === 1 ? "" : "s"}</legend>
              <label className="check"><input type="radio" name="who" checked={only === false} onChange={() => setOnly(false)} /> Add it for every store that shows {shared.length === 1 ? "this menu" : "them"}</label>
              <label className="check"><input type="radio" name="who" checked={only === true} onChange={() => setOnly(true)} /> Only {storeName} (it gets its own copy of the menu)</label>
            </fieldset>
          )}
        </div>
      )}
    </Modal>
  );
}

/** the menu's picture, as wide as the window lets it be */
function Look({ slide, screen }: { slide: AddPreview["menus"][number]["slides"][number]["slide"]; screen: AddPreview["menus"][number]["screen"] }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!box.current) return;
    const o = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    o.observe(box.current);
    return () => o.disconnect();
  }, []);
  const c = canvasOf({ screen: screen ?? undefined });
  return <div ref={box}>{w > 0 && <MenuThumb slide={slide} screen={screen} w={w} h={Math.min(460, Math.round((w * c.h) / c.w))} />}</div>;
}

export interface OffRow { key: string; name: string; reason: "gone" | "out"; hidden: boolean; decided: boolean; since: string }
export interface RenamedRow { id: string; from: string; to: string; on: string }

/** Items on the boards that the register doesn't sell now, or calls something else: decide, or see what was done. */
export function PosLook({ conn, store, rows, renamed, provider, canManage }: { conn: string; store: string; rows: OffRow[]; renamed: RenamedRow[]; provider: string; canManage: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const wait = rows.filter((r) => !r.decided), off = rows.filter((r) => r.decided && r.hidden), kept = rows.filter((r) => r.decided && !r.hidden);
  async function go(method: string, path: string, data: unknown) {
    setBusy(true); setErr("");
    try { await api(method, `/api/pos/${conn}/${path}`, data); router.refresh(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  const put = (keys: string[], hidden: boolean) => go("PUT", "off", { store, keys, hidden });
  const why = (r: OffRow) => (r.reason === "out" ? `Sold out in ${provider}` : `Not in ${provider} any more`);
  const row = (r: OffRow, acts: React.ReactNode) => (
    <li key={r.key}><div className="pos-li"><div><b>{r.name}</b><span className="muted small">{why(r)} · {r.since}</span></div></div>{canManage && <span className="pos-acts">{acts}</span>}</li>
  );
  return (
    <>
      {err && <div className="err">{err}</div>}
      <div className="pos-list">
        {wait.length > 1 && canManage && (
          <div className="pos-bar"><span className="small">{wait.length} items are still on the TVs</span><span className="sp" />
            <button type="button" className="secondary sm" disabled={busy} onClick={() => put(wait.map((r) => r.key), false)}>Keep all</button>
            <button type="button" className="primary sm" disabled={busy} onClick={() => put(wait.map((r) => r.key), true)}>Take all off</button></div>
        )}
        <ul>
          {wait.map((r) => row(r, <><button type="button" className="secondary sm" disabled={busy} onClick={() => put([r.key], false)}>Keep it</button>
            <button type="button" className="secondary sm" disabled={busy} onClick={() => put([r.key], true)}>Take it off</button></>))}
          {renamed.map((r) => (
            <li key={r.id}><div className="pos-li"><div><b>{r.on}</b><span className="muted small">{provider} now calls “{r.from}” “{r.to}”. Its price still follows it.</span></div></div>
              {canManage && <span className="pos-acts"><button type="button" className="secondary sm" disabled={busy} onClick={() => go("PATCH", "items", { ids: [r.id], renamed: "ok" })}>That&apos;s fine</button></span>}</li>
          ))}
          {off.map((r) => row(r, <><span className="pill none">Off the TVs</span><button type="button" className="secondary sm" disabled={busy} onClick={() => put([r.key], false)}>Show it anyway</button></>))}
          {kept.map((r) => row(r, <><span className="pill none">Still shown</span><button type="button" className="secondary sm" disabled={busy} onClick={() => put([r.key], true)}>Take it off</button></>))}
        </ul>
      </div>
    </>
  );
}

/** What Boardly does by itself when the register changes. */
export function PosRules({ id, whenNew, whenGone, provider }: { id: string; whenNew: "ask" | "add"; whenGone: "hide" | "ask"; provider: string }) {
  const router = useRouter();
  const [v, setV] = useState({ whenNew, whenGone });
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  async function change(next: Partial<typeof v>) {
    const was = v;
    setV({ ...v, ...next }); setNote(null);
    try { await api("PATCH", `/api/pos/${id}`, next); setNote({ ok: true, text: "Saved" }); router.refresh(); }
    catch (e: any) { setV(was); setNote({ ok: false, text: e.message }); }
  }
  return (
    <div className="pos-rules">
      <label className="fld"><span>When {provider} has a new item</span>
        <select value={v.whenNew} onChange={(e) => change({ whenNew: e.target.value as "ask" | "add" })}>
          <option value="ask">Tell me, and I&apos;ll add it</option>
          <option value="add">Add it to the menu when it&apos;s clear where it goes</option>
        </select></label>
      <label className="fld"><span>When an item is removed or sold out</span>
        <select value={v.whenGone} onChange={(e) => change({ whenGone: e.target.value as "hide" | "ask" })}>
          <option value="hide">Take it off the TVs until it&apos;s back</option>
          <option value="ask">Leave it on the TVs and tell me</option>
        </select></label>
      {note && <span className={`small ${note.ok ? "muted" : "bad-text"}`} role="status">{note.text}</span>}
    </div>
  );
}
