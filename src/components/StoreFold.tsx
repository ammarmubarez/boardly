"use client";
import { useState, type ReactNode } from "react";

/** store rows shown before "Show all" */
const ROWS = 12;

/** One line per store, opening to what that store has: Menus and Files stay short however many stores there are. */
export function StoreFolds({ rows }: { rows: { id: string; name: string; note: string; pics: ReactNode[]; children: () => ReactNode }[] }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <div className="sfolds">{(all ? rows : rows.slice(0, ROWS)).map((r) => <Row key={r.id} {...r} start={rows.length === 1} />)}</div>
      {!all && rows.length > ROWS && <button type="button" className="secondary more" onClick={() => setAll(true)}>Show all {rows.length} stores</button>}
    </>
  );
}

function Row({ name, note, pics, start, children }: { name: string; note: string; pics: ReactNode[]; start: boolean; children: () => ReactNode }) {
  const [open, setOpen] = useState(start);
  return (
    <div className={`sfold${open ? " open" : ""}`}>
      <button type="button" className="sfold-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="sfold-text"><b>{name}</b><span>{note}</span></span>
        <span className="sfold-pics" aria-hidden>{pics.slice(0, 3).map((p, i) => <span key={i}>{p}</span>)}</span>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 6 6 6-6 6" /></svg>
      </button>
      {open && <div className="sfold-in">{children()}</div>}
    </div>
  );
}
