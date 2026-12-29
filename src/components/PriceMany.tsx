"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { Field, Modal } from "./ui";
import { Footer } from "./forms";

/** items: "" = all, "shown" = the ones the list is narrowed to, else a section */
export interface ManyPrices { items: string; amount: number; mode: "add" | "percent" }

/** Many prices at once, by an amount or in words. The new prices go into the list to check; nothing is saved here. */
export function PriceMany({ org, store, ai, sections, found, onClose, onChange, onProposed }: {
  org: string; store: { id: string; name: string }; ai: boolean; sections: { value: string; label: string }[];
  /** how many prices the list is narrowed to (0: it isn't) */
  found: number;
  onClose: () => void; onChange: (m: ManyPrices) => void;
  onProposed: (changes: { key: string; price: string }[], text: string) => void;
}) {
  const [items, setItems] = useState(found ? "shown" : "");
  const [way, setWay] = useState<1 | -1>(1);
  const [amount, setAmount] = useState("0.25");
  const [mode, setMode] = useState<"add" | "percent">("add");
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const a = Number(amount.replace(/[$%\s]/g, ""));

  async function assistant() {
    setBusy(true); setError("");
    try {
      const r = await api<{ summary: string; changes: { key: string; price: string }[] }>("POST", "/api/ai/prices", { orgId: org, storeId: store.id, instruction: ask });
      onProposed(r.changes, r.summary);
    } catch (e: any) { setError(e.message); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={`Change many prices at ${store.name}`}>
      <form onSubmit={(e) => { e.preventDefault(); if (ask.trim()) assistant(); else if (a > 0) onChange({ items, amount: a * way, mode }); }}>
        <Field label="Which items">
          <select value={items} onChange={(e) => setItems(e.target.value)}>
            {found > 0 && <option value="shown">The ones in the list now ({found} price{found === 1 ? "" : "s"})</option>}
            <option value="">All items</option>
            {sections.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </Field>
        <div className="fld-row three">
          <Field label="Change"><select value={way} onChange={(e) => setWay(Number(e.target.value) as 1 | -1)}><option value={1}>Raise</option><option value={-1}>Lower</option></select></Field>
          <Field label="By"><input value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="In"><select value={mode} onChange={(e) => setMode(e.target.value as "add" | "percent")}><option value="add">Dollars</option><option value="percent">Percent</option></select></Field>
        </div>
        {ai && (
          <>
            <div className="or"><span>or say it in your own words</span></div>
            <Field label="Ask the assistant"><textarea rows={2} value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Raise all lattes 25¢" /></Field>
          </>
        )}
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} busyText="Working…" disabled={!ask.trim() && !(a > 0)} onCancel={onClose} submit="Show new prices" /></div>
      </form>
    </Modal>
  );
}
