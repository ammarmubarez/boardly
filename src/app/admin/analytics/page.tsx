import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { analytics } from "@/lib/analytics";
import { PROVIDER_NAME, type Provider } from "@/lib/ai-providers";
import { PageHead, Section, StatusPill, Tile, Tiles } from "@/components/page";
import { fmtTokens } from "@/components/AiUsage";
import { AiPrices } from "@/components/AiPrices";
import { usage } from "@/lib/usage";

export const dynamic = "force-dynamic";

/** The operator's view of Boardly: every store and TV, outages, TV app versions, AI cost and the platform (admins). */
export default async function AnalyticsPage() {
  const u = await requireUser();
  if (u.role !== "platform_admin") notFound();
  const a = await analytics();
  const render = (await usage()).find((m) => m.key === "render")!;
  const t = a.totals;
  const priced = a.ai.filter((r) => r.cost !== null);
  const aiCost = priced.reduce((s, r) => s + r.cost!, 0);
  const unpricedModels = a.models.filter((m) => m.input_per_m === null).length;
  const aiByStore = new Map<string, { cost: number; tokens: number; unpriced: boolean }>();
  for (const r of a.ai) {
    const k = r.location_id ?? `org:${r.org_id}`;
    const e = aiByStore.get(k) ?? { cost: 0, tokens: 0, unpriced: false };
    e.tokens += r.input + r.output; if (r.cost === null) e.unpriced = true; else e.cost += r.cost;
    aiByStore.set(k, e);
  }
  const oldApps = a.apps.filter((x) => !x.app_version || (a.latestApp && x.app_version !== a.latestApp.versionName)).reduce((s, x) => s + x.tvs, 0);
  const noMenu = a.stores.filter((s) => !s.has_menu);
  const attention = a.offline.length + (oldApps ? 1 : 0) + noMenu.length + (t.unpaired ? 1 : 0) + (unpricedModels ? 1 : 0);
  const dbPct = Math.min(100, (a.platform.dbBytes / (a.platform.dbLimitMb * 1048576)) * 100);
  const out = a.platform.dataOut, outLimit = out.limitGb * 1073741824;
  const outPct = Math.min(100, (out.month / outLimit) * 100);
  const nowUtc = new Date(), monthDays = new Date(Date.UTC(nowUtc.getUTCFullYear(), nowUtc.getUTCMonth() + 1, 0)).getUTCDate();
  const outEnd = out.month + out.perDay * (monthDays - nowUtc.getUTCDate() + 1 - (nowUtc.getUTCHours() * 60 + nowUtc.getUTCMinutes()) / 1440);

  return (
    <>
      <PageHead title="Analytics" sub="How every store and TV is doing, and what it takes to run Boardly. Only the Boardly team sees this page." />
      <Tiles>
        <Tile label="Franchises · stores" value={`${t.franchises} · ${t.stores}`} />
        <Tile label="TVs online now" value={`${t.online} of ${t.tvs}`} tone={t.online === t.tvs ? "ok" : undefined} />
        <Tile label="TVs offline now" value={a.offline.length} tone={a.offline.length ? "bad" : "ok"} />
        <Tile label="AI this month (estimate)" value={priced.length || !a.ai.length ? money(aiCost) : "Add prices"} />
        <Tile label="Changes this week" value={t.changes7} />
      </Tiles>

      <Section title="Needs attention" sub={attention ? undefined : "Nothing right now: every TV is online and up to date."}>
        {attention > 0 && (
          <ul className="attn">
            {a.offline.slice(0, 8).map((s) => (
              <li key={s.id}><StatusPill tone="off">Offline</StatusPill>
                <span><b>{s.name}</b> at <Link className="link" href={`/admin/locations/${s.store_id}`}>{s.store}</Link> ({s.franchise}) — {s.last_seen_at ? <>last seen <span suppressHydrationWarning>{ago(s.last_seen_at)}</span></> : "never connected"}. It keeps showing its saved menu if it&apos;s on.</span></li>
            ))}
            {a.offline.length > 8 && <li className="more">and {a.offline.length - 8} more offline TVs — see Stores below.</li>}
            {oldApps > 0 && <li><StatusPill tone="wait">Update</StatusPill><span><b>{oldApps} TV{oldApps === 1 ? "" : "s"}</b> {oldApps === 1 ? "has" : "have"} an older TV app. TVs with 0.4 or newer update from their Home screen (Back on the remote → Update the app); older ones need the new app installed once (Downloader → <code>/tv</code>, or the Boardly Helper).</span></li>}
            {noMenu.slice(0, 5).map((s) => <li key={s.id}><StatusPill tone="wait">No menu</StatusPill><span><Link className="link" href={`/admin/locations/${s.id}`}>{s.name}</Link> ({s.franchise}) has no default menu, so new TVs there show nothing.</span></li>)}
            {noMenu.length > 5 && <li className="more">and {noMenu.length - 5} more stores with no default menu.</li>}
            {t.unpaired > 0 && <li><StatusPill tone="none">Waiting</StatusPill><span><b>{t.unpaired} screen{t.unpaired === 1 ? "" : "s"}</b> added in the dashboard but no TV connected yet.</span></li>}
            {unpricedModels > 0 && <li><StatusPill tone="none">AI prices</StatusPill><span>{unpricedModels} AI model{unpricedModels === 1 ? " has" : "s have"} no price yet, so their cost isn&apos;t counted. Add them under AI usage below.</span></li>}
          </ul>
        )}
      </Section>

      <Section title="Stores" sub="TVs, internet outages and changes over the last 7 days, and AI this month.">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Store</th><th>TVs online</th><th>Outages (7 days)</th><th>TV app</th><th>Changes (7 days)</th><th>Last change</th><th className="num">AI this month</th></tr></thead>
            <tbody>
              {a.stores.map((s) => {
                const ai = aiByStore.get(s.id);
                return (
                  <tr key={s.id}>
                    <td><Link className="rowlink" href={`/admin/locations/${s.id}`}>{s.name}</Link><small className="sub">{s.franchise}</small></td>
                    <td>{s.tvs ? <StatusPill tone={s.online === s.tvs ? "on" : s.online ? "wait" : "off"}>{s.online} of {s.tvs}</StatusPill> : <span className="muted">No TVs</span>}</td>
                    <td>{s.outages7 ? <>{s.outages7} · {duration(s.outage_secs7)}</> : <span className="muted">None</span>}</td>
                    <td>{!s.tvs ? "—" : s.old_app ? <span className="warn-text">0.3 or older</span> : s.min_app ? (a.latestApp && s.min_app < a.latestApp.versionCode ? <span className="warn-text">{s.min_app_name}</span> : s.min_app_name) : "—"}</td>
                    <td>{s.changes7 || <span className="muted">0</span>}</td>
                    <td suppressHydrationWarning>{s.last_change ? ago(s.last_change) : <span className="muted">Never</span>}</td>
                    <td className="num">{ai ? <>{ai.unpriced && !ai.cost ? fmtTokens(ai.tokens) + " tokens" : money(ai.cost)}</> : <span className="muted">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="TV outages" sub="The last 30 days. “No internet” means the TV was on but couldn't reach Boardly — it kept showing its saved menu. “Switched off” means it didn't check in at all.">
        {a.outages.length === 0 ? <p className="muted">No outages in the last 30 days.</p> : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Started</th><th>Store</th><th>TV</th><th>What</th><th className="num">How long</th></tr></thead>
              <tbody>
                {a.outages.slice(0, 25).map((o, i) => (
                  <tr key={i}>
                    <td suppressHydrationWarning>{when(o.started_at)}</td>
                    <td>{o.store}<small className="sub">{o.franchise}</small></td>
                    <td>{o.screen}</td>
                    <td>{o.kind === "no_connection" ? <StatusPill tone="wait">No internet</StatusPill> : <StatusPill tone="none">Switched off</StatusPill>}</td>
                    <td className="num">{duration((new Date(o.ended_at).getTime() - new Date(o.started_at).getTime()) / 1000)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {a.outages.length > 25 && <p className="muted small">Showing the latest 25 of {a.outages.length} outages.</p>}
          </div>
        )}
      </Section>

      {a.credits && (
        <Section title="Boardly AI this month" sub="Stores without their own AI key use Boardly's, up to what's included with their screens. Unused AI doesn't carry over. Costs are estimates from the model prices below (a model with no price counts at a high guess).">
          <Tiles>
            <Tile label="Included this month" value={money(a.credits.included)} />
            <Tile label="Used on Boardly's key" value={`${money(a.credits.used)}${a.credits.included ? ` (${Math.round((a.credits.used / a.credits.included) * 100)}%)` : ""}`} />
            <Tile label="Stores on Boardly AI" value={a.credits.stores} />
            <Tile label="Used up" value={a.credits.usedUp.length} tone={a.credits.usedUp.length ? "bad" : undefined} />
          </Tiles>
          {a.credits.usedUp.length > 0 && <p className="muted small">Used up: {a.credits.usedUp.map((x) => `${x.franchise} · ${x.name}`).join(", ")}. Add extra on the franchise&apos;s AI assistant tab.</p>}
        </Section>
      )}

      <Section title="AI usage this month" sub="Each store pays its AI provider with its own key, or uses Boardly's within its monthly AI. Costs here are estimates from the prices below; the provider's billing page has the exact amount.">
        {a.ai.length === 0 ? <p className="muted">No AI requests this month.</p> : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Store</th><th>Model</th><th className="num">Requests</th><th className="num">Tokens in</th><th className="num">Tokens out</th><th className="num">Estimated cost</th></tr></thead>
              <tbody>
                {a.ai.map((r, i) => (
                  <tr key={i}>
                    <td>{r.store}<small className="sub">{r.franchise}</small></td>
                    <td>{PROVIDER_NAME[r.provider as Provider] ?? r.provider} · {r.model}</td>
                    <td className="num">{r.calls.toLocaleString("en-US")}</td>
                    <td className="num">{fmtTokens(r.input)}</td>
                    <td className="num">{fmtTokens(r.output)}</td>
                    <td className="num">{r.cost === null ? <span className="muted">No price</span> : money(r.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <h3 className="sub-h">Prices per model</h3>
        <p className="muted small">Dollars per million tokens, from each provider&apos;s price list (Anthropic, OpenAI and Google publish them). Leave both empty to remove a price.</p>
        <AiPrices models={a.models.map((m) => ({ model: m.model, provider: PROVIDER_NAME[m.provider as Provider] ?? m.provider, input: m.input_per_m, output: m.output_per_m }))} />
      </Section>

      <Section title="TV app" sub={a.latestApp ? `The newest Boardly TV app is ${a.latestApp.versionName}. Menus and the player update by themselves; the app itself updates from each TV's Home screen.` : undefined}>
        {a.apps.length === 0 ? <p className="muted">No TVs connected yet.</p> : (
          <ul className="kv">
            {a.apps.map((x) => (
              <li key={x.app_version}><span>{x.app_version ? `Boardly ${x.app_version}` : "0.3 or older"}{x.app_version === a.latestApp?.versionName ? " (newest)" : ""}</span><b>{x.tvs} TV{x.tvs === 1 ? "" : "s"}</b></li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Platform">
        <ul className="kv">
          <li><span>Database</span><b>{bytes(a.platform.dbBytes)} of {a.platform.dbLimitMb >= 1024 ? `${a.platform.dbLimitMb / 1024} GB` : `${a.platform.dbLimitMb} MB`}
            <span className="meter" aria-hidden><i style={{ width: `${dbPct}%` }} className={dbPct > 80 ? "hot" : ""} /></span></b></li>
          <li><span>Render data out this month</span><b>{bytes(render.used)} of {bytes(render.limit)}
            <span className="meter" aria-hidden><i style={{ width: `${Math.min(100, render.pct)}%` }} className={render.pct >= 80 ? "hot" : ""} /></span></b></li>
          <li><span>Supabase data out this month</span><b>{bytes(out.month)} of {out.limitGb} GB
            <span className="meter" aria-hidden><i style={{ width: `${outPct}%` }} className={outEnd > outLimit * 0.8 ? "hot" : ""} /></span></b></li>
          <li><span>Data out lately</span><b>{out.perDay ? `about ${bytes(out.perDay)} a day · ${bytes(outEnd)} by the month's end` : "nothing counted yet"}</b></li>
          <li><span>Uploaded pictures and videos</span><b>{a.platform.uploads.files} files · {bytes(a.platform.uploads.bytes)}</b></li>
          <li><span>Menus · logins</span><b>{t.menus} · {t.logins}</b></li>
          <li><span>Running version</span><b>{a.platform.commit || "local"} · player {a.platform.player}</b></li>
          <li><span>Where it runs</span><b>{a.platform.hosted ? "Render (online)" : "This computer"} · {a.platform.database}</b></li>
        </ul>
        <p className="muted small">The limits are Render&apos;s Hobby workspace (5 GB sent a month; set <code>RENDER_DATA_OUT_GB</code>, Pro: 25) and Supabase&apos;s free plan: 500 MB of database and 5 GB of data out a month. After upgrading, set <code>DB_LIMIT_MB</code> (Pro: 8192) and <code>DB_EGRESS_LIMIT_GB</code> (Pro: 250) on Render.
          Data out is what Boardly reads from the database (TV check-ins, menus, pictures and videos), counted by Boardly{out.since ? ` since ${out.since}` : ""}; Supabase&apos;s own count also includes a little for the connection itself. Months start on the 1st (UTC).</p>
      </Section>
    </>
  );
}

const money = (n: number) => (n < 0.01 && n > 0 ? "< $0.01" : `$${n.toFixed(2)}`);
function bytes(n: number) {
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`;
  if (n >= 1048576) return `${(n / 1048576).toFixed(n >= 104857600 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}
function duration(secs: number) {
  const m = Math.round(secs / 60);
  if (m < 60) return `${Math.max(1, m)} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return h < 24 ? `${h} h${r ? ` ${r} min` : ""}` : `${Math.floor(h / 24)} d ${h % 24} h`;
}
function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
