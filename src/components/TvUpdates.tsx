"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { clock } from "@/lib/tv-updates";

/** Every half hour of the day, for the "between … and …" pickers (plus a saved time that isn't on the half hour). */
const TIMES = Array.from({ length: 48 }, (_, i) => i * 30);
const timeOptions = (value: number) => (TIMES.includes(value) ? TIMES : [...TIMES, value].sort((a, b) => a - b))
  .map((m) => <option key={m} value={m}>{clock(m)}</option>);

function TimePick({ label, value, onChange }: { label: string; value: number; onChange: (m: number) => void }) {
  return (
    <label className="fld tvu-time"><span>{label}</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label}>
        {timeOptions(value)}
      </select>
    </label>
  );
}

/** The franchise's setting: TV app updates on or off, and the quiet hours they happen in. */
export function TvUpdateHours({ orgId, auto: auto0, from: from0, to: to0 }: { orgId: string; auto: boolean; from: number; to: number }) {
  const router = useRouter();
  const [auto, setAuto] = useState(auto0);
  const [from, setFrom] = useState(from0);
  const [to, setTo] = useState(to0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = auto !== auto0 || from !== from0 || to !== to0;
  async function save() {
    setBusy(true); setMsg(null);
    try {
      await api("PATCH", `/api/orgs/${orgId}/tv-updates`, { auto, from, to });
      setMsg({ ok: true, text: auto ? `Saved. TVs update between ${clock(from)} and ${clock(to)}, in each store's own time.` : "Saved. TVs won't update by themselves." });
      router.refresh();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally { setBusy(false); }
  }
  return (
    <div className="tvu-set">
      <div className="seg tvu-seg" role="radiogroup" aria-label="Automatic updates">
        <button role="radio" aria-checked={auto} className={auto ? "on" : ""} onClick={() => setAuto(true)}>Update TVs automatically</button>
        <button role="radio" aria-checked={!auto} className={!auto ? "on" : ""} onClick={() => setAuto(false)}>Only when I press Update</button>
      </div>
      {auto && (
        <div className="tvu-hours">
          <TimePick label="Between" value={from} onChange={setFrom} />
          <TimePick label="And" value={to} onChange={setTo} />
          <p className="fld-hint">In each store&apos;s own time zone. Pick hours when the stores are closed: a TV goes dark for about 10 seconds while it restarts.</p>
        </div>
      )}
      <div className="btnrow-inline">
        <button className="primary" onClick={save} disabled={busy || !changed || (auto && from === to)}>{busy ? "Saving…" : "Save"}</button>
        {auto && from === to && <span className="muted">The start and end can&apos;t be the same.</span>}
      </div>
      {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</div>}
    </div>
  );
}

/** One store's hours: the franchise's, or its own (it closes at a different time). */
export function StoreUpdateHours({ storeId, from: from0, to: to0, franchise }: { storeId: string; from: number | null; to: number | null; franchise: { from: number; to: number } }) {
  const router = useRouter();
  const [own, setOwn] = useState(from0 != null);
  const [from, setFrom] = useState(from0 ?? franchise.from);
  const [to, setTo] = useState(to0 ?? franchise.to);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const changed = own !== (from0 != null) || (own && (from !== from0 || to !== to0));
  async function save() {
    setBusy(true); setErr("");
    try {
      await api("PATCH", `/api/locations/${storeId}/tv-updates`, own ? { from, to } : { from: null });
      router.refresh();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="tvu-store">
      <select className="tvu-mode" value={own ? "own" : "franchise"} onChange={(e) => setOwn(e.target.value === "own")} aria-label="Update hours">
        <option value="franchise">Franchise hours ({clock(franchise.from)} – {clock(franchise.to)})</option>
        <option value="own">This store&apos;s own hours</option>
      </select>
      {own && <>
        <select value={from} onChange={(e) => setFrom(Number(e.target.value))} aria-label="From">{timeOptions(from)}</select>
        <span className="muted">to</span>
        <select value={to} onChange={(e) => setTo(Number(e.target.value))} aria-label="To">{timeOptions(to)}</select>
      </>}
      {changed && <button className="secondary sm" onClick={save} disabled={busy || (own && from === to)}>{busy ? "Saving…" : "Save"}</button>}
      {err && <span className="tvu-err">{err}</span>}
    </div>
  );
}

/** "Update now": the same as "Update the TV app" in the screen's ··· menu (someone at the store presses OK). */
export function UpdateNowButton({ screenId }: { screenId: string }) {
  const [state, setState] = useState<"" | "busy" | "sent">("");
  const [err, setErr] = useState("");
  async function go() {
    setState("busy"); setErr("");
    try { await api("POST", `/api/screens/${screenId}/update-app`); setState("sent"); } catch (e: any) { setErr(e.message); setState(""); }
  }
  if (state === "sent") return <span className="tvu-sent">Sent. Press OK on the TV&apos;s Install screen.</span>;
  return <>
    <button className="secondary sm" onClick={go} disabled={state === "busy"}>{state === "busy" ? "Sending…" : "Update now"}</button>
    {err && <div className="tvu-err">{err}</div>}
  </>;
}
