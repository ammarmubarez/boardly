"use client";
import { BOARDLY_SLIDE } from "@/lib/boardly-screen";
import { memo, useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { PLAYER_VERSION } from "@/lib/player-version";
import { PrivacyText } from "@/components/PrivacyText";
import { appInfo, ls, native } from "./native";
import { TvStage } from "./TvStage";
import { useCenteredTrack } from "./carousel";
import { Editor } from "./Editor";
import type { Config } from "./Player";
import type { ScreenFormat, Slide } from "@/lib/design";
import { MenuThumb } from "@/components/MenuThumb";

/** Back to the menu by itself after this long without a key press, so a TV is never left on Home (longer in the Editor). */
const IDLE_MS = 2 * 60_000;
const EDITOR_IDLE_MS = 15 * 60_000;
const TOKEN_KEY = "boardly.token";
/** Width of a menu card's picture on Home's 1920-wide screen (one card in the middle, its neighbours peeking in). */
const CARD_W = 640;

interface HomeData {
  screen: { id: string; name: string };
  store: { name: string; franchise: string; address: string; city: string; state: string; zip: string; phone: string; timezone: string };
  chosen: string | null;
  storeDefault: { id: string; name: string } | null;
  /** preview: the menu's first slide (null on an empty menu, or from a server before cards had pictures) */
  menus: { id: string; name: string; scope: "franchise" | "store"; updated_at: string; slides?: number; preview?: Slide | null; screen?: ScreenFormat | null }[];
  app: { versionCode: number; versionName: string } | null;
}
type Panel = "tiles" | "editor" | "menus" | "store" | "settings" | "update" | "about" | "privacy";

/**
 * The TV's Home screen, opened with Back, OK or Menu on the remote: show the menu, choose which menu this TV shows,
 * the store's details, settings, about, privacy and updating the TV app. Driven with the remote's arrows and OK.
 */
export function Home({ config, offline, lastOk, backRef, autoUpdate = 0, onClose, onChosen }: {
  config: Config; offline: boolean; lastOk: number | null;
  /** non-zero when the website asked this TV to update its app: open Update and start it */
  autoUpdate?: number;
  /** Back on the remote: true when Home handled it (closed a panel), false to close Home */
  backRef: MutableRefObject<() => boolean>;
  onClose: () => void; onChosen: () => void;
}) {
  const [panel, setPanel] = useState<Panel>(autoUpdate ? "update" : "tiles");
  useEffect(() => { if (autoUpdate) setPanel("update"); }, [autoUpdate]);
  const [data, setData] = useState<HomeData | null>(null);
  const [loadError, setLoadError] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const editorBack = useRef<() => boolean>(() => false);
  const panelRef = useRef(panel);
  panelRef.current = panel;

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const res = await fetch("/api/device/home", { headers: { authorization: `Bearer ${ls.get(TOKEN_KEY)}` }, cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setData(await res.json());
    } catch {
      setLoadError("Can't reach Boardly right now. The menu keeps showing; try again when the internet is back.");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Back closes the open panel first, then Home
  backRef.current = () => {
    if (panel === "editor" && editorBack.current()) return true;
    if (panel !== "tiles") { setPanel("tiles"); return true; }
    return false;
  };

  // the remote: arrows move between buttons, OK presses; nothing pressed for a while -> back to the menu
  useEffect(() => {
    const reset = () => { clearTimeout(idle.current); idle.current = setTimeout(onClose, panelRef.current === "editor" ? EDITOR_IDLE_MS : IDLE_MS); };
    const key = (e: KeyboardEvent) => {
      reset();
      const dir = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" }[e.key] as Dir | undefined;
      if (!dir || !root.current) return;
      // typing: left and right move the cursor, not the focus
      const t = e.target as HTMLElement | null;
      if (t?.tagName === "INPUT" && (dir === "left" || dir === "right")) return;
      e.preventDefault();
      // a carousel (data-row): ← → go to the card before or after, never off to a button that happens to be nearer
      const row = t?.closest<HTMLElement>("[data-row]");
      if (row && t && (dir === "left" || dir === "right")) {
        const cards = [...row.querySelectorAll<HTMLElement>("[data-nav]:not(:disabled)")];
        cards[cards.indexOf(t) + (dir === "right" ? 1 : -1)]?.focus({ preventScroll: true });
        return;
      }
      const scroller = root.current.querySelector<HTMLElement>("[data-scroll]");
      if (scroller && (dir === "up" || dir === "down") && !scroller.querySelector("[data-nav]")) {
        scroller.scrollBy({ top: dir === "down" ? 240 : -240, behavior: "smooth" });
        return;
      }
      moveFocus(root.current, dir);
    };
    reset();
    window.addEventListener("keydown", key);
    return () => { clearTimeout(idle.current); window.removeEventListener("keydown", key); };
  }, [onClose]);
  useEffect(() => {
    clearTimeout(idle.current);
    if (panel === "update") return;
    idle.current = setTimeout(onClose, panel === "editor" ? EDITOR_IDLE_MS : IDLE_MS);
  }, [panel, onClose]);

  // focus the first button of each panel, so OK works straight away (without stealing focus if the user already moved)
  useEffect(() => {
    const t = setTimeout(() => {
      const cur = document.activeElement as HTMLElement | null;
      if (cur && root.current?.contains(cur) && cur.hasAttribute("data-nav")) return;
      root.current?.querySelector<HTMLElement>("[data-nav][data-first]")?.focus()
        ?? root.current?.querySelector<HTMLElement>("[data-nav]")?.focus();
    }, 30);
    return () => clearTimeout(t);
  }, [panel, data]);

  const showing = data
    ? (data.chosen ? data.menus.find((m) => m.id === data.chosen)?.name : data.storeDefault?.name) ?? "No menu chosen"
    : null;
  const store = data?.store;
  const title: Record<Panel, string> = { tiles: "", editor: "Editor", menus: "Choose the menu", store: "Store", settings: "Settings", update: "Update the app", about: "About", privacy: "Privacy" };

  return (
    <div className="tv-home" role="dialog" aria-label="Boardly">
      <TvStage>
        <div className="th" ref={root}>
          {panel === "editor" ? <Editor backRef={editorBack} onExit={() => setPanel("tiles")} onSaved={onChosen} /> : <>
          <header className="th-top">
            <div className="th-brand"><span className="th-mark">B</span>Boardly</div>
            <div className="th-where">
              <b>{store?.name ?? config.locationName}</b>
              <span>{[store?.franchise, `Screen “${data?.screen.name ?? config.screenName}”`].filter(Boolean).join(" · ")}</span>
            </div>
            <div className={`th-net${offline ? " off" : ""}`}><i />{offline ? "Not connected" : "Connected"}</div>
          </header>

          {panel === "tiles" ? (
            <div className="th-grid">
              <button className="th-tile th-main" data-nav data-first onClick={onClose}>
                <Icon d="M8 5v14l11-7z" />
                <span className="th-tile-label">Show the menu</span>
                <span className="th-tile-sub">{showing ? `Now showing: ${showing}` : "Back to the menu board"}</span>
              </button>
              <button className="th-tile th-edit" data-nav onClick={() => setPanel("editor")}>
                <Icon d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                <span className="th-tile-label">Editor</span>
                <span className="th-tile-sub">AI assistant and seasonal looks</span>
              </button>
              <Tile icon="M4 6h16M4 12h16M4 18h10" label="Choose the menu" sub="Pick what this TV shows" onClick={() => setPanel("menus")} />
              <Tile icon="M4 10V5h16v5M3 10l1.5 4h15L21 10M5 14v6h14v-6" label="Store" sub="This store's details" onClick={() => setPanel("store")} />
              <Tile icon="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" label="Settings" sub="Server, power cuts, restart" onClick={() => setPanel("settings")} />
              <Tile icon="M12 3v12M7 10l5 5 5-5M5 21h14" label="Update the app" sub={updateSub(data)} onClick={() => setPanel("update")} />
              <Tile icon="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01" label="About" sub="Versions and this device" onClick={() => setPanel("about")} />
              <Tile icon="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" label="Privacy" sub="What Boardly keeps" onClick={() => setPanel("privacy")} />
            </div>
          ) : (
            <section className={`th-panel${panel === "menus" ? " wide" : ""}`}>
              <h2>{title[panel]}</h2>
              {panel === "menus" && <MenusPanel data={data} loadError={loadError} onRetry={load} onChosen={onChosen} />}
              {panel === "store" && <StorePanel data={data} config={config} loadError={loadError} />}
              {panel === "settings" && <SettingsPanel onClose={onClose} />}
              {panel === "update" && <UpdatePanel data={data} loadError={loadError} auto={autoUpdate} />}
              {panel === "about" && <AboutPanel data={data} config={config} lastOk={lastOk} />}
              {panel === "privacy" && <div className="th-scroll th-text" data-scroll><PrivacyText /></div>}
            </section>
          )}

          <footer className="th-foot">
            {panel === "tiles" ? "Use the arrows and OK on the remote. Back returns to the menu." : "Back returns to Home."}
            {" "}The menu comes back by itself after 2 minutes.
          </footer>
          </>}
        </div>
      </TvStage>
    </div>
  );
}

function updateSub(data: HomeData | null) {
  const a = appInfo();
  if (!a) return "Install the new app once";
  if (data?.app && data.app.versionCode > a.versionCode) return `Version ${data.app.versionName} is ready`;
  return `Version ${a.versionName}`;
}

function Tile({ icon, label, sub, onClick }: { icon: string; label: string; sub: string; onClick: () => void }) {
  return (
    <button className="th-tile" data-nav onClick={onClick}>
      <Icon d={icon} />
      <span className="th-tile-label">{label}</span>
      <span className="th-tile-sub">{sub}</span>
    </button>
  );
}
const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);

function MenusPanel({ data, loadError, onRetry, onChosen }: { data: HomeData | null; loadError: string; onRetry: () => void; onChosen: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  if (!data) return <Waiting error={loadError} onRetry={onRetry} />;
  async function choose(menuId: string | null) {
    setBusy(menuId ?? "default"); setError("");
    try {
      const res = await fetch("/api/device/menu", {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${ls.get(TOKEN_KEY)}` },
        body: JSON.stringify({ menuId }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Couldn't change the menu");
      onChosen();
    } catch (e: any) {
      setError(e.message === "Failed to fetch" ? "Can't reach Boardly right now. Try again when the internet is back." : e.message);
      setBusy(null);
    }
  }
  const def = data.storeDefault ? data.menus.find((m) => m.id === data.storeDefault!.id) : undefined;
  const slides = (n?: number) => (n && n > 1 ? ` · ${n} slides` : "");
  const cards: { id: string | null; name: string; sub: string; sub2: string; preview?: Slide | null; screen?: ScreenFormat | null }[] = [
    { id: null, name: "Store default", sub: data.storeDefault ? `Now: ${data.storeDefault.name}` : "The Boardly logo", sub2: "Follows the store if it changes", preview: data.storeDefault ? def?.preview : BOARDLY_SLIDE, screen: def?.screen },
    ...data.menus.map((m) => ({ id: m.id, name: m.name, sub: m.scope === "franchise" ? "Shared with every store" : "This store's own", sub2: `Updated ${when(m.updated_at)}${slides(m.slides)}`, preview: m.preview, screen: m.screen })),
  ];
  return (
    <>
      <p className="th-lead">Press <b>→</b> for the next menu and <b>OK</b> to show it on this TV.</p>
      {error && <p className="th-error">{error}</p>}
      {data.menus.length === 0 && <p className="th-lead">There are no menus yet. Create one on the Boardly website.</p>}
      <Carousel cards={cards} chosen={data.chosen} busy={busy} onChoose={choose} />
    </>
  );
}

/** One big card at a time, the ones before and after peeking in at the sides; ← → move, OK picks. */
function Carousel({ cards, chosen, busy, onChoose }: {
  cards: { id: string | null; name: string; sub: string; sub2: string; preview?: Slide | null; screen?: ScreenFormat | null }[];
  chosen: string | null; busy: string | null; onChoose: (id: string | null) => void;
}) {
  const start = Math.max(0, cards.findIndex((c) => c.id === chosen));
  const [at, setAt] = useState(start);
  // keep the card with focus in the middle
  const { track, center } = useCenteredTrack(start);
  return (
    <div className="th-carousel">
      <div className="th-track" ref={track} data-row>
        {cards.map((c, i) => {
          const on = c.id === chosen, key = c.id ?? "default";
          return (
            <button key={key} className={`th-card${on ? " on" : ""}${i === at ? " at" : ""}`} data-nav data-first={i === start ? "" : undefined}
              disabled={busy !== null} onFocus={() => { setAt(i); center(i); }} onClick={() => onChoose(c.id)}>
              <span className="th-card-pic">
                {c.preview ? <CardPic slide={c.preview} screen={c.screen} /> : <span className="th-card-empty">No slides yet</span>}
                {(on || busy === key) && <span className="th-card-badge">{busy === key ? "Switching…" : "Showing now"}</span>}
              </span>
              <span className="th-card-body">
                <span className="th-card-name">{c.name}</span>
                <span className="th-card-sub">{c.sub}</span>
                {c.sub2 && <span className="th-card-sub">{c.sub2}</span>}
              </span>
            </button>
          );
        })}
      </div>
      {at > 0 && <span className="th-peek left" aria-hidden>‹</span>}
      {at < cards.length - 1 && <span className="th-peek right" aria-hidden>›</span>}
      <div className="th-dots" aria-hidden>
        {cards.map((c, i) => <span key={c.id ?? "default"} className={i === at ? "on" : ""} />)}
        <span className="th-count">{at + 1} of {cards.length}</span>
      </div>
    </div>
  );
}

/** A card's picture, drawn once: moving the remote re-renders the carousel, not every menu in it. */
const CardPic = memo(function CardPic({ slide, screen }: { slide: Slide; screen?: ScreenFormat | null }) {
  return <MenuThumb slide={slide} screen={screen} w={CARD_W} />;
});

function StorePanel({ data, config, loadError }: { data: HomeData | null; config: Config; loadError: string }) {
  const s = data?.store;
  return (
    <div className="th-facts">
      <Fact k="Store" v={s?.name ?? config.locationName} />
      {s?.franchise && <Fact k="Franchise" v={s.franchise} />}
      {s && <Fact k="Address" v={[s.address, [s.city, s.state].filter(Boolean).join(", "), s.zip].filter(Boolean).join(" · ") || "Not entered"} />}
      {s && <Fact k="Phone" v={s.phone || "Not entered"} />}
      {s && <Fact k="Time zone" v={s.timezone.replace(/_/g, " ")} />}
      <Fact k="This screen" v={data?.screen.name ?? config.screenName} />
      {!data && loadError && <p className="th-lead">{loadError}</p>}
      <p className="th-lead">Store details are changed on the Boardly website.</p>
    </div>
  );
}

function SettingsPanel({ onClose }: { onClose: () => void }) {
  const n = native(), info = appInfo();
  return (
    <div className="th-list">
      {n?.changeServer && (
        <button className="th-row" data-nav data-first onClick={() => n.changeServer!()}>
          <span className="th-row-name">Boardly server</span><span className="th-row-sub">{location.host}</span>
        </button>
      )}
      {n?.powerCutSetting && info?.needsPowerCut && (
        <button className="th-row" data-nav onClick={() => n.powerCutSetting!()}>
          <span className="th-row-name">Come back after a power cut</span><span className="th-row-sub">Turn on “Display over other apps” for Boardly</span>
        </button>
      )}
      <button className="th-row" data-nav data-first={n?.changeServer ? undefined : ""} onClick={() => location.reload()}>
        <span className="th-row-name">Restart the player</span><span className="th-row-sub">Reloads the menu board</span>
      </button>
      <button className="th-row" data-nav onClick={onClose}>
        <span className="th-row-name">Show the menu</span><span className="th-row-sub">Back to the menu board</span>
      </button>
      {!n?.changeServer && <p className="th-lead">More settings come with the newest Boardly TV app (see Update the app).</p>}
    </div>
  );
}

function UpdatePanel({ data, loadError, auto = 0 }: { data: HomeData | null; loadError: string; auto?: number }) {
  const n = native(), info = appInfo();
  const [status, setStatus] = useState<{ state: string; message: string; pct?: number } | null>(null);
  useEffect(() => {
    const w = window as unknown as { boardlyUpdateStatus?: (s: unknown) => void };
    w.boardlyUpdateStatus = (s) => setStatus(typeof s === "string" ? JSON.parse(s) : (s as any));
    return () => { delete w.boardlyUpdateStatus; };
  }, []);
  // asked from the website: start as soon as we know there is a newer app (once per request)
  const started = useRef(0);
  useEffect(() => {
    const i = appInfo(), nn = native();
    if (!auto || started.current === auto || !i || !nn?.installUpdate || !data?.app || data.app.versionCode <= i.versionCode) return;
    started.current = auto;
    setStatus({ state: "downloading", message: "Updating, as asked from the Boardly website… Downloading", pct: 0 });
    nn.installUpdate(`${location.origin}/tv`);
  }, [auto, data]);
  const latest = data?.app;
  if (!info || !n?.installUpdate) {
    return (
      <div className="th-facts">
        <p className="th-lead">This TV has an older Boardly app (0.3 or earlier) that can&apos;t update itself. Install the new one once — from
          then on this screen updates it with one button:</p>
        <ol className="th-steps">
          <li>On the TV, open the free <b>Downloader</b> app.</li>
          <li>Type <b>{location.host}/tv</b> and choose <b>Install</b>. The TV stays connected and keeps its menu.</li>
        </ol>
        <p className="th-lead">Or update every TV at once from a computer at the store with the Boardly Helper.</p>
      </div>
    );
  }
  const newer = !!latest && latest.versionCode > info.versionCode;
  const busy = status && /^(downloading|installing|confirm)$/.test(status.state);
  const start = () => { setStatus({ state: "downloading", message: "Downloading…", pct: 0 }); n.installUpdate!(`${location.origin}/tv`); };
  return (
    <div className="th-facts">
      <Fact k="This TV" v={`Boardly ${info.versionName}`} />
      <Fact k="Newest" v={latest ? `Boardly ${latest.versionName}` : loadError ? "Can't check right now" : "Checking…"} />
      {newer ? (
        <button className="th-cta" data-nav data-first disabled={!!busy} onClick={start}>
          {busy ? status!.message : `Update to ${latest!.versionName}`}
        </button>
      ) : latest ? <p className="th-lead th-ok">This TV has the newest Boardly app.</p> : null}
      {status && (
        <p className={`th-lead${status.state === "error" ? " th-error" : ""}`}>
          {status.message}{typeof status.pct === "number" && status.state === "downloading" ? ` ${status.pct}%` : ""}
        </p>
      )}
      <p className="th-lead">Menus and prices update by themselves; the app only needs updating now and then. Android asks you to confirm with
        <b> Install</b> — press OK on the remote. The TV stays connected and comes back to the menu.</p>
    </div>
  );
}

function AboutPanel({ data, config, lastOk }: { data: HomeData | null; config: Config; lastOk: number | null }) {
  const info = appInfo();
  const device = info ? `${info.manufacturer} ${info.model} · Android ${info.android}` : browserName();
  return (
    <div className="th-facts">
      <Fact k="Boardly TV app" v={info ? info.versionName : "0.3 or earlier"} />
      <Fact k="Menu player" v={PLAYER_VERSION} />
      <Fact k="Device" v={device} />
      <Fact k="Screen" v={data?.screen.name ?? config.screenName} />
      <Fact k="Server" v={location.host} />
      <Fact k="Last connected" v={lastOk ? new Date(lastOk).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "Not since the TV started"} />
      <p className="th-lead">Boardly digital menu boards.</p>
    </div>
  );
}

const Fact = ({ k, v }: { k: string; v: ReactNode }) => <div className="th-fact"><span>{k}</span><b>{v}</b></div>;
function Waiting({ error, onRetry }: { error: string; onRetry: () => void }) {
  return error ? (
    <div className="th-list"><p className="th-lead">{error}</p><button className="th-row" data-nav data-first onClick={onRetry}><span className="th-row-name">Try again</span></button></div>
  ) : <p className="th-lead">Loading…</p>;
}
const when = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
function browserName() {
  const ua = navigator.userAgent;
  return /Android/.test(ua) ? `Android ${/Android ([\d.]+)/.exec(ua)?.[1] ?? ""}`.trim() : /CrOS/.test(ua) ? "ChromeOS" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Browser";
}

type Dir = "up" | "down" | "left" | "right";
/** Spatial navigation for the remote: the nearest button in the direction pressed. */
function moveFocus(root: HTMLElement, dir: Dir) {
  // a dialog on top (data-trap) keeps the remote inside it
  const scope = root.querySelector<HTMLElement>("[data-trap]") ?? root;
  const items = [...scope.querySelectorAll<HTMLElement>("[data-nav]:not(:disabled)")];
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || !items.includes(cur)) { items[0]?.focus(); return; }
  const a = cur.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best: HTMLElement | null = null, bestScore = Infinity;
  for (const el of items) {
    if (el === cur) continue;
    const b = el.getBoundingClientRect();
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    const dx = bx - ax, dy = by - ay;
    const ok = dir === "up" ? dy < -4 : dir === "down" ? dy > 4 : dir === "left" ? dx < -4 : dx > 4;
    if (!ok) continue;
    const vertical = dir === "up" || dir === "down";
    const along = vertical ? Math.abs(dy) : Math.abs(dx);
    // sideways: 0 while the two overlap (a tall tile next to two rows reaches both), else the gap between them
    const gap = vertical ? Math.max(0, b.left - a.right, a.left - b.right) : Math.max(0, b.top - a.bottom, a.top - b.bottom);
    const score = along + gap * 2 + (vertical ? Math.abs(dx) : Math.abs(dy)) * 0.05;
    // near-ties go to the earlier button (top row first, reading order)
    if (score < bestScore - 8) { bestScore = score; best = el; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: "nearest" }); }
}
