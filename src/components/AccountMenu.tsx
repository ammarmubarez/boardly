"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/client";
import { InstallApp } from "@/components/InstallApp";
import { isAppleTouch, isInstalled } from "@/lib/app";
import { applyTheme, type ThemeChoice } from "@/lib/theme";

export const THEME_LABEL: Record<ThemeChoice, string> = { light: "Light", dark: "Dark", system: "Auto" };

/** Light / Dark / Auto, saved to the login and applied at once. */
export function ThemeSwitch({ value, onChange }: { value: ThemeChoice; onChange: (t: ThemeChoice) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label="Appearance">
      {(["light", "dark", "system"] as ThemeChoice[]).map((t) => (
        <button key={t} type="button" role="radio" aria-checked={value === t} className={value === t ? "on" : ""}
          onClick={() => onChange(t)}>{THEME_LABEL[t]}</button>
      ))}
    </div>
  );
}

export function useTheme(initial: ThemeChoice) {
  const [theme, setTheme] = useState(initial);
  const choose = (t: ThemeChoice) => {
    setTheme(t); applyTheme(t);
    api("PATCH", "/api/account", { theme: t }).catch(() => {});
  };
  return [theme, choose] as const;
}

/**
 * The signed-in person at the bottom-left of the sidebar (like Square). Opens upward: profile & settings,
 * light / dark, the TV player and sign out.
 */
export function AccountMenu({ avatar, name, sub, email, theme: initialTheme }: {
  avatar: ReactNode; name: string; sub: string; email: string; theme: ThemeChoice;
}) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useTheme(initialTheme);
  const ref = useRef<HTMLDivElement>(null);
  const path = usePathname();
  // on an iPad or iPhone in Safari: how to make it an app
  const [canInstall, setCanInstall] = useState(false);
  const [install, setInstall] = useState(false);
  useEffect(() => setCanInstall(isAppleTouch() && !isInstalled()), []);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", close); window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", key); };
  }, [open]);

  return (
    <div className="acct" ref={ref}>
      <InstallApp open={install} onClose={() => setInstall(false)} />
      {open && (
        <div className="acct-menu" role="menu">
          <div className="acct-menu-head">
            {avatar}
            <div className="acct-text"><b>{name}</b><span>{email}</span></div>
          </div>
          <Link role="menuitem" className="acct-item" href="/admin/settings">
            <Icon d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
            Profile &amp; settings
          </Link>
          <div className="acct-item static">
            <Icon d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
            Appearance
          </div>
          <div className="acct-theme"><ThemeSwitch value={theme} onChange={setTheme} /></div>
          <a role="menuitem" className="acct-item" href="/player" target="_blank" rel="noreferrer">
            <Icon d="M3 5h18v12H3zM8 21h8" />
            Open TV player
          </a>
          {canInstall && (
            <button type="button" role="menuitem" className="acct-item" onClick={() => { setOpen(false); setInstall(true); }}>
              <Icon d="M5 3h14a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM12 8v8M8 12h8" />
              Add to Home Screen
            </button>
          )}
          <div className="acct-sep" />
          <button type="button" role="menuitem" className="acct-item" onClick={async () => { await api("POST", "/api/auth/logout"); window.location.href = "/login"; }}>
            <Icon d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
            Sign out
          </button>
        </div>
      )}
      <button type="button" className={`acct-btn${open || path === "/admin/settings" ? " on" : ""}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {avatar}
        <span className="acct-text"><b>{name}</b><span>{sub}</span></span>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m7 15 5 5 5-5M7 9l5-5 5 5" /></svg>
      </button>
    </div>
  );
}

function Icon({ d }: { d: string }) {
  return <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
}
