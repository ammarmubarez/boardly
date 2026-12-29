"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { OrgRef } from "@/lib/current-org";
import { pickOrg, pickedOrg } from "@/lib/pick-org";
import { CreateOrgDialog } from "./forms";


/** On a franchise's or store's own page: the sidebar follows to that franchise, however the page was reached. */
export function InOrg({ id }: { id: string }) {
  const router = useRouter();
  useEffect(() => {
    if (pickedOrg(id)) return;
    pickOrg(id);
    router.refresh();
  }, [id, router]);
  return null;
}

/**
 * The top of the sidebar, where Square shows the business: whose dashboard this is. A platform admin switches
 * franchise here; for everyone else it's just the name.
 */
export function OrgSwitch({ name, sub, orgs, current }: { name: string; sub: string; orgs?: OrgRef[]; current?: string }) {
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [creating, setCreating] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { setOpen(false); setTerm(""); }, [path]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("pointerdown", away); addEventListener("keydown", key);
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", key); };
  }, [open]);
  const face = (<>
    <span className="mark" aria-hidden>{(name.match(/[\p{L}\p{N}]/u)?.[0] ?? "B").toUpperCase()}</span>
    <span className="biz-text"><b>{name}</b><span>{sub}</span></span>
  </>);
  if (!orgs) return <div className="biz"><Link href="/admin" className="biz-btn">{face}</Link></div>;
  const t = term.trim().toLowerCase();
  const shown = orgs.filter((o) => !t || o.name.toLowerCase().includes(t)).slice(0, 50);
  return (
    <div className="biz" ref={ref}>
      <button type="button" className={`biz-btn${open ? " on" : ""}`} aria-haspopup="menu" aria-expanded={open} aria-label={`${name}: switch franchise`} onClick={() => setOpen((o) => !o)}>
        {face}
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m8 9 4-4 4 4M8 15l4 4 4-4" /></svg>
      </button>
      {open && (
        <div className="biz-menu" role="menu">
          {orgs.length > 8 && <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search franchises" aria-label="Search franchises" autoFocus />}
          <div className="biz-list">
            {shown.map((o) => (
              <button key={o.id} type="button" role="menuitemradio" aria-checked={o.id === current} onClick={() => { pickOrg(o.id); setOpen(false); router.push("/admin"); router.refresh(); }}>
                <span>{o.name}</span>{o.id === current && <i aria-hidden>✓</i>}
              </button>
            ))}
            {shown.length === 0 && <p className="muted small">No franchise matches.</p>}
          </div>
          <div className="acct-sep" />
          <Link role="menuitem" href="/admin/franchises">All franchises</Link>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); setCreating(true); }}>Create franchise</button>
        </div>
      )}
      {creating && <CreateOrgDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
