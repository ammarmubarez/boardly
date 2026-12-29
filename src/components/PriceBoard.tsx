"use client";
import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import type { PriceEdit, PriceItem, PriceList } from "@/lib/price-list";
import { bumpPrice } from "@/lib/prices";
import { api } from "@/lib/client";
import { FilterPill, SearchBox } from "./ui";
import { PriceWindow } from "./PriceWindow";
import { PriceMany, type ManyPrices } from "./PriceMany";

/** One line of the list: an item with its sizes. */
export interface PriceRow { name: string; category: string; cells: Record<string, PriceItem> }
interface Section { name: string; cols: string[]; rows: PriceRow[] }

const at = (store: string | null, key: string) => `${store ?? ""}|${key}`;
const same = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
/** the stores that charge something else for any size of an item */
export const differing = (r: PriceRow) => [...new Set(Object.values(r.cells).flatMap((it) => Object.keys(it.own)))];

/** The items as on the menus, section by section, each once however many menus it's on. */
function sections(items: PriceItem[]): Section[] {
  const out = new Map<string, Section & { byName: Map<string, PriceRow> }>();
  for (const it of items) {
    let s = out.get(same(it.category));
    if (!s) out.set(same(it.category), s = { name: it.category, cols: [], rows: [], byName: new Map() });
    let r = s.byName.get(same(it.name));
    if (!r) { s.byName.set(same(it.name), r = { name: it.name, category: it.category, cells: {} }); s.rows.push(r); }
    r.cells[it.size] = it;
    if (!s.cols.includes(it.size)) s.cols.push(it.size);
  }
  return [...out.values()];
}

/**
 * Prices, one line per item:
 *  - every store's (list.store null): what they all charge, and how many charge something else. The item opens a
 *    window with each store's price.
 *  - one store's: what it charges. A price that differs from the other stores' says so; emptying it goes back.
 */
