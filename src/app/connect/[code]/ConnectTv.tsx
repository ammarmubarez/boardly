"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { find } from "@/lib/match";
import { Field, SearchBox } from "@/components/ui";

export interface ConnectStore {
  id: string; name: string; place: string; org: string;
  tvs: { id: string; name: string; claimed: boolean }[]; menus: { id: string; name: string }[];
}

/** On a phone, after scanning a TV's code: which store, which TV, Connect. */
export function ConnectTv({ code, waiting, stores, brands, me }: { code: string; waiting: boolean; stores: ConnectStore[]; brands: boolean; me: string }) {
  const [storeId, setStoreId] = useState(stores.length === 1 ? stores[0].id : "");
  const [term, setTerm] = useState("");
  const [tv, setTv] = useState("");
  const [name, setName] = useState("");
  const [menuId, setMenuId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [gone, setGone] = useState(!waiting);
  // the store of the TV connected before this one: several TVs are usually set up one after another
  const memory = `boardly.connect.${me}`;
  const [last, setLast] = useState("");
  useEffect(() => { try { setLast(localStorage.getItem(memory) ?? ""); } catch { /* private window */ } }, [memory]);
  const store = stores.find((s) => s.id === storeId);
  const free = store?.tvs.filter((t) => !t.claimed) ?? [], used = store?.tvs.filter((t) => t.claimed) ?? [];
  const pick = (id: string) => {
    const s = stores.find((x) => x.id === id);
    setStoreId(id); setTv(s?.tvs.find((t) => !t.claimed)?.id ?? "new"); setName(""); setMenuId(""); setError("");
  };
  useEffect(() => { if (stores.length === 1) pick(stores[0].id); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    const old = used.find((t) => t.id === tv);
    if (old && !confirm(`${old.name} already has a TV connected. Use this TV in its place? The other one goes back to its setup screen.`)) return;
    setBusy(true); setError("");
    try {
      const r = await api<{ name: string }>("POST", `/api/locations/${storeId}/pair`, { code, screenId: tv, name, menuId: menuId || undefined });
      try { localStorage.setItem(memory, storeId); } catch { /* private window */ }
      setDone(r.name);
    } catch (err) {
      const text = err instanceof Error ? err.message : "It didn't connect. Try again.";
      if (/No TV is showing that code/.test(text)) setGone(true); else setError(text);
    } finally { setBusy(false); }
  }

  const shown = find(stores, term, (s) => `${s.name} ${s.place} ${s.org}`, true).sort((a, b) => Number(b.id === last) - Number(a.id === last));
  return (
    <main className="connect">
      <div className="brand"><span className="mark" aria-hidden>B</span>Boardly</div>
      {done ? (
        <section>
          <span className="connect-ok" aria-hidden><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.500 4.500 4.500L19 7.500" /></svg></span>
          <h1>Connected</h1>
          <p className="muted">This TV is now <b>{done}</b> at {store?.name}. Its menu shows in a few seconds.</p>
          <p className="muted">Another TV to connect? Scan the code on that one.</p>
          <Link className="btn primary block" href={`/admin/locations/${storeId}`}>Open {store?.name}</Link>
        </section>
      ) : gone ? (
        <section>
          <h1>This code has run out</h1>
          <p className="muted">A TV&apos;s code changes every 15 minutes, and works once. Scan the one on the TV now.</p>
          <Link className="btn secondary block" href="/admin">Open Boardly</Link>
        </section>
      ) : stores.length === 0 ? (
        <section><h1>Add a store first</h1><p className="muted">Then scan the TV&apos;s code again.</p><Link className="btn primary block" href="/admin/locations">Open Stores</Link></section>
      ) : !store ? (
        <section>
          <h1>Which store is this TV in?</h1>
          {stores.length > 6 && <SearchBox value={term} onChange={setTerm} placeholder="Search stores" label="Search stores" />}
          <div className="connect-list">
            {shown.map((s) => (
              <button key={s.id} type="button" onClick={() => pick(s.id)}>
                <span><b>{s.name}</b><small>{[s.id === last && "Last one you used", s.place, brands && s.org].filter(Boolean).join(" · ")}</small></span>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 5 7 7-7 7" /></svg>
              </button>
            ))}
            {!shown.length && <p className="muted">No store matches.</p>}
          </div>
        </section>
      ) : (
        <form onSubmit={connect}>
          <h1>Which TV is this?</h1>
          <p className="muted">{store.name}{stores.length > 1 && <> · <button type="button" className="linkbtn" onClick={() => setStoreId("")}>Change store</button></>}</p>
          <div className="choices-v" role="radiogroup" aria-label="Which TV is this?">
            {[...free, ...used].map((t) => (
              <label key={t.id} className={`opt${tv === t.id ? " on" : ""}`}>
                <input type="radio" name="tv" checked={tv === t.id} onChange={() => setTv(t.id)} />
                <span><b>{t.name}</b>{t.claimed && <small>Has a TV already. This one takes its place.</small>}</span>
              </label>
            ))}
            <label className={`opt${tv === "new" ? " on" : ""}`}>
              <input type="radio" name="tv" checked={tv === "new"} onChange={() => setTv("new")} />
              <span><b>A new TV</b></span>
            </label>
          </div>
          {tv === "new" && (<>
            <Field label="Name this TV"><input value={name} onChange={(e) => setName(e.target.value)} placeholder={`TV ${store.tvs.length + 1}`} maxLength={100} /></Field>
            <Field label="Shows">
              <select value={menuId} onChange={(e) => setMenuId(e.target.value)}>
                <option value="">The store&apos;s default menu</option>
                {store.menus.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </Field>
          </>)}
          {error && <div className="err">{error}</div>}
          <button className="primary block" disabled={busy || !tv}>{busy ? "Connecting…" : "Connect"}</button>
          <p className="muted small">The TV shows {code.slice(0, 3)} {code.slice(3)}.</p>
        </form>
      )}
    </main>
  );
}
