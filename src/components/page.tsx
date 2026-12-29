/** Server-safe layout bits: page header with one primary action, section headers, stat tiles, empty states. */
import Link from "next/link";
import type { ReactNode } from "react";

export interface Up { href: string; label: string }

/** A page's top: its name, its buttons, and on a page inside another a Back button to that one (`above`: the one over it, as a link). */
export function PageHead({ title, sub, actions, back, above }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; back?: Up; above?: Up }) {
  return (
    <>
      {back && (
        <nav className="back-row" aria-label="Back">
          <Link className="btn secondary back-btn" href={back.href}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
            <span>{back.label}</span>
          </Link>
          {above && <Link className="back-above" href={above.href}>{above.label}</Link>}
        </nav>
      )}
      <div className="page-head">
        <div className="page-title"><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
        {actions && <div className="page-actions">{actions}</div>}
      </div>
    </>
  );
}

export function Section({ title, sub, aside, children, className = "", id }: { title: ReactNode; sub?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`sec ${className}`}>
      <div className="sec-head">
        <div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
        {aside && <div className="sec-aside">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

export function Tiles({ children }: { children: ReactNode }) { return <div className="tiles">{children}</div>; }
export function Tile({ label, value, tone, href, note }: { label: string; value: ReactNode; tone?: "ok" | "bad"; href?: string; note?: string }) {
  const inner = <><span>{label}</span><b className={tone}>{value}</b>{note && <small>{note}</small>}</>;
  return href ? <Link className="tile tile-link" href={href}>{inner}</Link> : <div className="tile">{inner}</div>;
}

export function Empty({ title, text, action, icon = "screen" }: { title: string; text?: string; action?: ReactNode; icon?: "screen" | "store" | "menu" | "org" }) {
  const d = {
    screen: "M3 5h18v12H3zM8 21h8M12 17v4",
    store: "M4 9V4h16v5M3 9l1.5 4h15L21 9M4 9h16M5 13v7h14v-7M10 20v-4h4v4",
    menu: "M5 3h14v18H5zM8.5 8h7M8.5 12h7M8.5 16h4",
    org: "M3 21V8l6-4v17M9 21V11l6-3v13M15 21h6V12l-6-1",
  }[icon];
  return (
    <div className="empty">
      <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
      <b>{title}</b>
      {text && <p>{text}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function StatusPill({ tone, children }: { tone: "on" | "off" | "wait" | "none"; children: ReactNode }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

/** Square's settings: a card of rows, each a name, what it's set to, and what to press. */
export function SetCard({ title, sub, children, id }: { title: string; sub?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className="set-card" id={id}>
      <h2 className="set-title">{title}</h2>
      {sub && <p className="muted small">{sub}</p>}
      {children}
    </section>
  );
}
export function SetRow({ label, children, action }: { label: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="set-row"><div><b>{label}</b><div className="set-val">{children}</div></div>{action}</div>;
}
/** A settings row that opens its own page. */
export function SetLink({ label, children, href }: { label: string; children?: ReactNode; href: string }) {
  return (
    <Link className="set-row set-link" href={href}><div><b>{label}</b><div className="set-val">{children}</div></div>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 6 6 6-6 6" /></svg></Link>
  );
}
