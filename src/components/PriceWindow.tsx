"use client";
import { useState } from "react";
import type { PriceEdit, PriceItem, PriceList } from "@/lib/price-list";
import { Modal } from "./ui";
import { Footer } from "./forms";
import { differing, type PriceRow } from "./PriceBoard";

/** One item at every store: what they all charge, and the stores that charge something else. */
export function PriceWindow({ row, list, edits, onClose, onSave }: {
  row: PriceRow; list: PriceList;
  /** prices typed in the list and not saved yet ("store|key") */
  edits: Record<string, string>;
  onClose: () => void; onSave: (changes: PriceEdit[]) => Promise<void>;
}) {
  const items = Object.values(row.cells);
  const has = (s: string, it: PriceItem) => it.shared || it.only.includes(s);
  const start = [...new Set([...differing(row), ...list.stores.filter((s) => items.some((it) => edits[`${s.id}|${it.key}`]?.trim())).map((s) => s.id)])];
  const [rows, setRows] = useState<string[]>(() => list.stores.filter((s) => start.includes(s.id)).map((s) => s.id));
  const [typed, setTyped] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(edits).filter(([id]) => items.some((it) => id.slice(id.indexOf("|") + 1) === it.key))));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = (id: string) => list.stores.find((s) => s.id === id)!.name;
  const everyone = (it: PriceItem) => typed[`|${it.key}`] ?? it.price;
  const at = (s: string, it: PriceItem) => typed[`${s}|${it.key}`] ?? it.own[s] ?? everyone(it);
  const follows = (s: string, it: PriceItem) => !!list.pos[s]?.keys.includes(it.key);
  const set = (id: string, v: string) => setTyped((t) => ({ ...t, [id]: v }));
  const others = list.stores.filter((s) => !rows.includes(s.id) && items.some((it) => has(s.id, it)));
  const pos = others.filter((s) => items.some((it) => follows(s.id, it)));
  const single = !items.some((it) => it.shared) && new Set(items.flatMap((it) => it.only)).size === 1;

  const changes: PriceEdit[] = [];
  for (const it of items) {
    const all = everyone(it).trim();
    if (all && all !== it.price) changes.push({ key: it.key, store: null, price: all, was: it.price });
    for (const s of list.stores) {
      if (!has(s.id, it) || follows(s.id, it)) continue;
      const was = it.own[s.id] ?? it.price;
      if (!rows.includes(s.id)) { if (it.own[s.id] !== undefined) changes.push({ key: it.key, store: s.id, price: null, was }); continue; }
      const v = typed[`${s.id}|${it.key}`]?.trim();
      if (v === undefined || v === was) continue;
      if (v) changes.push({ key: it.key, store: s.id, price: v, was });
      else if (it.own[s.id] !== undefined) changes.push({ key: it.key, store: s.id, price: null, was });
    }
  }

  async function submit() {
    if (!changes.length) return onClose();
    setBusy(true); setError("");
    try { await onSave(changes); onClose(); } catch (e: any) { setError(e.message); setBusy(false); }
  }
  const cell = (s: string | null, it: PriceItem) => (
    <td key={it.key} className="num" data-size={it.size}>
      {(!s || has(s, it)) && <input className={`pin${s && at(s, it).trim() && at(s, it) !== everyone(it) ? " own" : ""}`} value={s ? at(s, it) : everyone(it)} placeholder={s ? everyone(it) : it.price} inputMode="decimal"
        disabled={!!s && follows(s, it)} title={s && follows(s, it) ? `Follows ${list.pos[s].provider}: change it there` : undefined}
        aria-label={`${row.name} ${it.size}`.trim() + (s ? ` at ${name(s)}` : single ? "" : " at every store")} onChange={(e) => set(`${s ?? ""}|${it.key}`, e.target.value)} onFocus={(e) => e.target.select()} />}
    </td>
  );
  return (
    <Modal open onClose={onClose} title={row.name} width={Math.max(560, 330 + items.length * 100)}>
      <form className="price-win" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="price-scroll">
          <table className="tbl prices">
            <tbody>
              <tr className="cat"><th>{row.category}</th>{items.map((it) => <th key={it.key} className="num">{it.size || "Price"}</th>)}<th /></tr>
              <tr className="item all"><td><b>{single ? name(items[0].only[0]) : items.some((it) => it.shared) ? "Every store" : "Every store that has it"}</b></td>{items.map((it) => cell(null, it))}<td className="act" /></tr>
              {rows.length > 0 && <tr className="cat sub"><th colSpan={items.length + 2}>Except</th></tr>}
              {rows.map((s) => (
                <tr key={s} className="item">
                  <td>{name(s)}{items.some((it) => follows(s, it)) && <span className="price-src">{list.pos[s].provider}</span>}</td>
                  {items.map((it) => cell(s, it))}
                  <td className="act">{!items.some((it) => follows(s, it)) && <button type="button" className="x sm" aria-label={`${name(s)}: charge the same as every store`} title="Charge the same as every store"
                    onClick={() => { setRows((r) => r.filter((x) => x !== s)); setTyped((t) => Object.fromEntries(Object.entries(t).filter(([id]) => !id.startsWith(`${s}|`)))); }}>
                    <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!single && others.length > 0 && (
          <select className="price-add" value="" aria-label="Different price at a store" onChange={(e) => e.target.value && setRows((r) => [...r, e.target.value])}>
            <option value="">+ Different price at a store…</option>
            {others.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        {pos.length > 0 && <p className="muted small">{pos.length <= 3 ? pos.map((s) => s.name).join(", ") : `${pos.length} stores`} follow{pos.length === 1 ? "s" : ""} the point of sale for this item, so a new price here doesn&apos;t change {pos.length === 1 ? "it" : "them"}.</p>}
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} disabled={!changes.length} onCancel={onClose} submit="Save" /></div>
      </form>
    </Modal>
  );
}