export function PriceBoard({ list, ai, pick }: {
  list: PriceList; ai: boolean;
  /** the stores to pick from, on the franchise's Prices page */
  pick?: { id: string; name: string }[];
}) {
  const router = useRouter();
  const store = list.store;
  const pos = store ? list.pos[store.id] : undefined;
  const follows = new Set(pos?.keys);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [proposed, setProposed] = useState<Set<string>>(new Set());
  const [term, setTerm] = useState("");
  const [section, setSection] = useState("");
  const [only, setOnly] = useState("");
  const [open, setOpen] = useState<PriceRow | null>(null);
  const [many, setMany] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const byKey = new Map(list.items.map((it) => [it.key, it]));
  /** what's saved for a store (null: for every store) */
  const saved = (it: PriceItem, s: string | null) => (s ? it.own[s] ?? it.price : it.price);
  const pending: PriceEdit[] = Object.entries(edits).flatMap(([id, v]): PriceEdit[] => {
    const [s, ...k] = id.split("|");
    const it = byKey.get(k.join("|"));
    if (!it) return [];
    const was = saved(it, s || null), price = v.trim();
    // an emptied store price goes back to every store's; every store's price can't be empty
    if (!price) return s && it.own[s] !== undefined ? [{ key: it.key, store: s, price: null, was }] : [];
    return price === was ? [] : [{ key: it.key, store: s || null, price, was }];
  });
  const changing = new Set(pending.map((p) => at(p.store, p.key)));

  const put = (s: string | null, key: string, v: string) => {
    setEdits((e) => ({ ...e, [at(s, key)]: v }));
    setProposed((p) => { const n = new Set(p); n.delete(at(s, key)); return n; });
  };
  /** changes worked out for the user (many at once, or the assistant's): shown highlighted, not saved yet */
  function propose(changes: { store: string | null; key: string; price: string }[], text: string) {
    setEdits((e) => ({ ...e, ...Object.fromEntries(changes.map((c) => [at(c.store, c.key), c.price])) }));
    setProposed(new Set(changes.map((c) => at(c.store, c.key))));
    setNotice(changes.length ? `${text} Check the highlighted prices, then save.` : text);
    setError(""); setMany(false);
  }

  async function save(changes: PriceEdit[]) {
    await api("PUT", "/api/prices", { org: list.org.id, changes });
    setEdits((e) => Object.fromEntries(Object.entries(e).filter(([id]) => !changes.some((c) => at(c.store, c.key) === id))));
    setNotice(`Saved. ${store ? `${store.name}'s TVs show` : "The TVs show"} the new prices within a minute.`);
    router.refresh();
  }
  async function saveAll() {
    setSaving(true); setError("");
    try { await save(pending); setEdits({}); setProposed(new Set()); } catch (e: any) { setError(e.message); } finally { setSaving(false); }
  }

  const words = same(term).split(" ").filter(Boolean);
  const names = [...new Map(list.items.map((it) => [same(it.category), it.category || "Other"]))].map(([value, label]) => ({ value: value || "-", label }));
  const shown = list.items.filter((it) => words.every((w) => `${it.category} ${it.name} ${it.size}`.toLowerCase().includes(w)) && (!section || (same(it.category) || "-") === section));
  const differs = new Set(list.items.filter((it) => Object.keys(it.own).length).map((it) => `${same(it.category)}|${same(it.name)}`));
  const visible = only ? shown.filter((it) => differs.has(`${same(it.category)}|${same(it.name)}`)) : shown;
  const narrowed = words.length > 0 || !!section || !!only;

  function change(m: ManyPrices) {
    const pool = m.items === "shown" ? visible : m.items ? list.items.filter((it) => (same(it.category) || "-") === m.items) : list.items;
    const out: { store: string | null; key: string; price: string }[] = [];
    const add = (s: string | null, it: PriceItem) => {
      const from = edits[at(s, it.key)]?.trim() || saved(it, s), price = bumpPrice(from, m.amount, m.mode);
      if (price !== from) out.push({ store: s, key: it.key, price });
    };
    for (const it of pool) {
      if (store) { if (!follows.has(it.key)) add(store.id, it); continue; }
      add(null, it);
      if (m.own) for (const s of Object.keys(it.own)) if (!list.pos[s]?.keys.includes(it.key)) add(s, it);
    }
    propose(out, out.length ? `${out.length} price${out.length === 1 ? "" : "s"} changed.` : "Nothing to change there.");
  }

  const storesCol = !store && list.stores.length > 1;
  const table = (items: PriceItem[]) => {
    const secs = sections(items);
    const wide = Math.max(1, ...secs.map((s) => s.cols.length));
    // a section with fewer sizes keeps its prices at the right, under the others' last ones
    const slots = (s: Section) => [...Array<null>(wide - s.cols.length).fill(null), ...s.cols];
    return (
      <div className="price-scroll">
        <table className="tbl prices">
          <tbody>
            {secs.map((s, n) => (
              <Fragment key={s.name}>
                <tr className="cat"><th>{s.name || "Other"}</th>{storesCol && <th className="who">{n === 0 ? "Stores" : ""}</th>}
                  {slots(s).map((c, i) => <th key={i} className="num">{c === null ? "" : c || "Price"}</th>)}</tr>
                {s.rows.map((r) => (
                  <tr key={r.name} className="item">
                    <td>{storesCol ? <button type="button" className="rowlink" onClick={() => setOpen(r)}>{r.name}</button> : r.name}
                      {Object.values(r.cells).some((it) => follows.has(it.key)) && <span className="price-src" title={`Follows ${pos!.merchant}: change it in ${pos!.provider}`}>{pos!.provider}</span>}</td>
                    {storesCol && <td className="who"><Stores row={r} list={list} changing={changing} onOpen={() => setOpen(r)} /></td>}
                    {slots(s).map((c, i) => {
                      const it = c === null ? undefined : r.cells[c];
                      if (!it) return <td key={i} className="num none" />;
                      const id = at(store?.id ?? null, it.key), own = store && it.own[store.id] !== undefined;
                      const value = edits[id] ?? saved(it, store?.id ?? null);
                      return (
                        <td key={i} className="num" data-size={it.size}>
                          <input className={["pin", changing.has(id) && (proposed.has(id) ? "new" : "dirty"), store && it.shared && !!value && value !== it.price && "own"].filter(Boolean).join(" ")}
                            value={value} placeholder={it.price} disabled={follows.has(it.key)} inputMode="decimal" aria-label={`${it.name} ${it.size}`.trim() + (store ? ` at ${store.name}` : " price")}
                            onChange={(e) => put(store?.id ?? null, it.key, e.target.value)} onFocus={(e) => e.target.select()} />
                          {own && <small>others {it.price}</small>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const main = store ? visible.filter((it) => it.onTv) : visible;
  const rest = store ? visible.filter((it) => !it.onTv) : [];
  return (
    <>
      <div className="toolbar price-tools">
        <SearchBox value={term} onChange={setTerm} placeholder="Find an item" label="Find an item" />
        {pick && pick.length > 1 && <FilterPill label="Store" value={store?.id ?? ""} options={[{ value: "", label: "All" }, ...pick.map((s) => ({ value: s.id, label: s.name }))]}
          onChange={(v) => { if (!pending.length || confirm(`Leave without saving ${pending.length} price change${pending.length === 1 ? "" : "s"}?`)) router.push(v ? `/admin/prices?store=${v}` : "/admin/prices"); }} />}
        {names.length > 1 && <FilterPill label="Section" value={section} options={[{ value: "", label: "All" }, ...names]} onChange={setSection} />}
        {(differs.size > 0 || only) && <button type="button" className={`fpill${only ? " on" : ""}`} aria-pressed={!!only} onClick={() => setOnly(only ? "" : "1")}>{store ? "Own prices" : "Differs by store"} <b>{differs.size}</b></button>}
        <span className="sp" />
        <button type="button" className="secondary" onClick={() => setMany(true)}>Change many prices</button>
      </div>

      {pos && follows.size > 0 && <div className="notice">{follows.size} price{follows.size === 1 ? "" : "s"} here follow {pos.merchant} in {pos.provider}: change them there and the TVs
        show the new price within {pos.every === 1 ? "a minute" : `${pos.every} minutes`}. <a className="link" href={`/admin/locations/${store!.id}/pos`}>Point of sale</a></div>}
      {notice && <div className="notice ok" role="status">{notice}</div>}
      {error && <div className="notice bad" role="alert">{error}</div>}

      {main.length > 0 && table(main)}
      {main.length === 0 && (narrowed ? rest.length === 0 && <p className="muted">No items match.</p> : <p className="muted">None of {store?.name}&apos;s TVs shows a menu with prices yet.</p>)}
      {rest.length > 0 && (
        <details className="price-more" open={narrowed || main.length === 0}>
          <summary>Not on {store!.name}&apos;s TVs right now <span className="muted">({rest.length})</span></summary>
          {table(rest)}
        </details>
      )}

      {pending.length > 0 && (
        <div className="savebar" role="region" aria-label="Unsaved price changes">
          <b>{pending.length} unsaved change{pending.length === 1 ? "" : "s"}</b>
          <span className="sp" />
          <button className="secondary" onClick={() => { setEdits({}); setProposed(new Set()); setNotice(""); }} disabled={saving}>Discard</button>
          <button className="primary" onClick={saveAll} disabled={saving}>{saving ? "Saving…" : "Save prices"}</button>
        </div>
      )}
      {open && <PriceWindow row={open} list={list} edits={edits} onClose={() => setOpen(null)} onSave={save} />}
      {many && <PriceMany list={list} ai={ai} sections={names} found={narrowed ? visible.length : 0} onClose={() => setMany(false)} onChange={change} onProposed={propose} />}
    </>
  );
}

/** Who charges this: the same everywhere, how many stores differ, or the only stores that have it. */
function Stores({ row, list, changing, onOpen }: { row: PriceRow; list: PriceList; changing: Set<string>; onOpen: () => void }) {
  const items = Object.values(row.cells);
  const own = differing(row);
  const name = (id: string) => list.stores.find((s) => s.id === id)?.name ?? "";
  const has = [...new Set(items.flatMap((it) => it.only))];
  const shared = items.some((it) => it.shared);
  const dirty = list.stores.some((s) => items.some((it) => changing.has(at(s.id, it.key))));
  const where = shared ? "" : has.length === 1 ? `Only ${name(has[0])}` : `Only ${has.length} stores`;
  const text = [where, own.length ? `${own.length} store${own.length === 1 ? " differs" : "s differ"}` : ""].filter(Boolean).join(" · ");
  return <button type="button" className={`who-btn${own.length ? " some" : text ? "" : " same"}${dirty ? " dirty" : ""}`} onClick={onOpen} title={own.map(name).join("\n") || undefined}>{text || "Same everywhere"}</button>;
}
