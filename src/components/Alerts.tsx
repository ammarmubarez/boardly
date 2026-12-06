"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { clock } from "@/lib/tv-updates";
import { DAY_NAMES, hoursSummary, type OpenHours } from "@/lib/store-hours";
import { Modal } from "./ui";

const TIMES = Array.from({ length: 48 }, (_, i) => i * 30);
const timeOptions = (value: number) => (TIMES.includes(value) ? TIMES : [...TIMES, value].sort((a, b) => a - b))
  .map((m) => <option key={m} value={m}>{clock(m)}</option>);
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday first

/** A store's opening hours (for offline alerts): a line saying them, and a dialog to change them. */
export function OpenHoursEditor({ storeId, name, hours, isDefault }: { storeId: string; name: string; hours: OpenHours; isDefault: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [h, setH] = useState<OpenHours>(hours);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (day: number, v: [number, number] | null) => setH((x) => x.map((d, i) => (i === day ? v : d)));
  const sameAll = () => setH((x) => x.map(() => x[1]));
  async function save() {
    setBusy(true); setErr("");
    try { await api("PUT", `/api/locations/${storeId}/hours`, { hours: h }); setOpen(false); router.refresh(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="hours-line">
      <div>
        <b>{hoursSummary(hours)}</b>
        <p className="muted small">{isDefault ? "Not set yet, so Boardly assumes these. " : ""}Boardly only alerts you about a TV that goes offline while {name} is open.</p>
      </div>
      <button type="button" className="secondary sm" onClick={() => { setH(hours); setErr(""); setOpen(true); }}>{isDefault ? "Set hours" : "Edit hours"}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={`${name} opening hours`} width={560}>
        <p className="dialog-lead">In the store&apos;s own time. A closing time before the opening time runs past midnight; the same time for both is open 24 hours.</p>
        <div className="hours-grid">
          {ORDER.map((day) => {
            const d = h[day];
            return (
              <div key={day} className="hours-row">
                <label className="hours-day">
                  <input type="checkbox" checked={!!d} onChange={(e) => set(day, e.target.checked ? (h[1] ?? [7 * 60, 21 * 60]) : null)} />
                  <span>{DAY_NAMES[day]}</span>
                </label>
                {d ? <>
                  <select aria-label={`${DAY_NAMES[day]} opens`} value={d[0]} onChange={(e) => set(day, [Number(e.target.value), d[1]])}>{timeOptions(d[0])}</select>
                  <span className="muted">to</span>
                  <select aria-label={`${DAY_NAMES[day]} closes`} value={d[1]} onChange={(e) => set(day, [d[0], Number(e.target.value)])}>{timeOptions(d[1])}</select>
                  {d[0] === d[1] && <span className="muted small">24 hours</span>}
                </> : <span className="muted">Closed</span>}
              </div>
            );
          })}
        </div>
        <button type="button" className="link hours-same" onClick={sameAll}>Use Monday&apos;s hours every day</button>
        {err && <div className="err">{err}</div>}
        <div className="dialog-foot inner">
          <span className="sp" />
          <button type="button" className="secondary" onClick={() => setOpen(false)}>Cancel</button>
          <button type="button" className="primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </Modal>
    </div>
  );
}

/** The franchise's offline alerts: on or off, and after how many minutes. */
export function OfflineAlertSettings({ orgId, on: on0, minutes: min0, choices, email }: { orgId: string; on: boolean; minutes: number; choices: number[]; email: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(on0);
  const [minutes, setMinutes] = useState(min0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = on !== on0 || minutes !== min0;
  async function save() {
    setBusy(true); setMsg(null);
    try {
      await api("PATCH", `/api/orgs/${orgId}/alerts`, { on, minutes });
      setMsg({ ok: true, text: on ? `Saved. You'll hear about a TV that's been offline ${minutes} minutes while its store is open.` : "Saved. No offline alerts." });
      router.refresh();
    } catch (e: any) { setMsg({ ok: false, text: e.message }); } finally { setBusy(false); }
  }
  return (
    <div className="tvu-set">
      <div className="seg tvu-seg" role="radiogroup" aria-label="Offline alerts">
        <button role="radio" aria-checked={on} className={on ? "on" : ""} onClick={() => setOn(true)}>Alert me</button>
        <button role="radio" aria-checked={!on} className={!on ? "on" : ""} onClick={() => setOn(false)}>Don&apos;t alert me</button>
      </div>
      {on && (
        <div className="tvu-hours">
          <label className="fld tvu-time"><span>When a TV has been offline for</span>
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Minutes offline">
              {choices.map((m) => <option key={m} value={m}>{m < 60 ? `${m} minutes` : "1 hour"}</option>)}
            </select>
          </label>
          <p className="fld-hint">Only while its store is open (each store&apos;s opening hours are on its page). The franchise&apos;s owners and that store&apos;s managers
            {email ? " get an email, and another when it's back; it also shows on the dashboard." : " see it on the dashboard. Emails aren't set up on this Boardly yet."}</p>
        </div>
      )}
      <div className="btnrow-inline">
        <button className="primary" onClick={save} disabled={busy || !changed}>{busy ? "Saving…" : "Save"}</button>
      </div>
      {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</div>}
    </div>
  );
}

/** Profile & settings: whether this person gets the offline-TV emails. */
export function AlertEmailsToggle({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [err, setErr] = useState("");
  return (
    <>
      <label className="switch">
        <input type="checkbox" checked={on} aria-label="Email me when a TV goes offline"
          onChange={(e) => {
            const v = e.target.checked; setOn(v); setErr("");
            api("PATCH", "/api/account", { alertEmails: v }).catch((x) => { setOn(!v); setErr(x.message); });
          }} />
        <span aria-hidden />
      </label>
      {err && <div className="err">{err}</div>}
    </>
  );
}
