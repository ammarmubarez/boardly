"use client";
import { useEffect, useState } from "react";
import type { PriceEdit, PriceItem, PriceList } from "@/lib/price-list";
import { api } from "@/lib/client";
import { Modal } from "./ui";
import { Footer } from "./forms";

/** A store's new prices, for every store: what changes, and which stores charge something else today. */
export function PriceEverywhere({ org, store, changes, items, busy, error, onClose, onSave }: {
  org: string; store: { id: string; name: string }; changes: PriceEdit[]; items: Map<string, PriceItem>;
  busy: boolean; error: string; onClose: () => void; onSave: (at: "same" | "all") => void;
}) {
  const [all, setAll] = useState<PriceList | null>(null);
  const [too, setToo] = useState(false);
  const [failed, setFailed] = useState("");
  useEffect(() => { api<PriceList>("GET", `/api/prices?org=${org}`).then(setAll, (e) => setFailed(e.message)); }, [org]);

  const keys = new Set(changes.map((c) => c.key));
  const theirs = all?.items.filter((it) => keys.has(it.key)) ?? [];
  const others = (all?.stores ?? []).filter((s) => s.id !== store.id);
  const follows = (s: string, key: string) => !!all?.pos[s]?.keys.includes(key);
  const differ = others.filter((s) => theirs.some((it) => it.own[s.id] !== undefined && !follows(s.id, it.key)));
  const till = others.filter((s) => theirs.some((it) => follows(s.id, it.key)));
  const list = (x: { name: string }[]) => (x.length > 3 ? `${x.slice(0, 2).map((s) => s.name).join(", ")} and ${x.length - 2} more` : x.map((s) => s.name).join(", "));
  const label = (it: PriceItem) => [it.name, it.size].filter(Boolean).join(" · ");
  const n = changes.length;
  return (
    <Modal open onClose={onClose} title={`Save ${n === 1 ? "this price" : `${n} prices`} at every store`}>
      <form onSubmit={(e) => { e.preventDefault(); onSave(too ? "all" : "same"); }}>
        <ul className="pe-list">
          {changes.slice(0, 6).map((c) => { const it = items.get(c.key)!; return <li key={c.key}><span>{label(it)}</span><s>{c.was}</s><b>{c.price ?? it.price}</b></li>; })}
          {n > 6 && <li className="muted">and {n - 6} more</li>}
        </ul>
        {differ.length > 0 && (
          <label className="check"><input type="checkbox" checked={too} onChange={(e) => setToo(e.target.checked)} />
            <span>Also change {differ.length === 1 ? differ[0].name : `the ${differ.length} stores`} charging something different now{differ.length > 1 && <span className="muted"> ({list(differ)})</span>}</span></label>
        )}
        {till.length > 0 && <p className="muted small">{list(till)} {till.length === 1 ? "keeps its" : "keep their"} point of sale prices for the items that follow it.</p>}
        {(error || failed) && <div className="err">{error || failed}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} disabled={!all} onCancel={onClose} submit="Save at every store" busyText="Saving…" /></div>
      </form>
    </Modal>
  );
}
