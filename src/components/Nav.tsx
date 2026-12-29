"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const icons = {
  home: <path d="M3 11 12 3l9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  store: <path d="M4 9V4h16v5M3 9l1.5 4h15L21 9M4 9h16M5 13v7h14v-7M10 20v-4h4v4" />,
  menu: <path d="M5 3h14v18H5zM8.5 8h7M8.5 12h7M8.5 16h4" />,
  tag: <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM7.5 7.5h.01" />,
  spark: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.7 2.3L22 18l-2.3.7L19 21l-.7-2.3L16 18l2.3-.7z" />,
  team: <path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.15a3.5 3.5 0 0 1 0 6.7" />,
  franchise: <path d="M3 21V8l6-4v17M9 21V11l6-3v13M15 21h6V12l-6-1" />,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  tv: <path d="M3 5h18v12H3zM8 21h8M12 17v4" />,
  history: <path d="M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5M12 7v5l3 2" />,
  gear: <path d="M4 7h9M19 7h1M4 17h1M11 17h9M16 4.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5M8 14.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5" />,
  remote: <path d="M8 2.500h8v19H8zM12 6.500h.01M10.500 11h3M10.500 14h3M10.500 17h3" />,
  file: <path d="M4 5h16v14H4zM4 15l4.5-4.5 4 4L15 12l5 5M15.5 9h.01" />,
};

export interface NavItem {
  href: string; label: string; icon: keyof typeof icons; match?: string;
  /** other sections that light this item when nothing more specific does */
  also?: string[];
}

/** The sidebar's pages, in groups. */
export function Nav({ groups }: { groups: { label?: string; items: NavItem[] }[] }) {
  const items = groups.flatMap((g) => g.items);
  const path = usePathname();
  const under = (base: string) => (base === "/admin" ? path === "/admin" : path === base || path.startsWith(base + "/"));
  const hits = (i: NavItem) => under(i.match ?? i.href);
  // the most specific address wins, an item's own or one it claims (Settings, for the pages reached from it)
  const best = (i: NavItem) => Math.max(hits(i) ? (i.match ?? i.href).length : 0, ...(i.also ?? []).filter(under).map((a) => a.length));
  const current = items.filter((i) => best(i) > 0).sort((a, b) => best(b) - best(a))[0];
  // phones: the pages sit behind a menu button at the top, which shows the page you're on
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [open]);
  return (<>
    <button type="button" className="nav-toggle" aria-expanded={open} aria-controls="nav-list" onClick={() => setOpen((o) => !o)}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
        {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
      </svg>
      <span>{current?.label ?? "Menu"}</span>
    </button>
    <nav id="nav-list" className={`nav-list${open ? " open" : ""}`}>
      {groups.map((g, k) => (
        <div key={g.label ?? k} className="nav-group">
          {g.label && <div className="nav-label">{g.label}</div>}
          {g.items.map((i) => {
            const active = i === current;
            return (
              <Link key={i.href + i.label} href={i.href} onClick={() => setOpen(false)} className={`nav${active ? " active" : ""}`} aria-current={active ? "page" : undefined}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{icons[i.icon]}</svg>
                {i.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  </>);
}
