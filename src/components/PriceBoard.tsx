"use client";
import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { PriceBook, PriceBookMenu } from "@/lib/queries";
import { bumpPrice, type PriceEntry } from "@/lib/prices";

/** Unsaved changes for one menu: its own prices, and each store's own prices ("" = back to the franchise price). */
interface MenuEdits { base: Record<string, string>; stores: Record<string, Record<string, string>> }
type Edits = Record<string, MenuEdits>;

const cellId = (menuId: string, storeId: string | null, key: string) => `${menuId}|${storeId ?? ""}|${key}`;

/**
 * A price grid in one of two places:
 *  - a store's Prices tab (book.store set): one column, the price at that store. On franchise menus an empty cell
 *    means "the franchise price" and typing gives the store its own price; on the store's own menus it is the price.
 *  - Franchise prices (book.store null): the price every store shows unless it has its own, and which stores do.
 * Either way the width doesn't grow with the number of stores.
 */
export function PriceBoard({ book, ai, franchiseHref, square }: {
  book: PriceBook; ai: boolean; franchiseHref?: string;
  /** at a store linked to Square: the prices that follow Square (changed there, not here) */
  square?: { merchant: string; provider?: string; keys: string[] };
}) {
  const fromSquare = new Set(square?.keys ?? []);
  const router = useRouter();
  const store = book.store;
  const [edits, setEdits] = useState<Edits>({});
  const [filter, setFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [proposed, setProposed] = useState<Set<string>>(new Set());

  const base = (m: PriceBookMenu, e: PriceEntry) => edits[m.id]?.base[e.key] ?? e.price;
  const own = (m: PriceBookMenu, sid: string, key: string) => edits[m.id]?.stores[sid]?.[key] ?? m.overrides[sid]?.[key] ?? "";

  function set(menuId: string, storeId: string | null, key: string, value: string, fromAi = false) {
    setEdits((prev) => {
      const m = prev[menuId] ?? { base: {}, stores: {} };
      const next: MenuEdits = storeId
        ? { ...m, stores: { ...m.stores, [storeId]: { ...m.stores[storeId], [key]: value } } }
        : { ...m, base: { ...m.base, [key]: value } };
      return { ...prev, [menuId]: next };
    });
    setProposed((p) => { const n = new Set(p); if (fromAi) n.add(cellId(menuId, storeId, key)); else n.delete(cellId(menuId, storeId, key)); return n; });
  }

  // edits that differ from what's saved
  const pending = useMemo(() => {
    let n = 0;
    for (const m of book.menus) {
      const e = edits[m.id];
      if (!e) continue;
      for (const en of m.entries) {
        if (e.base[en.key] !== undefined && e.base[en.key] !== en.price) n++;
        for (const [sid, o] of Object.entries(e.stores)) if (o[en.key] !== undefined && o[en.key] !== (m.overrides[sid]?.[en.key] ?? "")) n++;
      }
    }
    return n;
  }, [edits, book.menus]);

  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (e: PriceEntry) => words.every((w) => `${e.category} ${e.name} ${e.size}`.toLowerCase().includes(w));

  async function save() {
    setSaving(true); setError("");
    try {
      for (const m of book.menus) {
        const e = edits[m.id];
        if (!e) continue;
        const res = await fetch("/api/prices", {
          method: "PUT", headers: { "content-type": "application/json" },
          body: JSON.stringify({ menuId: m.id, version: m.version, base: e.base,
            stores: Object.fromEntries(Object.entries(e.stores).map(([sid, o]) => [sid, Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.trim() || null]))])) }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`${m.name}: ${data.error || "couldn't save"}`);
      }
      setEdits({}); setProposed(new Set());
      setNotice(store ? `Saved — ${store.name}'s TVs show the new prices within a minute.` : "Saved — every store without its own price shows the new prices within a minute.");
      router.refresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  // ---- change many prices at once (no AI needed)
  const [amount, setAmount] = useState("0.25");
  const [mode, setMode] = useState<"add" | "percent">("add");
  function adjust() {
    const a = parseFloat(amount);
    if (!Number.isFinite(a) || a === 0) return setError("Enter an amount, e.g. 0.25 or -1");
    setError("");
    let n = 0;
    for (const m of book.menus) {
      for (const e of m.entries.filter(shown)) {
        if (store && !m.storeId) { set(m.id, store.id, e.key, bumpPrice(own(m, store.id, e.key) || base(m, e), a, mode)); n++; }
        else if (m.canEditBase) { set(m.id, null, e.key, bumpPrice(base(m, e), a, mode)); n++; }
      }
    }
    setNotice(n ? `Changed ${n} price${n === 1 ? "" : "s"} — review, then Save.` : "Nothing to change for that search.");
  }

  // ---- ask the assistant
  const [ask, setAsk] = useState("");
  const [thinking, setThinking] = useState(false);
  async function runAi() {
    if (!ask.trim()) return;
    setThinking(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/ai/prices", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ orgId: book.org.id, storeId: store?.id ?? null, instruction: ask }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "The assistant couldn't do that");
      for (const c of data.changes as { menuId: string; storeId: string; key: string; price: string }[]) set(c.menuId, c.storeId || null, c.key, c.price, true);
      setNotice(`${data.summary}${data.changes.length ? " Highlighted below — review, then Save." : ""}`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setThinking(false);
    }
  }

  const onTv = store ? book.menus.filter((m) => m.onTv) : book.menus;
  const offTv = store ? book.menus.filter((m) => !m.onTv) : [];
  const priced = (list: PriceBookMenu[]) => list.filter((m) => m.entries.some(shown));

  const table = (m: PriceBookMenu) => {
    const rows = m.entries.filter(shown);
    const franchiseMenu = !m.storeId;
    let lastCat = "", lastItem = "";
    return (
      <div className="price-scroll">
        <table className="tbl prices">
          <thead>
            <tr>
              <th>Item</th><th>Size</th>
              {store
                ? <><th className="num">{franchiseMenu ? "This store" : "Price"}</th>{franchiseMenu && <th className="num ref">Franchise price</th>}</>
                : <><th className="num">Franchise price</th><th className="stores-col">Stores with their own price</th></>}
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => {
              const head = e.category !== lastCat ? (lastCat = e.category) : null;
              const firstSize = head !== null || e.name !== lastItem; // name once per item, sizes under it
              lastItem = e.name;
              const label = `${e.name} ${e.size}`.trim();
              return (
                <Fragment key={e.key}>
                  {head !== null && <tr className="cat"><td colSpan={4}>{head || "Other"}</td></tr>}
                  <tr className={firstSize ? "first" : "more"}>
                    <td>{firstSize ? e.name : ""}{fromSquare.has(e.key) && <span className="price-src" title={`This price follows ${square!.merchant} in ${square!.provider ?? "Square"}: change it there`}>{square!.provider ?? "Square"}</span>}</td>
                    <td className="muted">{e.size || "—"}</td>
                    {store && franchiseMenu ? (
                      <>
                        <td className="num">
                          <PriceInput value={own(m, store.id, e.key)} saved={m.overrides[store.id]?.[e.key] ?? ""} placeholder={base(m, e)}
                            ai={proposed.has(cellId(m.id, store.id, e.key))} label={`${label} at ${store.name}`} onChange={(v) => set(m.id, store.id, e.key, v)} />
                        </td>
                        <td className="num ref muted">{base(m, e)}</td>
                      </>
                    ) : (
                      <td className="num">
                        <PriceInput value={base(m, e)} saved={e.price} disabled={!m.canEditBase} ai={proposed.has(cellId(m.id, null, e.key))}
                          label={`${label} price`} onChange={(v) => set(m.id, null, e.key, v)} />
                      </td>
                    )}
                    {!store && <td className="stores-col"><StorePrices m={m} entry={e} stores={book.stores} /></td>}
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  const section = (m: PriceBookMenu) => (
    <section key={m.id} className="sec">
      <div className="sec-head"><div>
        <h2>{m.name}</h2>
        <p>{m.storeId
          ? `Only at ${m.storeName}.`
          : store
            ? `Franchise menu. Leave a price empty to use the franchise price; type one to charge something different at ${store.name}.`
            : `Every store shows these prices unless it has its own.`}</p>
      </div></div>
      {table(m)}
    </section>
  );

  return (
    <>
      {(!store || (franchiseHref && book.menus.some((m) => !m.storeId))) && (
        <p className="muted small price-intro">
          {store
            ? <>Changing a price at every store? Use <Link className="link" href={franchiseHref!}>franchise prices</Link>.</>
            : <>To change one store&apos;s prices, open the store and choose <b>Prices</b>.</>}
        </p>
      )}
      {ai && (
        <div className="ai-ask">
          <span className="ai-badge" aria-hidden>✦</span>
          <input value={ask} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => e.key === "Enter" && runAi()} disabled={thinking}
            placeholder={store ? "Ask the assistant — “raise all lattes 25¢ here”" : "Ask the assistant — “raise every iced drink by 5% everywhere”"}
            aria-label="Ask the assistant to change prices" />
          <button className="primary sm" onClick={runAi} disabled={thinking || !ask.trim()}>{thinking ? "Working…" : "Ask"}</button>
        </div>
      )}

      <div className="toolbar price-tools">
        <label className="search">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find an item, e.g. latte" aria-label="Find an item" />
        </label>
        <span className="sp" />
        <span className="muted small">Change {words.length ? "shown" : "all"} prices{store ? ` at ${store.name}` : " for every store"} by</span>
        <input className="adj" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount" inputMode="decimal" />
        <select value={mode} onChange={(e) => setMode(e.target.value as "add" | "percent")} aria-label="Amount or percent">
          <option value="add">$ amount</option><option value="percent">percent</option>
        </select>
        <button className="secondary sm" onClick={adjust}>Apply</button>
      </div>

      {notice && <div className="notice ok" role="status">{notice}</div>}
      {error && <div className="notice bad" role="alert">{error}</div>}

      {priced(onTv).map(section)}
      {store && priced(onTv).length === 0 && (
        <p className="muted">{words.length ? "Nothing matches that search on this store's TVs." : `None of ${store.name}'s TVs shows a menu with prices yet.`}</p>
      )}
      {store && priced(offTv).length > 0 && (
        <details className="price-more" open={words.length > 0 || priced(onTv).length === 0}>
          <summary>Franchise menus not on {store.name}&apos;s TVs <span className="muted">({priced(offTv).length})</span></summary>
          <p className="muted small">Set prices here now so they&apos;re right when a TV starts showing one of these.</p>
          {priced(offTv).map(section)}
        </details>
      )}

      {pending > 0 && (
        <div className="savebar" role="region" aria-label="Unsaved price changes">
          <b>{pending} unsaved change{pending === 1 ? "" : "s"}</b>
          <span className="sp" />
          <button className="secondary" onClick={() => { setEdits({}); setProposed(new Set()); setNotice(""); }} disabled={saving}>Discard</button>
          <button className="primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save prices"}</button>
        </div>
      )}
    </>
  );
}

/** Franchise prices: which stores charge something else for this item (a few by name, then a count). */
function StorePrices({ m, entry, stores }: { m: PriceBookMenu; entry: PriceEntry; stores: { id: string; name: string }[] }) {
  const own = stores.flatMap((s) => (m.overrides[s.id]?.[entry.key] ? [{ ...s, price: m.overrides[s.id][entry.key] }] : []));
  if (!own.length) return <span className="muted small">{stores.length ? "None" : "No stores yet"}</span>;
  return (
    <span className="store-prices small" title={own.map((s) => `${s.name}: ${s.price}`).join("\n")}>
      {own.slice(0, 3).map((s, i) => (
        <Fragment key={s.id}>{i > 0 && ", "}<Link className="link" href={`/admin/locations/${s.id}/prices`}>{s.name}</Link> {s.price}</Fragment>
      ))}
      {own.length > 3 && <span className="muted"> and {own.length - 3} more</span>}
    </span>
  );
}

/** A price cell. Empty store cells show the franchise price in grey, meaning "same as the franchise". */
function PriceInput({ value, saved, placeholder, disabled, ai, label, onChange }: {
  value: string; saved: string; placeholder?: string; disabled?: boolean; ai?: boolean; label: string; onChange: (v: string) => void;
}) {
  const cls = ["pin", value !== saved && "dirty", ai && value !== saved && "ai", placeholder !== undefined && value && "own"].filter(Boolean).join(" ");
  return <input className={cls} value={value} placeholder={placeholder} disabled={disabled} aria-label={label}
    title={placeholder !== undefined ? (value ? "This store's own price — clear it to use the franchise price" : "Same as the franchise price") : undefined}
    onChange={(e) => onChange(e.target.value)} />;
}

/** Franchise picker for platform admins with many franchises. */
export function OrgPicker({ orgs, current, path = "/admin/prices" }: { orgs: { id: string; name: string }[]; current: string; path?: string }) {
  const router = useRouter();
  return (
    <select className="org-pick" value={current} onChange={(e) => router.push(`${path}?org=${e.target.value}`)} aria-label="Franchise">
      {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </select>
  );
}
