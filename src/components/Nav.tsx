"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const icons = {
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  store: <path d="M4 9V4h16v5M4 9l-1 4h18l-1-4M4 9h16M5 13v7h14v-7M10 20v-4h4v4" />,
  menu: <path d="M5 4h14v16H5zM8.5 9h7M8.5 12.5h7M8.5 16h4" />,
  franchise: <path d="M3 21V8l6-4v17M9 21V11l6-3v13M15 21h6V12l-6-1M6 11v.01M6 15v.01M12 14v.01M12 17v.01M18 15v.01M18 18v.01" />,
};

export interface NavItem { href: string; label: string; icon: keyof typeof icons; match?: string }

export function Nav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <nav className="nav-list">
      {items.map((i) => {
        const base = i.match ?? i.href;
        const active = base === "/admin" ? path === "/admin" : path === base || path.startsWith(base + "/");
        return (
          <Link key={i.href + i.label} href={i.href} className={`nav${active ? " active" : ""}`} aria-current={active ? "page" : undefined}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{icons[i.icon]}</svg>
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
