"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { Field, Kebab, Modal } from "./ui";

/** Connect a Square account: sign in with Square, or paste an access token from the seller's own Square app. */
export function ConnectSquare({ orgId, oauth, another }: { orgId: string; oauth: boolean; another?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");
  const [sandbox, setSandbox] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try { await api("POST", `/api/orgs/${orgId}/pos`, { accessToken: token, sandbox }); setOpen(false); setToken(""); router.refresh(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="pos-connect">
      {oauth && <a className={`btn ${another ? "secondary" : "primary"}`} href={`/api/pos/square/connect?org=${orgId}`}>{another ? "Connect another Square account" : "Connect Square"}</a>}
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

/** Sync now, and Disconnect, for one Square account. */
export function PosAccountActions({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  async function syncNow() {
    setBusy(true); setNote(null);
    try {
      const r = await api<{ changed: unknown[]; error: string | null }>("POST", `/api/pos/${id}/sync`);
      setNote(r.error ? { ok: false, text: r.error } : { ok: true, text: r.changed.length ? `${r.changed.length} price${r.changed.length === 1 ? "" : "s"} changed` : "Everything already matches Square" });
      router.refresh();
    } catch (e: any) { setNote({ ok: false, text: e.message }); } finally { setBusy(false); }
  }
  async function disconnect() {
    if (!confirm(`Disconnect ${name}? Prices on the boards stay as they are, but stop following Square.`)) return;
    try { await api("DELETE", `/api/pos/${id}`); router.refresh(); } catch (e: any) { setNote({ ok: false, text: e.message }); }
  }
  return (
    <div className="pos-actions">
      {note && <span className={note.ok ? "muted small" : "bad-text small"}>{note.text}</span>}
      <button type="button" className="secondary sm" onClick={syncNow} disabled={busy}>{busy ? "Syncing…" : "Sync now"}</button>
      <Kebab items={[{ label: "Disconnect", danger: true, onClick: disconnect }]} />
    </div>
  );
}

export interface LocOption { conn: string; connName: string; id: string; name: string; address: string }

/** Which Square location a store's prices come from. */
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
      <select aria-label={`${storeName} Square location`} value={conn && loc ? `${conn}|${loc}` : ""} disabled={busy} onChange={(e) => change(e.target.value)}>
        <option value="">Not linked (prices set in Boardly)</option>
        {accounts.length === 1 ? opts(accounts[0][0]) : accounts.map(([c, n]) => <optgroup key={c} label={n}>{opts(c)}</optgroup>)}
      </select>
      {err && <div className="bad-text small">{err}</div>}
    </div>
  );
}

export interface ItemRow { key: string; category: string; name: string; size: string; price: string; how: "auto" | "picked" | "off" | "none"; variation: string | null }
export interface VariationOption { id: string; label: string }

/** Every price on the boards and the Square item it follows, with a filter for the ones not linked yet. */
export function PosItems({ conn, rows, options }: { conn: string; rows: ItemRow[]; options: VariationOption[] }) {
  const router = useRouter();
  const [only, setOnly] = useState<"all" | "unlinked">(rows.some((r) => r.how === "none") ? "unlinked" : "all");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const labels = useMemo(() => new Map(options.map((o) => [o.id, o.label])), [options]);
  const shown = only === "all" ? rows : rows.filter((r) => r.how === "none");
  async function change(key: string, v: string) {
    setBusy(key); setErr("");
    try { await api("PUT", `/api/pos/${conn}/links`, { key, variation: v === "auto" ? "auto" : v === "off" ? null : v }); router.refresh(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(""); }
  }
  const unlinked = rows.filter((r) => r.how === "none").length;
  return (
    <>
      <div className="seg pos-filter" role="group" aria-label="Show">
        <button type="button" className={only === "all" ? "on" : ""} onClick={() => setOnly("all")}>All {rows.length}</button>
        <button type="button" className={only === "unlinked" ? "on" : ""} onClick={() => setOnly("unlinked")}>Not linked {unlinked}</button>
      </div>
      {err && <div className="err">{err}</div>}
      {shown.length === 0 ? <p className="muted small">{only === "unlinked" ? "Every price on the boards is linked to a Square item." : "No prices on the boards yet."}</p> : (
        <table className="tbl pos-items">
          <thead><tr><th>On the boards</th><th>Price</th><th>Square item</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.key}>
                <td><b>{r.name}</b>{r.size && <span className="muted"> · {r.size}</span>}<div className="muted small">{r.category}</div></td>
                <td>{r.price}</td>
                <td>
                  <select aria-label={`Square item for ${r.name}${r.size ? ` ${r.size}` : ""}`} disabled={busy === r.key}
                    value={r.how === "picked" ? r.variation! : r.how === "off" ? "off" : "auto"} onChange={(e) => change(r.key, e.target.value)}>
                    <option value="auto">{r.how === "auto" && r.variation ? `Matched by name: ${labels.get(r.variation) ?? "?"}` : "Not linked (no Square item has this name)"}</option>
                    <option value="off">Don&apos;t sync this price</option>
                    <optgroup label="Square items">
                      {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </optgroup>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
