"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { kindInfo } from "@/lib/tv-kinds";
import { Modal } from "./ui";

interface Ev { at: string; kind: string; message: string; source: string }
interface Log {
  name: string; timezone: string; appVersion: string | null; model: string | null; serial: string | null; mac: string | null; online: boolean;
  vitals: Record<string, string | number | boolean> | null; vitalsAt: string | null; lastSeen: string | null; events: Ev[];
  why: { current: boolean; since: string | null; outage: string | null; cause: string | null } | null;
}

const SOURCE: Record<string, string> = { app: "TV app", player: "Menu page", server: "Boardly" };
/** The first app that keeps its own log (power, Wi-Fi, standby, crashes). */
const LOG_APP = "0.8";

const signal = (dbm: number) => dbm >= -55 ? "Excellent" : dbm >= -65 ? "Good" : dbm >= -75 ? "Fair" : "Weak";
const duration = (min: number) => min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${Math.floor(min / 1440)} d ${Math.floor((min % 1440) / 60)} h`;
const older = (v: string | null) => !v || v.split(".").map(Number).reduce((a, n, i) => a + n * [10000, 100, 1][i], 0) < 800;

/**
 * A TV's diagnostic log on the dashboard: whether it's online, the likely reason for its latest outage, its latest
 * readings (Wi-Fi, memory, uptime, …) and everything the TV app, the menu page and Boardly noted, in the store's time.
 */
export function TvLog({ screenId, name, onClose }: { screenId: string; name: string; onClose: () => void }) {
  const [days, setDays] = useState(7);
  const [log, setLog] = useState<Log | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    setErr("");
    try { setLog(await api<Log>("GET", `/api/screens/${screenId}/diag?days=${days}`)); } catch (e: any) { setErr(e.message); }
  }, [screenId, days]);
  useEffect(() => { load(); }, [load]);

  const tz = log?.timezone || undefined;
  const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => { try { return new Date(iso).toLocaleString("en-US", { timeZone: tz, ...o }); } catch { return new Date(iso).toLocaleString(); } };
  const time = (iso: string) => fmt(iso, { hour: "numeric", minute: "2-digit", second: "2-digit" });
  const when = (iso: string) => fmt(iso, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const day = (iso: string) => fmt(iso, { weekday: "long", month: "long", day: "numeric" });

  function download() {
    if (!log) return;
    const lines = [`Boardly diagnostic log: ${log.name}`, `App ${log.appVersion ?? "?"}${log.model ? ` · ${log.model}` : ""}${log.serial ? ` · SN ${log.serial}` : ""}${log.mac ? ` · MAC ${log.mac}` : ""} · times in ${log.timezone}`,
      `Readings${log.vitalsAt ? ` (${when(log.vitalsAt)})` : ""}: ${JSON.stringify(log.vitals ?? {})}`, "",
      ...[...log.events].reverse().map((e) => `${fmt(e.at, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}\t${SOURCE[e.source] ?? e.source}\t${kindInfo(e.kind).label}${e.message ? `: ${e.message}` : ""}`)];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain" }));
    a.download = `boardly-${log.name.replace(/[^\w-]+/g, "-")}-log.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const v = log?.vitals ?? {};
  // the app's own report is the freshest; the check-in header can be missing on a page opened outside the app
  const appVersion = (typeof v.app === "string" && v.app) || log?.appVersion || null;
  const readings: [string, string][] = log?.vitals ? [
    ["Network", v.net === "ethernet" ? "Cable (ethernet)" : v.net === "wifi" ? `Wi-Fi${typeof v.wifiDbm === "number" ? ` · ${signal(v.wifiDbm)} (${v.wifiDbm} dBm)` : ""}` : v.net === "none" ? "None" : v.online === false ? "Offline" : "Connected"],
    ...(typeof v.uptimeMin === "number" ? [["Box on for", duration(v.uptimeMin)] as [string, string]] : []),
    ...(typeof v.ramFreeMb === "number" ? [["Memory free", `${v.ramFreeMb} of ${v.ramTotalMb} MB${v.lowRam ? " (low)" : ""}`] as [string, string]] : []),
    ...(typeof v.storageFreeMb === "number" ? [["Storage free", `${(Number(v.storageFreeMb) / 1024).toFixed(1)} GB`] as [string, string]] : []),
    ...(typeof v.screenOn === "boolean" ? [["Screen", v.screenOn ? "On" : "Standby"] as [string, string]] : []),
    ...(typeof v.pageUpMin === "number" ? [["Menu page running for", duration(v.pageUpMin)] as [string, string]] : []),
    ...(typeof v.pageMemMb === "number" ? [["Menu page memory", `${v.pageMemMb} MB`] as [string, string]] : []),
    ...(log.serial || log.mac ? [["Box", [log.serial ? `SN ${log.serial}` : "", log.mac ? `MAC ${log.mac}` : ""].filter(Boolean).join(" · ")] as [string, string]] : []),
    ["Software", [v.app ? `Boardly ${v.app}` : log.appVersion ? `Boardly ${log.appVersion}` : "", v.android ? `Android ${v.android}` : "", v.webview ? `WebView ${String(v.webview).split(".")[0]}` : ""].filter(Boolean).join(" · ") || "—"],
  ] : [];

  // newest first, under a heading per day
  const groups: { day: string; events: Ev[] }[] = [];
  for (const e of log?.events ?? []) {
    const d = day(e.at);
    if (groups.at(-1)?.day !== d) groups.push({ day: d, events: [] });
    groups.at(-1)!.events.push(e);
  }

  return (
    <Modal open onClose={onClose} title={`Diagnostic log: ${name}`} width={720}>
      {err && <div className="err">{err}</div>}
      {!log ? <p className="muted">Loading…</p> : (
        <div className="tvlog">
          <div className={`tvlog-status ${log.online ? "ok" : "bad"}`}>
            <b>{log.online ? "Online now" : log.lastSeen ? `Offline since ${when(log.lastSeen)}` : "Hasn't checked in yet"}</b>
            {log.why && (
              <p>
                {!log.why.current && log.why.since && <>Last outage: {when(log.why.since)}, {log.why.outage}. </>}
                {log.why.cause
                  ? <><b>Likely reason:</b> {log.why.cause}</>
                  : log.why.current
                    ? <>The TV said nothing before it went quiet. What happened (power, Wi-Fi, standby, a crash) shows here once it&apos;s back online{older(appVersion) ? ` and has the Boardly app ${LOG_APP}` : ""}.</>
                    : <>The TV didn&apos;t report a cause{older(appVersion) ? ` (its app is ${appVersion ?? "old"}; ${LOG_APP} reports power cuts, Wi-Fi and standby)` : ": most likely it was switched off at the wall"}.</>}
              </p>
            )}
          </div>
          {appVersion && older(appVersion) && (
            <div className="notice">This TV has Boardly {appVersion}, which can&apos;t tell power cuts, Wi-Fi drops or standby apart. It gets app {LOG_APP} during the store&apos;s quiet hours, or now with <b>Update the TV app</b>.</div>
          )}
          {readings.length > 0 && (
            <div className="tvlog-readings">
              {readings.map(([k, val]) => <div key={k}><span className="muted small">{k}</span><b>{val}</b></div>)}
              {log.vitalsAt && <p className="muted small">As of {when(log.vitalsAt)}</p>}
            </div>
          )}
          <div className="tvlog-bar">
            <select aria-label="Show" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value={1}>Last 24 hours</option><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option>
            </select>
            <span className="sp" />
            <button type="button" className="secondary sm" onClick={load}>Refresh</button>
            <button type="button" className="secondary sm" onClick={download} disabled={!log.events.length}>Download</button>
          </div>
          {groups.length === 0 ? <p className="muted small">Nothing logged in this time.</p> : groups.map((g) => (
            <section key={g.day} className="tvlog-day">
              <h4>{g.day}</h4>
              <ul>
                {g.events.map((e, i) => {
                  const k = kindInfo(e.kind);
                  return (
                    <li key={i} className={`tvlog-ev ${k.tone}`}>
                      <time>{time(e.at)}</time>
                      <i aria-hidden />
                      <div><b>{k.label}</b>{e.message && <span> · {e.message}</span>}</div>
                      <span className="tvlog-src">{SOURCE[e.source] ?? e.source}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Modal>
  );
}
