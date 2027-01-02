"use client";
import { useRef, useState } from "react";
import { TIMEZONES } from "@/lib/stores";
import { MAX_STORES, MAX_TVS, blankRow, isBlank, readStoreList, splitAddress, storeNames, zoneOf, type StoreRow } from "@/lib/store-list";

const COLS = ["name", "address", "timezone", "tvs"] as const;
const EXAMPLE = "Mokafé Astoria – 25-77 Steinway St, Astoria, NY 11103\nMokafé Brooklyn – 180 Bedford Ave, Brooklyn, NY 11249\n48 Main St, Paterson, NJ 07505";

/**
 * Stores as rows to type in, with a blank one always waiting at the end. Enter goes to the next row. A list pasted
 * into any box, or with "Paste a list", fills a row per store. A name left out comes from the address.
 */
export function StoreListFields({ rows, onChange, prefix, zone, tvs = true, taken = [], autoFocus }: {
  rows: StoreRow[]; onChange: (rows: StoreRow[]) => void;
  /** what names made from an address start with */ prefix: string;
  /** the time zone when the address doesn't say */ zone: string;
  /** ask for each store's number of TVs (they come from the other store when it's copied) */ tvs?: boolean;
  /** stores the franchise has, to point out a name used twice */ taken?: string[];
  autoFocus?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pasting, setPasting] = useState<string | null>(null);
  const names = storeNames(rows, prefix);
  const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const used = new Set(taken.map(key)), twice = new Set(names.map(key).filter((n, i, all) => n && all.indexOf(n) !== i));

  /** the rows, with one blank row at the end and no more */
  const put = (next: StoreRow[]) => {
    let n = next.length;
    while (n > 0 && isBlank(next[n - 1])) n--;
    const last = next[n] ?? blankRow();
    onChange(n < MAX_STORES ? [...next.slice(0, n), last] : next.slice(0, n));
  };
  const edit = (i: number, v: Partial<StoreRow>) => put(rows.map((r, j) => (j === i ? { ...r, ...v } : r)));
  const fill = (i: number, list: StoreRow[]) => {
    const here = isBlank(rows[i] ?? blankRow()) ? 0 : 1; // into this row if it's empty, or after it
    put([...rows.slice(0, i + here), ...list, ...rows.slice(i + 1)].slice(0, MAX_STORES));
  };
  const focus = (i: number, col: string) => setTimeout(() => box.current?.querySelector<HTMLElement>(`[data-cell="${i}-${col}"]`)?.focus(), 0);
  const cell = (i: number, col: (typeof COLS)[number]) => ({
    "data-cell": `${i}-${col}`,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
      e.preventDefault();
      if (i + 1 < rows.length) focus(i + 1, col === "address" ? "address" : "name");
    },
    onPaste: (e: React.ClipboardEvent) => {
      const text = e.clipboardData.getData("text");
      if (!/\r?\n\s*\S/.test(text.trim())) return; // one line goes in as it is
      const list = readStoreList(text);
      if (list.length) { e.preventDefault(); fill(i, list); }
    },
  });
  const found = pasting ? readStoreList(pasting) : [];

  return (
    <div className={`store-list${tvs ? "" : " no-tvs"}`} ref={box}>
      <div className="sl-head" aria-hidden><span>Store name</span><span>Address</span><span>Time zone</span>{tvs && <span>TVs</span>}<span /></div>
      {rows.map((r, i) => {
        const a = splitAddress(r.address), blank = isBlank(r), nth = `Store ${i + 1}`, auto = zoneOf(a.state) ?? zone;
        const tz = r.timezone || auto, name = key(names[i]);
        const note = !blank && !name ? "Give this store a name" : name && used.has(name) ? "You already have a store with this name" : name && twice.has(name) ? "Two stores here have this name" : "";
        return (
          <div className={`sl-row${blank ? " blank" : ""}`} key={i}>
            <input {...cell(i, "name")} aria-label={`${nth} name`} value={r.name} maxLength={200} autoFocus={autoFocus && i === 0} autoComplete="off"
              placeholder={names[i] || (i === rows.length - 1 && i > 0 ? "Next store" : "Store name")} onChange={(e) => edit(i, { name: e.target.value })} />
            <input {...cell(i, "address")} aria-label={`${nth} address`} value={r.address} maxLength={400} autoComplete="off"
              placeholder="Street, city, state and ZIP" onChange={(e) => edit(i, { address: e.target.value })} />
            <select {...cell(i, "timezone")} aria-label={`${nth} time zone`} value={tz} onChange={(e) => edit(i, { timezone: e.target.value })}>
              {!TIMEZONES.some(([v]) => v === tz) && <option value={tz}>{tz}</option>}
              {TIMEZONES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            {tvs && <label className="sl-tvs"><span aria-hidden>TVs</span><input {...cell(i, "tvs")} aria-label={`${nth} number of TVs`} type="number" inputMode="numeric" min={0} max={MAX_TVS} value={r.tvs} placeholder="0" onChange={(e) => edit(i, { tvs: e.target.value })} /></label>}
            <button type="button" className="icon" aria-label={`Remove ${names[i] || nth}`} disabled={blank} onClick={() => put(rows.filter((_, j) => j !== i))}>
              <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
            {(note || r.phone) && <div className="sl-note">{note}{r.phone && <span className="muted">{note && " · "}Phone {r.phone}</span>}</div>}
          </div>
        );
      })}
      {pasting === null ? <button type="button" className="link" onClick={() => setPasting("")}>Paste a list instead</button> : (
        <div className="sl-paste">
          <textarea autoFocus rows={5} aria-label="List of stores" value={pasting} placeholder={EXAMPLE} onChange={(e) => setPasting(e.target.value)} />
          <div className="sl-paste-foot">
            <span className="muted small">From an email, a website or your notes: one store per line.</span>
            <button type="button" className="secondary sm" onClick={() => setPasting(null)}>Cancel</button>
            <button type="button" className="secondary sm" disabled={!found.length} onClick={() => { fill(rows.length - 1, found); setPasting(null); }}>
              {found.length ? `Fill in ${found.length} store${found.length === 1 ? "" : "s"}` : "Fill in"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
