"use client";
import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { PriceEdit, PriceItem, PriceList } from "@/lib/price-list";
import { bumpPrice } from "@/lib/prices";
import { api } from "@/lib/client";
import { FilterPill, SearchBox } from "./ui";
import { PriceEverywhere } from "./PriceEverywhere";
import { PriceMany, type ManyPrices } from "./PriceMany";
import { find } from "@/lib/match";

/** One line of the list: an item with its sizes. */
interface PriceRow { name: string; category: string; cells: Record<string, PriceItem> }
interface Section { name: string; cols: string[]; rows: PriceRow[] }

const same = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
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
 * What a store charges, one line per item. A price that differs from the other stores' says so; emptying it goes back
 * to theirs. New prices are saved for this store, or for every store at once.
 */
export function PriceBoard({ list, store, ai, others }: {
  list: PriceList; store: { id: string; name: string }; ai: boolean;
  /** the franchise has other stores, whose prices this login may change */
  others: boolean;
}) {
  const router = useRouter();
  const pos = list.pos[store.id];
  const follows = new Set(pos?.keys);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [proposed, setProposed] = useState<Set<string>>(new Set());
  // Search opens this page on one item (?q=)
  const asked = useSearchParams().get("q") ?? "";
  const [term, setTerm] = useState(asked);
  useEffect(() => { if (asked) { setTerm(asked); setSection(""); setOnly(""); } }, [asked]);
  const [section, setSection] = useState("");
  const [only, setOnly] = useState("");
  const [many, setMany] = useState(false);
  const [everywhere, setEverywhere] = useState(false);
  const [sending, setSending] = useState(false);
  const [refreshing, refresh] = useTransition();
  const saving = sending || refreshing;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const byKey = useMemo(() => new Map(list.items.map((it) => [it.key, it])), [list.items]);
  /** what's saved for this store */
  const saved = (it: PriceItem) => it.own[store.id] ?? it.price;
  const pending: PriceEdit[] = useMemo(() => Object.entries(edits).flatMap(([key, v]): PriceEdit[] => {
    const it = byKey.get(key);
    if (!it) return [];
    const was = it.own[store.id] ?? it.price, price = v.trim();
    // an emptied price goes back to the other stores'
    if (!price) return it.own[store.id] !== undefined ? [{ key, store: store.id, price: null, was }] : [];
    return price === was ? [] : [{ key, store: store.id, price, was }];
  }), [edits, byKey, store.id]);
  const changing = useMemo(() => new Set(pending.map((p) => p.key)), [pending]);

  // leaving the page (another tab, another store) with prices not saved yet asks first; Cmd/Ctrl+S saves directly
  const unsaved = pending.length;
  const saveRef = useRef<() => void>(() => {});
  saveRef.current = () => { if (unsaved && !saving) save(); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveRef.current();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (!unsaved) return;
    const text = `Leave without saving ${unsaved} price change${unsaved === 1 ? "" : "s"}?`;
    const click = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.metaKey || e.ctrlKey || confirm(text)) return;
      e.preventDefault(); e.stopPropagation();
    };
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("click", click, true); addEventListener("beforeunload", unload);
    return () => { removeEventListener("click", click, true); removeEventListener("beforeunload", unload); };
  }, [unsaved]);

  const put = (key: string, v: string) => {
    setEdits((e) => ({ ...e, [key]: v }));
    setProposed((p) => { const n = new Set(p); n.delete(key); return n; });
  };
  /** changes worked out for the user (many at once, or the assistant's): shown highlighted, not saved yet */
  function propose(changes: { key: string; price: string }[], text: string) {
    setEdits((e) => ({ ...e, ...Object.fromEntries(changes.map((c) => [c.key, c.price])) }));
    setProposed(new Set(changes.map((c) => c.key)));
    setNotice(changes.length ? `${text} Check the highlighted prices, then save.` : text);
    setError(""); setMany(false);
  }

  async function save(at?: "same" | "all") {
    setSending(true); setError("");
    const sent = edits;
    try {
      await api("PUT", "/api/prices", { org: list.org.id, changes: pending, everywhere: at });
      setEverywhere(false);
      // the typed prices stay in the list until the saved ones are there to take their place
      refresh(() => {
        router.refresh();
        setEdits((e) => Object.fromEntries(Object.entries(e).filter(([k, v]) => sent[k] !== v))); setProposed(new Set());
        setNotice(`Saved. ${at ? "Every store's" : `${store.name}'s`} TVs show the new prices within a minute.`);
      });
    } catch (e: any) { setError(e.message); } finally { setSending(false); }
  }

  const names = [...new Map(list.items.map((it) => [same(it.category), it.category || "Other"]))].map(([value, label]) => ({ value: value || "-", label }));
  const shown = find(list.items, term, (it) => `${it.category} ${it.name} ${it.size}`).filter((it) => (!section || (same(it.category) || "-") === section));
  const differs = new Set(list.items.filter((it) => Object.keys(it.own).length).map((it) => `${same(it.category)}|${same(it.name)}`));
  const visible = only ? shown.filter((it) => differs.has(`${same(it.category)}|${same(it.name)}`)) : shown;
  const narrowed = !!term.trim() || !!section || !!only;

  function change(m: ManyPrices) {
    const pool = m.items === "shown" ? visible : m.items ? list.items.filter((it) => (same(it.category) || "-") === m.items) : list.items;
    const out: { key: string; price: string }[] = [];
    for (const it of pool) {
      if (follows.has(it.key)) continue;
      const from = edits[it.key]?.trim() || saved(it), price = bumpPrice(from, m.amount, m.mode);
      if (price !== from) out.push({ key: it.key, price });
    }
    propose(out, out.length ? `${out.length} price${out.length === 1 ? "" : "s"} changed.` : "Nothing to change there.");
  }

  const table = (items: PriceItem[]) => {
    const secs = sections(items);
    const wide = Math.max(1, ...secs.map((s) => s.cols.length));
    // a section with fewer sizes keeps its prices at the right, under the others' last ones
    const slots = (s: Section) => [...Array<null>(wide - s.cols.length).fill(null), ...s.cols];
    return (
      <div className="price-scroll">
        <table className="tbl prices">
          <tbody>
            {secs.map((s) => (
              <Fragment key={s.name}>
                <tr className="cat"><th>{s.name || "Other"}</th>
                  {slots(s).map((c, i) => <th key={i} className="num">{c === null ? "" : c || "Price"}</th>)}</tr>
                {s.rows.map((r) => (
                  <tr key={r.name} className="item">
                    <td>{r.name}
                      {Object.values(r.cells).some((it) => follows.has(it.key)) && <span className="price-src" title={`Follows ${pos!.merchant}: change it in ${pos!.provider}`}>{pos!.provider}</span>}</td>
                    {slots(s).map((c, i) => {
                      const it = c === null ? undefined : r.cells[c];
                      if (!it) return <td key={i} className="num none" />;
                      const id = it.key, own = it.own[store.id] !== undefined;
                      const value = edits[id] ?? saved(it);
                      return (
                        <td key={i} className="num" data-size={it.size}>
                          <input className={["pin", changing.has(id) && (proposed.has(id) ? "new" : "dirty"), it.shared && !!value && value !== it.price && "own"].filter(Boolean).join(" ")}
                            value={value} placeholder={it.price} disabled={follows.has(it.key)} inputMode="decimal" aria-label={`${it.name} ${it.size}`.trim() + " price"}
                            onChange={(e) => put(id, e.target.value)} onFocus={(e) => e.target.select()} />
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

  const main = visible.filter((it) => it.onTv);
  const rest = visible.filter((it) => !it.onTv);
  return (
    <>
      <div className="toolbar price-tools">
        <SearchBox value={term} onChange={setTerm} placeholder="Find an item" label="Find an item" />
        {names.length > 1 && <FilterPill label="Section" value={section} options={[{ value: "", label: "All" }, ...names]} onChange={setSection} />}
        {(differs.size > 0 || only) && <button type="button" className={`fpill${only ? " on" : ""}`} aria-pressed={!!only} onClick={() => setOnly(only ? "" : "1")}>Differs from other stores <b>{differs.size}</b></button>}
        <span className="sp" />
        <button type="button" className="secondary" onClick={() => setMany(true)}>Change many prices</button>
      </div>

      {pos && follows.size > 0 && <div className="notice">{follows.size} price{follows.size === 1 ? "" : "s"} here follow {pos.merchant} in {pos.provider}: change them there and the TVs
        show the new price within {pos.every === 1 ? "a minute" : `${pos.every} minutes`}. <a className="link" href={`/admin/locations/${store.id}/pos`}>Point of sale</a></div>}
      {notice && <div className="notice ok" role="status">{notice}</div>}
      {error && <div className="notice bad" role="alert">{error}</div>}

      {main.length > 0 && table(main)}
      {main.length === 0 && (narrowed ? rest.length === 0 && <p className="muted">No items match.</p> : <p className="muted">None of {store.name}&apos;s TVs shows a menu with prices yet.</p>)}
      {rest.length > 0 && (
        <details className="price-more" open={narrowed || main.length === 0}>
          <summary>Not on {store.name}&apos;s TVs right now <span className="muted">({rest.length})</span></summary>
          {table(rest)}
        </details>
      )}

      {pending.length > 0 && (
        <div className="savebar" role="region" aria-label="Unsaved price changes">
          <b>{pending.length} unsaved change{pending.length === 1 ? "" : "s"}</b>
          <span className="sp" />
          <button className="secondary" onClick={() => { setEdits({}); setProposed(new Set()); setNotice(""); }} disabled={saving}>Discard</button>
          {others && <button className="secondary" onClick={() => setEverywhere(true)} disabled={saving}>Save at every store…</button>}
          <button className="primary" onClick={() => save()} disabled={saving}>{saving ? "Saving…" : others ? `Save for ${store.name}` : "Save prices"}</button>
        </div>
      )}
      {everywhere && <PriceEverywhere org={list.org.id} store={store} changes={pending} items={byKey} busy={saving} error={error} onClose={() => setEverywhere(false)} onSave={save} />}
      {many && <PriceMany org={list.org.id} store={store} ai={ai} sections={names} found={narrowed ? visible.length : 0} onClose={() => setMany(false)} onChange={change} onProposed={propose} />}
    </>
  );
}
