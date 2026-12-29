"use client";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { cashCents, MAX_CARD_FEE, SYNC_CHOICES } from "@/lib/prices";
import { Field, Kebab, Modal } from "./ui";
import { find as matching, fold } from "@/lib/match";

/** Connect a Square account: sign in with Square, or paste an access token from the seller's own Square app. */
export function ConnectSquare({ orgId, oauth, another, storeId }: { orgId: string; oauth: boolean; another?: boolean; storeId?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");
  const [sandbox, setSandbox] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try { await api("POST", `/api/orgs/${orgId}/pos`, { accessToken: token, sandbox, ...(storeId ? { storeId } : {}) }); setOpen(false); setToken(""); router.refresh(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="pos-connect">
      {oauth && <a className={`btn ${another ? "secondary" : "primary"}`} href={`/api/pos/square/connect?org=${orgId}${storeId ? `&store=${storeId}` : ""}`}>{another ? "Connect another Square account" : "Connect Square"}</a>}
      <button type="button" className={oauth ? "link" : another ? "secondary" : "primary"} onClick={() => { setErr(""); setOpen(true); }}>
        {oauth ? "Use an access token instead" : another ? "Connect another Square account" : "Connect Square with an access token"}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Connect Square with an access token">
        <form onSubmit={save}>
          <p className="dialog-lead">In the Square Developer dashboard, open your application → <b>Credentials</b> and copy the <b>access token</b>.
            Boardly only reads your items, prices and locations, and keeps the token encrypted.</p>
          <Field label="Access token"><input value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} placeholder="EAAA…" autoFocus /></Field>
          <label className="check"><input type="checkbox" checked={sandbox} onChange={(e) => setSandbox(e.target.checked)} /> It&apos;s a Sandbox (test) token</label>
          {err && <div className="err">{err}</div>}
          <div className="dialog-foot inner">
            <span className="sp" />
            <button type="button" className="secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={busy || !token.trim()}>{busy ? "Connecting…" : "Connect"}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

const REGION_OPTIONS: [string, string][] = [["na", "United States and Canada"], ["eu", "Europe"], ["la", "Latin America"], ["sandbox", "Sandbox (test)"]];

/**
 * Connect a store's Clover account: its merchant ID and an API token made in the Clover web dashboard. One Clover
 * merchant is one store, so it asks which store it is.
 */
export function ConnectClover({ orgId, stores, another, storeId }: { orgId: string; stores: { id: string; name: string; linked: boolean }[]; another?: boolean;
  /** connecting from a store's page: it's that store's account */
  storeId?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [merchant, setMerchant] = useState("");
  const [token, setToken] = useState("");
  const [region, setRegion] = useState("na");
  const free = stores.filter((s) => !s.linked);
  const [store, setStore] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  function start() {
    setErr(""); setMerchant(""); setToken("");
    setStore(storeId ?? (free.length === 1 ? free[0].id : stores.length === 1 ? stores[0].id : ""));
    setOpen(true);
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      await api("POST", `/api/orgs/${orgId}/pos`, { provider: "clover", merchantId: merchant, accessToken: token, region, storeId: store || null });
      setOpen(false); router.refresh();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="pos-connect">
      <button type="button" className={another ? "secondary" : "primary"} onClick={start}>{another ? "Connect another Clover account" : "Connect Clover"}</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Connect Clover" width={560}>
        <form onSubmit={save}>
          <ol className="dialog-lead pos-how">
            <li>Sign in to your Clover web dashboard (clover.com) as the owner.</li>
            <li>Go to <b>Account &amp; Setup</b> → <b>API Tokens</b> → <b>Create new token</b>. Name it Boardly and tick <b>Read</b> for
              <b> Merchant</b> and <b>Inventory</b> (nothing else). Copy the token.</li>
            <li>Your <b>merchant ID</b> is in Account &amp; Setup → <b>Merchants</b>, or in the dashboard&apos;s address after <code>/m/</code>.
              You can paste the whole address.</li>
          </ol>
          <Field label="Merchant ID"><input value={merchant} onChange={(e) => setMerchant(e.target.value)} autoComplete="off" spellCheck={false} placeholder="e.g. 9ABCDEF1GHJK2" autoFocus /></Field>
          <Field label="API token"><input value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} placeholder="a long code from Clover" /></Field>
          <div className={storeId ? "" : "fld-row even"}>
            <Field label="Where your Clover account is">
              <select value={region} onChange={(e) => setRegion(e.target.value)}>{REGION_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </Field>
            {!storeId && <Field label="Which store it is">
              <select value={store} onChange={(e) => setStore(e.target.value)}>
                <option value="">{stores.length ? "Match by name" : "No stores yet"}</option>
                {stores.map((s) => <option key={s.id} value={s.id}>{s.name}{s.linked ? " (linked to another account)" : ""}</option>)}
              </select>
            </Field>}
          </div>
          <p className="muted small">Boardly only reads your items and prices, and keeps the token encrypted. It never changes anything in Clover.</p>
          {err && <div className="err">{err}</div>}
          <div className="dialog-foot inner">
            <span className="sp" />
            <button type="button" className="secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={busy || !token.trim() || !merchant.trim()}>{busy ? "Connecting…" : "Connect"}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

/** Sync now, and Disconnect, for one Square or Clover account. */
export function PosAccountActions({ id, name, provider = "Square", store }: { id: string; name: string; provider?: string;
  /** on a store's page: Disconnect is for that store only */
  store?: { id: string; name: string } }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  async function syncNow() {
    setBusy(true); setNote(null);
    try {
      const r = await api<{ changed: unknown[]; error: string | null }>("POST", `/api/pos/${id}/sync`);
      setNote(r.error ? { ok: false, text: r.error } : { ok: true, text: r.changed.length ? `${r.changed.length} price${r.changed.length === 1 ? "" : "s"} changed` : `Everything already matches ${provider}` });
      router.refresh();
    } catch (e: any) { setNote({ ok: false, text: e.message }); } finally { setBusy(false); }
  }
  async function disconnect() {
    if (!confirm(store
      ? `Disconnect ${store.name} from ${provider} (${name})? Its prices on the boards stay as they are, but stop following ${provider}.`
      : `Disconnect ${name}? Prices on the boards stay as they are, but stop following ${provider}.`)) return;
    try { await api("DELETE", `/api/pos/${id}${store ? `?store=${store.id}` : ""}`); router.refresh(); } catch (e: any) { setNote({ ok: false, text: e.message }); }
  }
  return (
    <div className="pos-actions">
      {note && <span className={note.ok ? "muted small" : "bad-text small"}>{note.text}</span>}
      <button type="button" className="secondary sm" onClick={syncNow} disabled={busy}>{busy ? "Syncing…" : "Sync now"}</button>
      <Kebab items={[{ label: "Disconnect", danger: true, onClick: disconnect }]} />
    </div>
  );
}

const dollars = (c: number) => `$${(c / 100).toFixed(2)}`;

/**
 * Cash or card prices on the boards. With a cash discount program, the point of sale keeps the card price (Clover:
 * Fresh Mozz $8.84 for $8.50 cash at 4%), so Boardly takes the surcharge off before it writes prices to the boards.
 * `items` are the point-of-sale prices this store's boards follow, for the example and the check for odd results.
 */
/** How often Boardly checks the point of sale for new prices. */
export function SyncEvery({ id, minutes, provider }: { id: string; minutes: number; provider: string }) {
  const router = useRouter();
  const [value, setValue] = useState(minutes);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  async function change(m: number) {
    const before = value;
    setValue(m); setNote(null);
    try {
      await api("PATCH", `/api/pos/${id}`, { syncMinutes: m });
      setNote({ ok: true, text: "Saved" });
      router.refresh();
    } catch (e: any) { setValue(before); setNote({ ok: false, text: e.message }); }
  }
  return (
    <label className="pos-every">
      <span className="muted small">Check {provider} for changes every</span>
      <select value={value} onChange={(e) => change(Number(e.target.value))} aria-label={`How often Boardly checks ${provider}`}>
        {SYNC_CHOICES.map((m) => <option key={m} value={m}>{m === 1 ? "minute" : `${m} minutes`}</option>)}
      </select>
      {note && <span className={`small ${note.ok ? "muted" : "err-text"}`}>{note.text}</span>}
    </label>
  );
}

export function CashPrices({ id, fee, provider, items, canManage }: { id: string; fee: number; provider: string; items: { label: string; cents: number }[]; canManage: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(fee > 0);
  const [pct, setPct] = useState(fee > 0 ? String(fee) : "4");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const n = Number(pct);
  const valid = !on || (pct.trim() !== "" && Number.isFinite(n) && n > 0 && n <= MAX_CARD_FEE);
  const want = on && valid ? n : 0;
  const cash = (c: number) => cashCents(c, want);
  // an example that comes out round, as most should; the ones that don't may not include the surcharge
  const example = items.find((i) => cash(i.cents) % 5 === 0 && i.cents >= 100) ?? items[0];
  const odd = want > 0 ? items.filter((i) => cash(i.cents) % 5 !== 0) : [];

  if (!canManage) {
    return <p className="muted small">{fee > 0 ? `The TVs show cash prices: Boardly takes the ${fee}% card surcharge off ${provider}'s prices.` : `The TVs show ${provider}'s prices as they are.`} The franchise owner can change this.</p>;
  }
  async function save() {
    setBusy(true); setNote(null);
    try {
      const r = await api<{ changed: number }>("PATCH", `/api/pos/${id}`, { cardFee: want });
      setNote({ ok: true, text: r.changed ? `Saved: ${r.changed} price${r.changed === 1 ? "" : "s"} changed on the TVs` : "Saved: the TVs already show these prices" });
      router.refresh();
    } catch (e: any) { setNote({ ok: false, text: e.message }); } finally { setBusy(false); }
  }
  return (
    <div className="cash">
      <div className="cash-row">
        <div className="seg" role="group" aria-label="Prices on the TVs">
          <button type="button" className={on ? "" : "on"} onClick={() => { setOn(false); setNote(null); }}>{provider}&apos;s prices</button>
          <button type="button" className={on ? "on" : ""} onClick={() => { setOn(true); setNote(null); }}>Cash prices</button>
        </div>
        {on && (
          <label className="cash-fee">
            <span>Card surcharge in {provider}&apos;s prices</span>
            <span className="cash-pct">
              <input type="number" inputMode="decimal" step="0.01" min="0" max={MAX_CARD_FEE} value={pct} onChange={(e) => { setPct(e.target.value); setNote(null); }} aria-label="Card surcharge, percent" />
              <i>%</i>
            </span>
          </label>
        )}
      </div>
      {!valid && <div className="bad-text small">Type a percent from 0.01 to {MAX_CARD_FEE}, like 4.</div>}
      {example && valid && (
        <p className="cash-eg">
          <span className="muted">For example,</span> <b>{example.label}</b>: {dollars(example.cents)} in {provider}
          <span className="cash-arrow" aria-hidden> → </span><b>{dollars(cash(example.cents))}</b> on the TVs
        </p>
      )}
      {odd.length > 0 && valid && (
        <details className="cash-odd">
          <summary>{odd.length} price{odd.length === 1 ? " doesn't" : "s don't"} come out to a round cash price</summary>
          <p className="muted small">Their price in {provider} may not include the {want}% surcharge. Check them in {provider}, or choose
            &ldquo;Don&apos;t sync this price&rdquo; for one under Items and type its price in Boardly.</p>
          <ul>{odd.map((i) => <li key={i.label}>{i.label}: {dollars(i.cents)} → <b>{dollars(cash(i.cents))}</b></li>)}</ul>
        </details>
      )}
      <div className="cash-foot">
        {note && <span className={note.ok ? "muted small" : "bad-text small"} role="status">{note.text}</span>}
        <button type="button" className="primary sm" disabled={busy || !valid || want === fee} onClick={save}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </div>
  );
}

export interface LocOption { conn: string; connName: string; id: string; name: string; address: string }

/** Which Square location (or Clover merchant) a store's prices come from. */
export function StoreLocationSelect({ storeId, storeName, conn, loc, options }: { storeId: string; storeName: string; conn: string | null; loc: string | null; options: LocOption[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const accounts = [...new Map(options.map((o) => [o.conn, o.connName])).entries()];
  async function change(v: string) {
    setBusy(true); setErr("");
    try {
      if (!v) { if (conn) await api("PUT", `/api/pos/${conn}/stores`, { storeId, locationId: null }); }
      else { const [c, l] = v.split("|"); await api("PUT", `/api/pos/${c}/stores`, { storeId, locationId: l }); }
      router.refresh();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  const opts = (c: string) => options.filter((o) => o.conn === c).map((o) => <option key={o.id} value={`${o.conn}|${o.id}`}>{o.name}{o.address ? ` — ${o.address}` : ""}</option>);
  return (
    <div>
      <select aria-label={`${storeName} point-of-sale location`} value={conn && loc ? `${conn}|${loc}` : ""} disabled={busy} onChange={(e) => change(e.target.value)}>
        <option value="">Not linked (prices set in Boardly)</option>
        {accounts.length === 1 ? opts(accounts[0][0]) : accounts.map(([c, n]) => <optgroup key={c} label={n}>{opts(c)}</optgroup>)}
      </select>
      {err && <div className="bad-text small">{err}</div>}
    </div>
  );
}

export interface ItemRow { key: string; category: string; name: string; size: string; price: string; how: "auto" | "picked" | "off" | "suggested" | "none"; variation: string | null;
  /** the price it shows once it follows that item */
  next?: string }
export interface VariationOption { id: string; label: string }

/** Every price on the boards and the point-of-sale item it follows, with a filter for the ones not linked yet. */
export function PosItems({ conn, rows, options, provider = "Square", surcharge = 0, settings }: { conn: string; rows: ItemRow[]; options: VariationOption[]; provider?: string;
  /** the percent the suggested items cost more than the boards, when most do: a card surcharge */
  surcharge?: number; settings?: string }) {
  const router = useRouter();
  const [only, setOnly] = useState<"all" | "linked" | "unlinked" | "off" | "suggested">(rows.some((r) => r.how === "suggested") ? "suggested" : rows.some((r) => r.how === "none") ? "unlinked" : "all");
  const [cat, setCat] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const labels = useMemo(() => new Map(options.map((o) => [o.id, o.label])), [options]);
  const [find, setFind] = useState("");
  const linkedNow = (r: ItemRow) => (r.how === "auto" && !!r.variation) || r.how === "picked";
  const inView = (r: ItemRow) => only === "all" || (only === "linked" ? linkedNow(r) : only === "off" ? r.how === "off" : only === "suggested" ? r.how === "suggested" : !linkedNow(r) && r.how !== "off");
  const categories = useMemo(() => [...new Set(rows.map((r) => r.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [rows]);
  const shown = matching(matching(rows.filter(inView), cat, (r) => r.category), find, (r) => `${r.name} ${r.size} ${r.category}`);
  async function change(key: string, v: string) {
    setBusy(key); setErr(""); setNote("");
    try {
      const r = await api<{ changed?: { item: string; from: string; to: string }[] }>("PUT", `/api/pos/${conn}/links`, { key, variation: v === "auto" ? "auto" : v === "off" ? null : v });
      const c = r.changed?.[0];
      setNote(c ? `${c.item}: ${c.from} → ${c.to} on the TVs now` : v === "off" ? "That price won't follow the point of sale" : "Linked; the price was already the same");
      router.refresh();
    }
    catch (e: any) { setErr(e.message); } finally { setBusy(""); }
  }
  const linked = rows.filter(linkedNow).length, off = rows.filter((r) => r.how === "off").length, unlinked = rows.length - linked - off;
  const suggested = rows.filter((r) => r.how === "suggested").length;
  const would = rows.filter((r) => r.how === "suggested" && r.next && r.next !== r.price);
  async function confirmAll() {
    setBusy("all"); setErr(""); setNote("");
    try {
      const r = await api<{ confirmed: number; changed: unknown[] }>("POST", `/api/pos/${conn}/links`, { confirm: "suggested" });
      setNote(`Linked ${r.confirmed} price${r.confirmed === 1 ? "" : "s"}${r.changed.length ? `; ${r.changed.length} changed on the TVs` : ""}`);
      router.refresh();
    } catch (e: any) { setErr(e.message); } finally { setBusy(""); }
  }
  return (
    <>
      <div className="seg pos-filter" role="group" aria-label="Show">
        <button type="button" className={only === "all" ? "on" : ""} onClick={() => setOnly("all")}>All {rows.length}</button>
        <button type="button" className={only === "linked" ? "on" : ""} onClick={() => setOnly("linked")}>Linked {linked}</button>
        {suggested > 0 && <button type="button" className={only === "suggested" ? "on" : ""} onClick={() => setOnly("suggested")}>Suggested {suggested}</button>}
        <button type="button" className={only === "unlinked" ? "on" : ""} onClick={() => setOnly("unlinked")}>Not linked {unlinked}</button>
        {off > 0 && <button type="button" className={only === "off" ? "on" : ""} onClick={() => setOnly("off")}>Not synced {off}</button>}
      </div>
      <div className="pos-tools">
        <input type="search" list="pos-categories" value={cat} onChange={(e) => setCat(e.target.value)} placeholder="Category: type or pick" aria-label="Category" />
        <datalist id="pos-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find an item on the boards" aria-label="Find an item on the boards" />
        {(cat || find) && <span className="muted small">{shown.length} shown</span>}
      </div>
      {suggested > 0 && (
        <div className="notice pos-suggest">
          <span><b>{suggested} price{suggested === 1 ? " has" : "s have"} a likely {provider} match.</b> They don&apos;t follow {provider} until you confirm.{" "}
            {would.length ? <>Confirming all changes {would.length} price{would.length === 1 ? "" : "s"} on the TVs, like {would[0].name}{would[0].size ? ` ${would[0].size}` : ""} from {would[0].price} to {would[0].next}.</> : "The TVs already show the same prices."}
            {surcharge > 0 && <> <b>Most are {surcharge}% more in {provider}</b>, which looks like a card surcharge. To keep cash prices on the TVs, <Link href={settings ?? "#"}>turn on Cash prices at {surcharge}%</Link> first.</>}</span>
          <button type="button" className="primary sm" disabled={busy === "all"} onClick={confirmAll}>{busy === "all" ? "Linking…" : `Confirm all ${suggested}`}</button>
        </div>
      )}
      {err && <div className="err">{err}</div>}
      {note && !err && <div className="ok-note" role="status">{note}</div>}
      {shown.length === 0 ? <p className="muted small">{find || cat ? "Nothing on the boards matches that." : only === "linked" ? `No price is linked to a ${provider} item yet.` : only === "off" ? "Every price is synced." : only === "unlinked" ? `Every price on the boards is linked to a ${provider} item.` : "No prices on the boards yet."}</p> : (
        <table className="tbl pos-items">
          <thead><tr><th>On the boards</th><th>Price</th><th>{provider} item</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.key}>
                <td><b>{r.name}</b>{r.size && <span className="muted"> · {r.size}</span>}<div className="muted small">{r.category}</div></td>
                <td>{r.price}{r.how === "suggested" && r.next && r.next !== r.price && <div className="muted small">→ {r.next}</div>}</td>
                <td>
                  <ItemPicker label={`${provider} item for ${r.name}${r.size ? ` ${r.size}` : ""}`} disabled={busy === r.key} provider={provider}
                    want={`${r.name} ${r.size}`} options={options}
                    value={r.how === "picked" ? r.variation! : r.how === "off" ? "off" : "auto"}
                    autoLabel={r.how === "auto" && r.variation ? `Matched by name: ${labels.get(r.variation) ?? "?"}` : r.how === "suggested" && r.variation ? `Suggested: ${labels.get(r.variation) ?? "?"}` : `Not linked (no ${provider} item has this name)`}
                    onPick={(v) => change(r.key, v)} />
                  {r.how === "suggested" && r.variation && (
                    <button type="button" className="secondary sm pos-confirm" disabled={busy === r.key} onClick={() => change(r.key, r.variation!)}>Confirm</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

/** How alike two names are, by the words they share (for "Closest names"). */
function likeness(a: string, b: string) {
  const wa = new Set(fold(a).split(" ").filter((w) => w.length > 2)), wb = fold(b).split(" ").filter((w) => w.length > 2);
  let n = 0;
  for (const w of wb) if (wa.has(w) || [...wa].some((x) => x.startsWith(w.slice(0, 4)) || w.startsWith(x.slice(0, 4)))) n++;
  return n / Math.max(1, Math.max(wa.size, wb.length));
}

/**
 * The point-of-sale item a price follows: a box to type in that shortens the list as you type, with the items whose
 * names are closest to the board's name first. Arrow keys move, Enter picks, Esc closes.
 */
function ItemPicker({ label, value, autoLabel, options, want, provider, disabled, onPick }: {
  label: string; value: string; autoLabel: string; options: VariationOption[]; want: string; provider: string; disabled?: boolean; onPick: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const current = value === "auto" ? autoLabel : value === "off" ? "Don't sync this price" : options.find((o) => o.id === value)?.label ?? autoLabel;
  const choices = useMemo(() => {
    if (!open) return [];
    const fixed = [{ id: "auto", label: `Link by name (${autoLabel.startsWith("Matched") ? autoLabel.replace("Matched by name: ", "") : "none found"})`, group: "" },
      { id: "off", label: "Don't sync this price", group: "" }];
    if (typed.trim()) return [...matching(fixed, typed, (f) => f.label), ...matching(options, typed, (o) => o.label).slice(0, 200).map((o) => ({ ...o, group: `${provider} items` }))];
    const close = options.map((o) => ({ o, s: likeness(o.label.replace(/ — .*$/, ""), want) })).filter((x) => x.s >= 0.34)
      .sort((a, b) => b.s - a.s).slice(0, 6).map(({ o }) => ({ ...o, group: "Closest names" }));
    const ids = new Set(close.map((c) => c.id));
    return [...fixed, ...close, ...options.filter((o) => !ids.has(o.id)).map((o) => ({ ...o, group: `All ${provider} items` }))];
  }, [open, typed, options, want, provider, autoLabel]);

  const pick = (id: string) => { setOpen(false); setTyped(""); if (id !== value) onPick(id); };
  useEffect(() => { list.current?.querySelector<HTMLElement>(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" }); }, [at]);
  return (
    <div className="pick" ref={box}>
      <button type="button" className="pick-btn" aria-label={label} aria-haspopup="listbox" aria-expanded={open} disabled={disabled}
        onClick={() => { setOpen((o) => !o); setAt(0); }}>
        <span>{current}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="pick-pop">
          <input autoFocus type="search" value={typed} placeholder={`Type to find a ${provider} item`} aria-label={`Find a ${provider} item`}
            onChange={(e) => { setTyped(e.target.value); setAt(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => Math.min(i + 1, choices.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)); }
              else if (e.key === "Enter") { e.preventDefault(); if (choices[at]) pick(choices[at].id); }
              else if (e.key === "Escape") setOpen(false);
            }} />
          <ul ref={list} role="listbox" aria-label={label}>
            {choices.length === 0 && <li className="pick-none">No {provider} item matches “{typed}”</li>}
            {choices.map((c, i) => (
              <Fragment key={c.id + i}>
                {c.group && c.group !== choices[i - 1]?.group && <li className="pick-group" role="presentation">{c.group}</li>}
                <li role="option" aria-selected={c.id === value} data-i={i}
                  className={`${i === at ? "at" : ""}${c.id === value ? " on" : ""}`}
                  onMouseEnter={() => setAt(i)} onMouseDown={(e) => { e.preventDefault(); pick(c.id); }}>{c.label}</li>
              </Fragment>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
