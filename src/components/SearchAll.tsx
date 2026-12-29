"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client";
import { fit, fold } from "@/lib/match";
import type { Hit, HitGroup } from "@/lib/search";
import { useOutsideTap } from "./ui";

type Row = { key: string; title: string; sub: string; href: string; kind: Hit["kind"] | "page"; hit?: Hit };
const HEAD = { page: "Pages", franchise: "Franchises", store: "Stores", tv: "TVs", menu: "Menus", item: "Menu items" };
const ICON = {
  page: <path d="M5 12h13M12 6l6 6-6 6" />,
  franchise: <path d="M3 21V8l6-4v17M9 21V11l6-3v13M15 21h6V12l-6-1" />,
  store: <path d="M4 9V4h16v5M3 9l1.5 4h15L21 9M4 9h16M5 13v7h14v-7M10 20v-4h4v4" />,
  tv: <path d="M3 5h18v12H3zM8 21h8M12 17v4" />,
  menu: <path d="M5 3h14v18H5zM8.5 8h7M8.5 12h7M8.5 16h4" />,
  item: <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM7.5 7.5h.01" />,
};
const glass = <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>;
const Svg = ({ children, size = 18 }: { children: React.ReactNode; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
);

/** Search, first in the sidebar as on Square: straight to any page, store, TV, menu or item. Ctrl K (⌘K) opens it too. */
export function SearchAll({ pages, me }: { pages: { label: string; href: string }[]; me: string }) {
  const [open, setOpen] = useState(false);
  const [mac, setMac] = useState(false);
  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform));
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      // not over a dialog someone is filling in
      if (!document.querySelector(".scrim")) setOpen(true);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" className="nav find-btn" onClick={() => setOpen(true)} aria-label="Search" aria-haspopup="dialog">
        <Svg>{glass}</Svg><span>Search</span><kbd aria-hidden>{mac ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      {open && <Finder pages={pages} me={me} onClose={close} />}
    </>
  );
}

