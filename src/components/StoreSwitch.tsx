"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/** The store's name at the top of its page: press it for the franchise's other stores, each opening on the same tab. */
export function StoreSwitch({ stores, current, tab }: { stores: { id: string; name: string }[]; current: string; tab: string }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("pointerdown", away); addEventListener("keydown", key);
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", key); };
  }, [open]);
  const name = stores.find((s) => s.id === current)?.name ?? "";
  const t = term.trim().toLowerCase();
  const shown = stores.filter((s) => s.name.toLowerCase().includes(t));
  return (
    <span className="swap" ref={ref}>
      <button type="button" className="swap-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`${name}: switch store`} onClick={() => { setOpen((o) => !o); setTerm(""); }}>
        {name}
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <span className="biz-menu" role="menu">
          {stores.length > 8 && <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Find a store" aria-label="Find a store" autoFocus />}
          <span className="biz-list">
            {shown.map((s) => (
              <Link key={s.id} role="menuitemradio" aria-checked={s.id === current} href={`/admin/locations/${s.id}${tab}`} onClick={() => setOpen(false)}>
                <span>{s.name}</span>{s.id === current && <i aria-hidden>✓</i>}
              </Link>
            ))}
            {shown.length === 0 && <span className="muted small biz-none">No store matches.</span>}
          </span>
        </span>
      )}
    </span>
  );
}
