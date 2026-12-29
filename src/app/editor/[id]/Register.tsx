"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Field, Modal } from "@/components/ui";
import type { Canvas, Design, MenuEl, TableEl } from "@/lib/design";
import type { MenuRegister, RegisterDish } from "@/lib/menu-register";
import { extractPrices, priceKey, priceLike } from "@/lib/prices";
import { matchStyle } from "@/lib/section-looks";
import { buildSection, priceSample } from "@/lib/section";
import { SectionDesigns, useTone } from "./SectionDesigns";

/** What the menu's store sells at its register, read when it's first needed. */
export interface RegisterState { data: MenuRegister | null; error: string; load: (store?: string) => void; loading: boolean }
export function useRegister(menuId: string, first: string | null): RegisterState {
  const [data, setData] = useState<MenuRegister | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const load = useCallback((store?: string) => {
    setLoading(true); setError("");
    const at = store ?? first;
    fetch(`/api/menus/${menuId}/register${at ? `?store=${at}` : ""}`).then(async (r) => {
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Couldn't read the items");
      setData(d.register);
      if (!d.register) setError("No store on this menu has Clover or Square connected any more.");
    }).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [menuId, first]);
  return { data, error, load, loading };
}

const catOf = (d: RegisterDish) => d.category.trim();
const NONE = "Not in a category";
const price = (d: RegisterDish, like: string) => { const c = d.cells.flatMap((x) => (x.cents ? [x.cents] : [])), a = Math.min(...c), b = Math.max(...c); return a === b ? priceLike(like, a) : `${priceLike(like, a)} – ${priceLike(like, b)}`; };

/** The Clover (or Square) tab: the register's categories, each of which can go on the slide as a section. */
export function RegisterTab({ provider, reg, design, at, cv, onAdd }: {
  provider: string; reg: RegisterState; design: Design; at: number; cv: Canvas; onAdd: (els: TableEl[]) => void;
}) {
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const { data, error, load, loading } = reg;
  useEffect(() => { if (!data && !loading && !error) load(); }, [data, loading, error, load]);
  // on the menu as it's being edited, saved or not
  const here = useMemo(() => {
    const ids = new Set(design.slides.flatMap((s) => s.elements.flatMap((e) => (e.type === "table" ? e.rows : e.type === "menu" ? e.items : []).flatMap((r) => r.pos ?? []))));
    for (const e of extractPrices(design)) { const f = data?.follows[e.key]; if (f) ids.add(f.id); }
    return (d: RegisterDish) => d.cells.some((c) => ids.has(c.id));
  }, [design, data]);
  const cats = useMemo(() => {
    const m = new Map<string, RegisterDish[]>();
    for (const d of data?.dishes ?? []) m.set(catOf(d), [...(m.get(catOf(d)) ?? []), d]);
    return [...m].sort((a, b) => +!a[0] - +!b[0] || a[0].localeCompare(b[0]));
  }, [data]);
  const words = find.trim().toLowerCase();
  const shown = words ? cats.filter(([c, ds]) => c.toLowerCase().includes(words) || ds.some((d) => d.name.toLowerCase().includes(words))) : cats;
  const picked = open !== null ? cats.find(([c]) => c === open) : null;

  return (
    <>
      <h3>Add from {data?.provider ?? provider}</h3>
      <p className="hint">Choose a category to add it as a section you can move, resize and restyle. Its prices keep following {data?.provider ?? provider}.</p>
      {data && data.stores.length > 1 && (
        <Field label="Items from"><select value={data.store.id} onChange={(e) => load(e.target.value)}>{data.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      )}
      {error ? <p className="hint err-text" role="alert">{error} <button type="button" className="linkbtn" onClick={() => load()}>Try again</button></p>
        : !data ? <p className="hint" role="status">Reading the items…</p>
          : !cats.length ? <p className="hint">{data.store.name} has no items with a price in {data.provider} yet.</p> : (
            <>
              {(cats.length > 6 || (data.dishes.length > 30)) && <input className="reg-find" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search items or categories" aria-label="Search items or categories" />}
              <div className="reg-cats">
                {shown.map(([c, ds]) => {
                  const on = ds.filter(here).length;
                  return (
                    <button key={c} type="button" className="reg-cat" onClick={() => setOpen(c)}>
                      <span><b>{c || NONE}</b><i>{ds.length} item{ds.length === 1 ? "" : "s"}{on ? ` · ${on === ds.length ? "all" : on} on this menu` : ""}</i></span>
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
                    </button>
                  );
                })}
                {!shown.length && <p className="hint" style={{ padding: "10px 2px" }}>Nothing matches “{find}”.</p>}
              </div>
            </>
          )}
      {picked && data && <SectionDialog key={open} category={picked[0]} dishes={picked[1]} provider={data.provider} here={here} design={design} at={at} cv={cv} onClose={() => setOpen(null)} onAdd={(els) => { setOpen(null); onAdd(els); }} />}
    </>
  );
}

/** Which items of a category, in which design. */
function SectionDialog({ category, dishes, provider, here, design, at, cv, onClose, onAdd }: {
  category: string; dishes: RegisterDish[]; provider: string; here: (d: RegisterDish) => boolean; design: Design; at: number; cv: Canvas; onClose: () => void; onAdd: (els: TableEl[]) => void;
}) {
  const slide = design.slides[at], tone = useTone(slide, cv), like = useMemo(() => priceSample(design), [design]);
  const [title, setTitle] = useState(category);
  // what's on the menu already isn't put on it twice, unless it all is
  const [on, setOn] = useState(() => { const fresh = dishes.filter((d) => !here(d)); return new Set((fresh.length ? fresh : dishes).map((d) => d.id)); });
  const [style, setStyle] = useState(() => (matchStyle(design, at) ? "match" : slide.elements.some((e) => e.type === "image" && e.locked) ? "glass" : "clean"));
  const [takes, setTakes] = useState(true);
  const chosen = useMemo(() => dishes.filter((d) => on.has(d.id)), [dishes, on]);
  const draw = useCallback((s: string) => buildSection(design, at, (chosen.length ? chosen : dishes).slice(0, 3), { title: title || "Title", style: s, tone })[0], [design, at, chosen, dishes, title, category, tone]);
  const flip = (id: string) => setOn((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  return (
    <Modal open onClose={onClose} title={category ? `Add ${category}` : "Add items"} width={940}
      footer={<><span className="reg-count">{chosen.length ? `${chosen.length} item${chosen.length === 1 ? "" : "s"}` : "Choose at least one item"}</span><span className="sp" />
        <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" disabled={!chosen.length} onClick={() => onAdd(buildSection(design, at, chosen, { title: title.trim(), style, tone, ...(takes && category ? { takes: category } : null) }))}>Add to slide</button></>}>
      <div className="reg-pick">
        <div>
          <Field label="Section title"><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} /></Field>
          <div className="reg-all"><b>Items</b><span className="sp" />
            <button type="button" className="linkbtn" onClick={() => setOn(new Set(dishes.map((d) => d.id)))}>Select all</button>
            <button type="button" className="linkbtn" onClick={() => setOn(new Set())}>Select none</button></div>
          <div className="reg-items">
            {dishes.map((d) => (
              <label key={d.id} className="reg-item"><input type="checkbox" checked={on.has(d.id)} onChange={() => flip(d.id)} />
                <span><b>{d.name}</b>{(here(d) || d.out) && <i>{[here(d) && "On this menu already", d.out && "Sold out now"].filter(Boolean).join(" · ")}</i>}</span><em>{price(d, like)}</em></label>
            ))}
          </div>
          {category && <label className="reg-takes"><span><b>Add new items by themselves</b><i>When something new is added to {category} in {provider}, it joins this section.</i></span>
            <span className="switch"><input type="checkbox" checked={takes} onChange={(e) => setTakes(e.target.checked)} aria-label="Add new items by themselves" /><span /></span></label>}
        </div>
        <div>
          <div className="reg-all"><b>Design</b></div>
          <SectionDesigns design={design} at={at} cv={cv} draw={draw} value={style} onPick={setStyle} width={138} />
          <p className="hint" style={{ margin: "10px 0 0" }}>You can change the fonts, colours and size later.</p>
        </div>
      </div>
    </Modal>
  );
}

/** In a section's properties: which of its prices follow the register, and whether new items join it. */
export function FollowsRegister({ el, category, reg, provider, patch }: { el: TableEl | MenuEl; category: string; reg: RegisterState; provider: string; patch: (p: Record<string, unknown>, key?: string) => void }) {
  const { data, error, loading, load } = reg;
  const cats = useMemo(() => [...new Set([...(data?.dishes ?? []).map(catOf), ...(el.takes ? [el.takes] : [])])].sort((a, b) => a.localeCompare(b)), [data, el.takes]);
  const rows = el.type === "table"
    ? el.rows.map((r) => ({ name: r.name, on: el.columns.some((c, i) => r.prices[i]?.trim() && (r.pos?.[i] || data?.follows[priceKey(category, r.name, [c.group, c.label].filter(Boolean).join(" "))])) }))
    : el.items.map((r) => ({ name: r.name, on: !!(r.pos?.[0] || data?.follows[priceKey(category, r.name)]) }));
  const off = rows.filter((r) => !r.on && r.name.trim());
  return (
    <details className="grp inpanel" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open && !data && !loading) load(); }}>
      <summary><b>{provider}</b><span>{el.takes ? `Takes new ${el.takes}` : ""}</span></summary>
      <div>
        {!data ? <p className="hint">{error || "Reading the items…"}</p> : (
          <>
            <p className="hint">{!off.length ? `Every price here follows ${provider}.` : off.length === rows.length ? `None of these prices follow ${provider} yet.` : <>These don&apos;t follow {provider}: {off.slice(0, 6).map((r) => r.name).join(", ")}{off.length > 6 ? ` and ${off.length - 6} more` : ""}.</>}
              {off.length > 0 && <> Link them under <b>Point of sale</b> on the store&apos;s page, or add them again from the {provider} tab.</>}</p>
            <div className="stack"><label>New items join from</label>
              <select value={el.takes ?? ""} onChange={(e) => patch({ takes: e.target.value || undefined })}>
                <option value="">Off</option>
                {cats.filter(Boolean).map((c) => <option key={c} value={c}>{c}</option>)}
              </select></div>
          </>
        )}
      </div>
    </details>
  );
}
