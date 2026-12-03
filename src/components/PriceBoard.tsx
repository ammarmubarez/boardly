"use client";
import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { PriceBook, PriceBookMenu } from "@/lib/queries";
import { bumpPrice, type PriceEntry } from "@/lib/prices";

/** Unsaved changes for one menu: its own prices, and each store's own prices ("" = back to the menu price). */
interface MenuEdits { base: Record<string, string>; stores: Record<string, Record<string, string>> }
type Edits = Record<string, MenuEdits>;

const cellId = (menuId: string, storeId: string | null, key: string) => `${menuId}|${storeId ?? ""}|${key}`;

export function PriceBoard({ book, ai }: { book: PriceBook; ai: boolean }) {
  const router = useRouter();
  const [edits, setEdits] = useState<Edits>({});
  const [filter, setFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [proposed, setProposed] = useState<Set<string>>(new Set());

  const storesOf = (m: PriceBookMenu) => (m.storeId ? [] : book.stores);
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
      setEdits({}); setProposed(new Set()); setNotice("Saved — TVs show the new prices within a minute.");
      router.refresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  // ---- bulk adjust (no AI needed)
  const [amount, setAmount] = useState("0.25");
  const [mode, setMode] = useState<"add" | "percent">("add");
  const [target, setTarget] = useState("base");
  function adjust() {
    const a = parseFloat(amount);
    if (!Number.isFinite(a) || a === 0) return setError("Enter an amount, e.g. 0.25 or -1");
    setError("");
    let n = 0;
    for (const m of book.menus) {
      for (const e of m.entries.filter(shown)) {
        if (target === "base" || (m.storeId && m.storeId === target)) {
          if (!m.canEditBase) continue;
          set(m.id, null, e.key, bumpPrice(base(m, e), a, mode)); n++;
        } else if (!m.storeId && book.stores.some((s) => s.id === target)) {
          set(m.id, target, e.key, bumpPrice(own(m, target, e.key) || base(m, e), a, mode)); n++;
        }
      }
    }
    setNotice(n ? `Changed ${n} price${n === 1 ? "" : "s"} — review, then Save.` : "Nothing to change for that selection.");
  }

  // ---- ask the assistant
  const [ask, setAsk] = useState("");
  const [thinking, setThinking] = useState(false);
  async function runAi() {
    if (!ask.trim()) return;
    setThinking(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/ai/prices", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: book.org.id, instruction: ask }) });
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

  return (
    <>
      {ai && (
        <div className="ai-ask">
          <span className="ai-badge" aria-hidden>✦</span>
          <input value={ask} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => e.key === "Enter" && runAi()} disabled={thinking}
            placeholder={book.stores.length > 1 ? `Ask the assistant — “raise all lattes 25¢ at ${book.stores[1].name}”` : "Ask the assistant — “raise every iced drink by 5%”"} aria-label="Ask the assistant to change prices" />
          <button className="primary sm" onClick={runAi} disabled={thinking || !ask.trim()}>{thinking ? "Working…" : "Ask"}</button>
        </div>
      )}

      <div className="toolbar price-tools">
        <label className="search">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find an item, e.g. latte" aria-label="Find an item" />
        </label>
        <span className="sp" />
        <span className="muted small">Change {words.length ? "shown" : "all"} prices by</span>
        <input className="adj" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount" inputMode="decimal" />
        <select value={mode} onChange={(e) => setMode(e.target.value as "add" | "percent")} aria-label="Amount or percent">
          <option value="add">$ amount</option><option value="percent">percent</option>
        </select>
        <span className="muted small">at</span>
        <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Which prices">
          <option value="base">Menu price (all stores)</option>
          {book.stores.map((s) => <option key={s.id} value={s.id}>{s.name} only</option>)}
        </select>
        <button className="secondary sm" onClick={adjust}>Apply</button>
      </div>

      {notice && <div className="notice ok" role="status">{notice}</div>}
      {error && <div className="notice bad" role="alert">{error}</div>}

      {book.menus.filter((m) => m.entries.length).map((m) => {
        const stores = storesOf(m);
        const rows = m.entries.filter(shown);
        if (!rows.length) return null;
        let lastCat = "", lastItem = "";
        return (
          <section key={m.id} className="sec">
            <div className="sec-head">
              <div>
                <h2>{m.name}</h2>
                <p>{m.storeId ? `Only at ${m.storeName}` : `Franchise-wide · ${book.stores.length} store${book.stores.length === 1 ? "" : "s"}. A store price replaces the menu price on that store's TVs.`}</p>
              </div>
            </div>
            <div className="price-scroll">
              <table className="tbl prices">
                <thead>
                  <tr>
                    <th>Item</th><th>Size</th>
                    <th className="num">{m.storeId ? "Price" : "Menu price"}</th>
                    {stores.map((s) => <th key={s.id} className="num">{s.name}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e) => {
                    const head = e.category !== lastCat ? (lastCat = e.category) : null;
                    const firstSize = head !== null || e.name !== lastItem; // name shown once per item, sizes under it
                    lastItem = e.name;
                    return (
                      <Fragment key={e.key}>
                        {head !== null && <tr className="cat"><td colSpan={3 + stores.length}>{head || "Other"}</td></tr>}
                        <tr className={firstSize ? "first" : "more"}>
                          <td>{firstSize ? e.name : ""}</td>
                          <td className="muted">{e.size || "—"}</td>
                          <td className="num">
                            <PriceInput value={base(m, e)} saved={e.price} disabled={!m.canEditBase} ai={proposed.has(cellId(m.id, null, e.key))}
                              label={`${e.name} ${e.size} menu price`} onChange={(v) => set(m.id, null, e.key, v)} />
                          </td>
                          {stores.map((s) => (
                            <td key={s.id} className="num">
                              <PriceInput value={own(m, s.id, e.key)} saved={m.overrides[s.id]?.[e.key] ?? ""} placeholder={base(m, e)} ai={proposed.has(cellId(m.id, s.id, e.key))}
                                label={`${e.name} ${e.size} at ${s.name}`} onChange={(v) => set(m.id, s.id, e.key, v)} />
                            </td>
                          ))}
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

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

/** A price cell. Empty store cells show the menu price in grey, meaning "same as the menu". */
function PriceInput({ value, saved, placeholder, disabled, ai, label, onChange }: {
  value: string; saved: string; placeholder?: string; disabled?: boolean; ai?: boolean; label: string; onChange: (v: string) => void;
}) {
  const cls = ["pin", value !== saved && "dirty", ai && value !== saved && "ai", placeholder !== undefined && value && "own"].filter(Boolean).join(" ");
  return <input className={cls} value={value} placeholder={placeholder} disabled={disabled} aria-label={label}
    title={placeholder !== undefined ? (value ? "This store's own price — clear it to use the menu price" : "Same as the menu price") : undefined}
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
