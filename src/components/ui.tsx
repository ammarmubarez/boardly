"use client";
/**
 * Square-style primitives shared by the admin pages: dialogs, boxed "floating label" fields and overflow menus.
 * Reference: Square Dashboard dialogs (X close top-left, title, footer with Cancel + black Save) and the
 * bordered inputs with the label inside the box.
 */
import { cloneElement, isValidElement, useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * Closes a dialog when the dark area around it is pressed. The press has to start and end there: selecting text out of a
 * field doesn't close it, and a finger's tap can't also land on what was underneath. (iPads send no mouse events for it.)
 */
export function useOutsideTap(onClose: () => void) {
  const began = useRef(false);
  return {
    onPointerDown: (e: React.PointerEvent) => { began.current = e.target === e.currentTarget; },
    onClick: (e: React.MouseEvent) => { if (began.current && e.target === e.currentTarget) onClose(); began.current = false; },
  };
}

/** open dialogs, the last one on top: Escape closes only that one */
const stack: object[] = [];

export function Modal({ open, onClose, title, children, footer, width = 520 }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; width?: number;
}) {
  const closing = useRef(onClose);
  useEffect(() => { closing.current = onClose; });
  useEffect(() => {
    if (!open) return;
    const me = {};
    stack.push(me);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && stack[stack.length - 1] === me) closing.current(); };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { stack.splice(stack.indexOf(me), 1); window.removeEventListener("keydown", onKey); if (!stack.length) document.body.style.overflow = ""; };
  }, [open]);
  const outside = useOutsideTap(onClose);
  if (!open) return null;
  return (
    <div className="scrim" {...outside}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} style={{ width }}>
        <div className="dialog-top">
          <button type="button" className="x" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
          <h2>{title}</h2>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Bordered box with the label inside (Square's input style). Wrap one input / select. */
export function Field({ label, children, hint, className = "" }: { label: string; children: ReactNode; hint?: string; className?: string }) {
  const id = useId();
  return (
    <div className={`fld-wrap ${className}`}>
      <label className="fld" htmlFor={id}>
        <span>{label}</span>
        <FieldSlot id={id}>{children}</FieldSlot>
      </label>
      {hint && <div className="fld-hint">{hint}</div>}
    </div>
  );
}
function FieldSlot({ id, children }: { id: string; children: ReactNode }) {
  // give the single child the generated id so clicking the label focuses it
  if (isValidElement<{ id?: string }>(children)) return cloneElement(children, { id: children.props.id ?? id });
  return <>{children}</>;
}

export interface MenuItem { label: string; onClick: () => void; danger?: boolean; disabled?: boolean }

/** "···" overflow button with a dropdown. */
export function Kebab({ items, label = "More actions" }: { items: MenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", close); window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div className="kebab" ref={ref}>
      <button type="button" className="icon" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
      </button>
      {open && (
        <div className="menu" role="menu">
          {items.map((it) => (
            <button type="button" key={it.label} role="menuitem" className={it.danger ? "danger" : ""} disabled={it.disabled}
              onClick={() => { setOpen(false); it.onClick(); }}>{it.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Square's "Actions ▾" secondary button with a dropdown. */
export function ActionsMenu({ items, label = "Actions" }: { items: MenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);
  return (
    <div className="kebab" ref={ref}>
      <button type="button" className="secondary" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {label} <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="menu" role="menu">
          {items.map((it) => (
            <button type="button" key={it.label} role="menuitem" className={it.danger ? "danger" : ""} disabled={it.disabled}
              onClick={() => { setOpen(false); it.onClick(); }}>{it.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A filter as a pill, like Square's: its name in grey and what's picked in bold. Pressing it opens the list. */
export function FilterPill({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <span className={`fpill${value ? " on" : ""}`}>
      <span aria-hidden>{label} <b>{options.find((o) => o.value === value)?.label ?? options[0]?.label}</b></span>
      <select value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
    </span>
  );
}

export function SearchBox({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return (
    <label className="search">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} />
    </label>
  );
}
