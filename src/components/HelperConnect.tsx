"use client";
/**
 * Connect a TV with Boardly Helper, the program on a computer at the store: link the computer once, find the TVs on
 * its Wi-Fi, pick one and the screen it is. The helper installs the TV app and the TV starts already connected.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { Field } from "./ui";

interface Helper { id: string; name: string; online: boolean; linked: boolean; lastSeenAt: string | null; computer: string | null; address: string | null }
interface Tv { address: string; model: string | null; maker: string | null; name: string | null; state: "ready" | "allow" | "off"; hasApp: boolean }
interface Job { id: string; status: "queued" | "running" | "done" | "failed"; steps: string[]; result: any; error: string | null }

type Stage =
  | { k: "loading" }
  | { k: "link"; code: string; helperId: string; expiresAt: number }
  | { k: "find"; job: Job | null }
  | { k: "assign"; tv: Tv }
  | { k: "install"; tv: Tv; job: Job };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ago = (iso: string | null) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

export function HelperConnect({ locationId, screens, menus, onConnected, onBack }: {
  locationId: string;
  screens: { id: string; name: string; claimed: boolean }[];
  menus: { id: string; name: string }[];
  onConnected: (screenName: string) => void;
  onBack: () => void;
}) {
  const [stage, setStage] = useState<Stage>({ k: "loading" });
  const [helpers, setHelpers] = useState<Helper[]>([]);
  const [helperId, setHelperId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const online = helpers.filter((h) => h.online);
  const helper = online.find((h) => h.id === helperId) ?? online[0];

  const loadHelpers = useCallback(async () => {
    const r = await api<{ helpers: Helper[] }>("GET", `/api/locations/${locationId}/helpers`);
    if (!alive.current) return [];
    setHelpers(r.helpers);
    return r.helpers;
  }, [locationId]);

  /** Wait for a helper job to finish, showing its steps as they come in. */
  const follow = useCallback(async (job: Job, show: (j: Job) => void): Promise<Job> => {
    let j = job;
    while (alive.current && (j.status === "queued" || j.status === "running")) {
      await sleep(1000);
      j = await api<Job>("GET", `/api/helper-jobs/${j.id}`);
      if (alive.current) show(j);
    }
    return j;
  }, []);

  const scan = useCallback(async (h: Helper | undefined) => {
    if (!h) return;
    setError("");
    setStage({ k: "find", job: null });
    try {
      const job = await api<Job>("POST", `/api/helpers/${h.id}/jobs`, { kind: "scan", locationId });
      setStage({ k: "find", job });
      await follow(job, (j) => setStage((s) => (s.k === "find" ? { k: "find", job: j } : s)));
    } catch (e: any) {
      setError(e.message);
    }
  }, [follow, locationId]);

  const startLink = useCallback(async () => {
    setError("");
    try {
      const r = await api<{ helperId: string; code: string; expiresIn: number }>("POST", `/api/locations/${locationId}/helpers`);
      setStage({ k: "link", code: r.code, helperId: r.helperId, expiresAt: Date.now() + r.expiresIn });
    } catch (e: any) {
      setError(e.message);
    }
  }, [locationId]);

  // first look: a running helper → find TVs right away; none linked → show how to set one up
  useEffect(() => {
    (async () => {
      try {
        const list = await loadHelpers();
        const on = list.filter((h) => h.online);
        if (on.length) { setHelperId(on[0].id); scan(on[0]); }
        else if (!list.length) startLink();
        else setStage({ k: "link", code: "", helperId: "", expiresAt: 0 });
      } catch (e: any) { setError(e.message); }
    })();
  }, [loadHelpers, scan, startLink]);

  // while linking (or waiting for a known computer to come back), notice when a helper starts running
  useEffect(() => {
    if (stage.k !== "link") return;
    let stop = false;
    (async () => {
      while (!stop && alive.current) {
        await sleep(2000);
        if (stop) return;
        try {
          const list = await loadHelpers();
          const on = list.filter((h) => h.online);
          if (on.length) {
            const mine = stage.helperId && on.find((h) => h.id === stage.helperId);
            const pick = mine || on[0];
            setHelperId(pick.id);
            scan(pick);
            return;
          }
        } catch {}
      }
    })();
    return () => { stop = true; };
  }, [stage, loadHelpers, scan]);

  const install = async (tv: Tv, screenId: string, name: string, menuId: string) => {
    if (!helper) return;
    setBusy(true); setError("");
    try {
      const job = await api<Job>("POST", `/api/helpers/${helper.id}/jobs`, { kind: "install", locationId, address: tv.address, screenId, name, menuId: menuId || undefined });
      setStage({ k: "install", tv, job });
      const end = await follow(job, (j) => setStage((s) => (s.k === "install" ? { ...s, job: j } : s)));
      if (end.status === "done") onConnected(end.result?.screenName ?? "The TV");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  // ------------------------------------------------------------------ screens

  if (stage.k === "loading") {
    return <div className="helper-wait"><span className="spin" /> Looking for your Boardly Helper…{error && <div className="err">{error}</div>}</div>;
  }

  if (stage.k === "link") {
    const known = helpers.filter((h) => h.linked);
    return (
      <div>
        {known.length > 0 && (
          <div className="notice">
            {known.length === 1 ? "Your computer with Boardly Helper" : "Your computers with Boardly Helper"}:{" "}
            {known.map((h, i) => <span key={h.id}>{i > 0 && ", "}<b>{h.name}</b> (last seen {ago(h.lastSeenAt)})</span>)}.
            {" "}Open Boardly Helper on it and this continues by itself.
          </div>
        )}
        {stage.code ? (
          <>
            <p className="dialog-lead">Boardly Helper runs on a Windows computer at the store and sets up the TVs on its Wi-Fi. Set it up once:</p>
            <ol className="install-steps">
              <li>On a computer on the <b>same Wi-Fi as the TVs</b>, <a href="/helper" download>download Boardly Helper</a> and open it.
                <span className="muted small"> If Windows says it protected your PC, choose <i>More info → Run anyway</i>.</span></li>
              <li>Type this code in it: <code className="tv-url link-code">{stage.code.slice(0, 3)} {stage.code.slice(3)}</code>
                <span className="muted small"> (works for 15 minutes)</span></li>
              <li>Leave it open. It&apos;s ready when this dialog moves on.</li>
            </ol>
            <div className="helper-wait muted"><span className="spin" /> Waiting for Boardly Helper…</div>
          </>
        ) : (
          <p className="dialog-lead">Or set it up on another computer: <button type="button" className="linkish" onClick={startLink}>get a code</button>.</p>
        )}
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><span className="sp" /><button type="button" className="secondary" onClick={onBack}>Back</button></div>
      </div>
    );
  }

  if (stage.k === "find") {
    const job = stage.job;
    const running = !job || job.status === "queued" || job.status === "running";
    const tvs: Tv[] = job?.result?.tvs ?? [];
    return (
      <div>
        {online.length > 1 && (
          <Field label="Computer">
            <select value={helper?.id} onChange={(e) => { setHelperId(e.target.value); scan(online.find((h) => h.id === e.target.value)); }}>
              {online.map((h) => <option key={h.id} value={h.id}>{h.name}{h.address ? ` (${h.address})` : ""}</option>)}
            </select>
          </Field>
        )}
        <p className="dialog-lead">
          {running ? <>Looking for TVs on <b>{helper?.name ?? "the store computer"}</b>&apos;s Wi-Fi…</> : <>TVs on <b>{helper?.name}</b>&apos;s Wi-Fi:</>}
        </p>
        {running && <div className="helper-wait muted"><span className="spin" /> {job?.steps.at(-1) ?? "Asking Boardly Helper…"}</div>}
        {job?.status === "failed" && <div className="err">{job.error}</div>}
        {!running && job?.status === "done" && (
          tvs.length ? (
            <div className="radio-list tv-list">
              {tvs.map((tv) => (
                <div key={tv.address} className="tv-row">
                  <div>
                    <b>{tv.name || tv.model || "Android TV"}</b>
                    <span className="radio-sub">{[tv.name && tv.model, tv.address.replace(/:5555$/, ""), tv.hasApp && "Boardly app installed"].filter(Boolean).join(" · ")}</span>
                    {tv.state === "allow" && <span className="radio-sub warn-text">The TV is asking “Allow USB debugging?”. Tick <i>Always allow</i>, choose OK, then <b>Look again</b>.</span>}
                    {tv.state === "off" && <span className="radio-sub warn-text">Didn&apos;t answer. Turn USB debugging off and on, then <b>Look again</b>.</span>}
                  </div>
                  <button type="button" className={tv.state === "ready" ? "primary sm" : "secondary sm"} disabled={tv.state !== "ready"}
                    onClick={() => setStage({ k: "assign", tv })}>Set up</button>
                </div>
              ))}
            </div>
          ) : <div className="notice">No TVs with USB debugging found on this Wi-Fi.</div>
        )}
        {!running && <DebugHelp open={!tvs.some((t) => t.state === "ready")} />}
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner">
          <button type="button" className="secondary" onClick={onBack}>Back</button>
          <button type="button" className="linkish toolbar-start" onClick={startLink}>Use another computer</button>
          <button type="button" className="primary" disabled={running} onClick={() => scan(helper)}>Look again</button>
        </div>
      </div>
    );
  }

  if (stage.k === "assign") {
    return <AssignScreen tv={stage.tv} screens={screens} menus={menus} busy={busy} error={error}
      onBack={() => scan(helper)} onInstall={(screenId, name, menuId) => install(stage.tv, screenId, name, menuId)} />;
  }

  // install
  const j = stage.job;
  const running = j.status === "queued" || j.status === "running";
  return (
    <div>
      <p className="dialog-lead">Setting up <b>{stage.tv.name || stage.tv.model || stage.tv.address}</b>. Keep the TV on.</p>
      <ul className="job-steps">
        {j.steps.map((s, i) => <li key={i} className="done">{s}</li>)}
        {running && <li className="now"><span className="spin" /> {j.steps.length ? "Working…" : "Waiting for Boardly Helper…"}</li>}
      </ul>
      {j.status === "failed" && <div className="err">{j.error}</div>}
      <div className="dialog-foot inner">
        <span className="sp" />
        {j.status === "failed" && <>
          <button type="button" className="secondary" onClick={() => scan(helper)}>Back to TVs</button>
          <button type="button" className="primary" onClick={() => setStage({ k: "assign", tv: stage.tv })}>Try again</button>
        </>}
      </div>
    </div>
  );
}

function AssignScreen({ tv, screens, menus, busy, error, onBack, onInstall }: {
  tv: Tv; screens: { id: string; name: string; claimed: boolean }[]; menus: { id: string; name: string }[];
  busy: boolean; error: string; onBack: () => void; onInstall: (screenId: string, name: string, menuId: string) => void;
}) {
  const [screenId, setScreenId] = useState(screens.find((s) => !s.claimed)?.id ?? "new");
  const [name, setName] = useState(tv.name ?? "");
  const [menuId, setMenuId] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); onInstall(screenId, name, menuId); }}>
      <p className="dialog-lead">Boardly Helper installs the Boardly app on <b>{tv.name || tv.model || tv.address}</b> and connects it. Nothing to type on the TV.</p>
      <Field label="Which TV is this?">
        <select value={screenId} onChange={(e) => setScreenId(e.target.value)}>
          {screens.map((x) => <option key={x.id} value={x.id}>{x.name}{x.claimed ? " (replaces the TV connected now)" : ""}</option>)}
          <option value="new">A new TV…</option>
        </select>
      </Field>
      {screenId === "new" && (
        <>
          <Field label="Name this TV"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="TV 3" autoFocus /></Field>
          <Field label="Shows">
            <select value={menuId} onChange={(e) => setMenuId(e.target.value)}>
              <option value="">Store default menu</option>
              {menus.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
        </>
      )}
      {error && <div className="err">{error}</div>}
      <div className="dialog-foot inner">
        <button type="button" className="secondary" onClick={onBack}>Back</button>
        <span className="sp" />
        <button type="submit" className="primary" disabled={busy}>{busy ? "Starting…" : "Install and connect"}</button>
      </div>
    </form>
  );
}

/** Turning on USB debugging, which lets the helper reach the TV. Once per TV, with its remote. */
function DebugHelp({ open }: { open: boolean }) {
  return (
    <details className="debug-help" open={open}>
      <summary>TV not listed? Turn on USB debugging (once per TV)</summary>
      <ol className="install-help muted small">
        <li>On the TV: <b>Settings → System → About</b>. Select <b>Android TV OS build</b> 7 times, until it says you&apos;re a developer.</li>
        <li>Go back to <b>System → Developer options</b> and turn on <b>USB debugging</b>.</li>
        <li>Make sure the TV is on the same Wi-Fi as the computer, then choose <b>Look again</b>. The first time, the TV asks to allow this computer: tick <i>Always allow</i> and choose OK.</li>
      </ol>
    </details>
  );
}