function Finder({ pages, me, onClose }: { pages: { label: string; href: string }[]; me: string; onClose: () => void }) {
  const path = usePathname();
  const router = useRouter();
  const id = useId();
  const [term, setTerm] = useState("");
  const [got, setGot] = useState<{ for: string; groups: HitGroup[] }>({ for: "", groups: [] });
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(0);
  /** an item several stores sell was picked: which store? */
  const [which, setWhich] = useState<Hit | null>(null);
  const [recent, setRecent] = useState<Row[]>([]);
  const list = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const outside = useOutsideTap(onClose);
  const memory = `boardly.recent.${me}`;
  useEffect(() => { try { setRecent(JSON.parse(localStorage.getItem(memory) || "[]").slice(0, 5)); } catch { /* none */ } }, [memory]);
  useEffect(() => { document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = ""; }; }, []);

  const typed = which ? "" : term.trim();
  useEffect(() => {
    if (!fold(typed)) return;
    let gone = false;
    const t = setTimeout(() => {
      api<{ groups: HitGroup[] }>("GET", `/api/search?q=${encodeURIComponent(typed)}`)
        .then((r) => { if (!gone) { setGot({ for: typed, groups: r.groups }); setFailed(false); } }, () => { if (!gone) setFailed(true); });
    }, 120);
    return () => { gone = true; clearTimeout(t); };
  }, [typed]);

  const here = path.match(/^\/admin\/locations\/([0-9a-f-]{36})/)?.[1];
  const row = (h: Hit): Row => ({ key: `${h.kind}:${h.id}`, title: h.title, sub: h.sub, kind: h.kind, hit: h,
    href: h.kind === "menu" && h.href.startsWith("/editor/") ? `${h.href}?from=${encodeURIComponent(path)}` : h.href });
  const page = (p: { label: string; href: string }): Row => ({ key: `page:${p.href}`, title: p.label, sub: "", href: p.href, kind: "page" });
  let sections: { head: string; note?: string; rows: Row[] }[];
  if (which) {
    // the store being looked at first
    const stores = which.stores!.filter((s) => fit(term, s.name)).sort((a, b) => Number(b.id === here) - Number(a.id === here));
    sections = [{ head: `${which.title}: at which store?`, rows: stores.map((s) => ({ key: s.id, kind: "store" as const, title: s.name, sub: s.id === here ? "The store you're in" : "",
      href: `/admin/locations/${s.id}/prices?q=${encodeURIComponent(which.title)}` })) }];
  } else if (!fold(typed)) {
    sections = [{ head: "Recent", rows: recent.map((r) => ({ ...r, key: `r:${r.key}` })) }, { head: "Pages", rows: pages.map(page) }];
  } else {
    const p = pages.filter((x) => fit(typed, x.label) > 1).map(page);
    sections = [...got.groups.map((g) => ({ head: HEAD[g.kind], note: g.total > g.hits.length ? `${g.hits.length} of ${g.total}: type more to narrow it` : undefined, rows: g.hits.map(row) })), { head: "Pages", rows: p }];
  }
  sections = sections.filter((s) => s.rows.length);
  const rows = sections.flatMap((s) => s.rows);
  const on = Math.min(at, rows.length - 1);
  const waiting = !which && !!fold(typed) && got.for !== typed && !failed;
  useEffect(() => { setAt(0); }, [term, which, got]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [on, rows.length]);

  const pick = (r: Row, e?: React.MouseEvent) => {
    if (r.hit?.stores) { e?.preventDefault(); setWhich(r.hit); setTerm(""); input.current?.focus(); return; }
    const keep: Row = which ? { key: `item:${which.id}:${r.key}`, title: which.title, sub: r.title, href: r.href, kind: "item" } : { ...r, key: r.key.replace(/^r:/, ""), hit: undefined };
    if (keep.kind !== "page") { try { localStorage.setItem(memory, JSON.stringify([keep, ...recent.filter((x) => x.key !== keep.key)].slice(0, 5))); } catch { /* private window */ } }
    if (!e || !(e.metaKey || e.ctrlKey)) onClose();
  };
  const back = () => { setWhich(null); setTerm(which?.title ?? ""); input.current?.focus(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (rows.length) setAt((on + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length); }
    // pressed as a link, so a page with changes that aren't saved asks first
    else if (e.key === "Enter") { e.preventDefault(); if (!waiting) list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.click(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (which) back(); else onClose(); }
    else if (e.key === "Backspace" && which && !term) { e.preventDefault(); back(); }
    else if (e.key === "Tab") e.preventDefault();
  };
  let i = -1;
  // on the page itself: inside the sidebar, the page's own filters and menus would show on top of it
  return createPortal(
    <div className="scrim find" {...outside}>
      <div className="dialog finder" role="dialog" aria-modal="true" aria-label="Search" onKeyDown={onKey}>
        <div className="find-top">
          {which ? <button type="button" className="find-back" onClick={back} aria-label="Back to the results"><Svg><path d="M19 12H5M11 6l-6 6 6 6" /></Svg></button> : <Svg size={20}>{glass}</Svg>}
          <input ref={input} value={term} onChange={(e) => setTerm(e.target.value)} autoFocus autoComplete="off" spellCheck={false} enterKeyHint="go"
            placeholder={which ? "Search these stores" : "Search stores, TVs, menus and items"} role="combobox" aria-expanded aria-controls={`${id}-list`} aria-label="Search"
            aria-activedescendant={rows.length ? `${id}-${on}` : undefined} />
          <button type="button" className="find-close" onClick={onClose}>Close</button>
        </div>
        <div className={`find-list${waiting ? " wait" : ""}`} aria-busy={waiting} id={`${id}-list`} role="listbox" aria-label="Results" ref={list}>
          {sections.map((s) => (
            <div key={s.head} role="group" aria-label={s.head}>
              <div className="find-head"><span>{s.head}</span>{s.note && <small>{s.note}</small>}</div>
              {s.rows.map((r) => {
                i++;
                const k = i;
                return (
                  <Link key={r.key} id={`${id}-${k}`} role="option" aria-selected={k === on} className="find-row" href={r.href} prefetch={false} tabIndex={-1}
                    onPointerMove={() => setAt(k)} onClick={(e) => { pick(r, e); if (r.href.split("?")[0] === path && !r.hit?.stores) router.refresh(); }}>
                    <Svg>{ICON[r.kind]}</Svg>
                    <span><b>{r.title}</b>{r.sub && <small>{r.sub}</small>}</span>
                    {r.hit?.stores && <Svg size={16}><path d="m9 5 7 7-7 7" /></Svg>}
                  </Link>
                );
              })}
            </div>
          ))}
          {rows.length === 0 && <p className="find-none" role="status">{failed ? "Search isn't answering. Check the connection and try again." : waiting ? "Searching…" : `Nothing matches “${term.trim()}”.`}</p>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
