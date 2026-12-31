import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { analytics } from "@/lib/analytics";
import { AnalyticsHead } from "@/components/AnalyticsHead";
import { ago, bytes, duration, money, when } from "@/lib/say";
import { Section, StatusPill, Tile, Tiles } from "@/components/page";
import { fmtTokens } from "@/components/AiUsage";
import { UptimeScorecard } from "@/components/GrowthTools";

export const dynamic = "force-dynamic";

/** The operator's view of Boardly: every store and TV, outages, TV app versions, AI cost and the platform (admins). */
export default async function AnalyticsPage() {
  const u = await requireUser();
  if (u.role !== "platform_admin") notFound();
  const a = await analytics();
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

  return (
    <>
      <AnalyticsHead on="stores" />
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
            {unpricedModels > 0 && <li><StatusPill tone="none">AI prices</StatusPill><span>{unpricedModels} AI model{unpricedModels === 1 ? " has" : "s have"} no price yet, so their cost isn&apos;t counted. Add them on the <Link className="link" href="/admin/analytics/ai">AI tab</Link>.</span></li>}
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

      <UptimeScorecard />

      <Section title="TV app" sub={a.latestApp ? `The newest Boardly TV app is ${a.latestApp.versionName}. Menus and the player update by themselves; the app itself updates from each TV's Home screen.` : undefined}>
        {a.apps.length === 0 ? <p className="muted">No TVs connected yet.</p> : (
          <ul className="kv-list">
            {a.apps.map((x) => (
              <li key={x.app_version}><span>{x.app_version ? `Boardly ${x.app_version}` : "0.3 or older"}{x.app_version === a.latestApp?.versionName ? " (newest)" : ""}</span><b>{x.tvs} TV{x.tvs === 1 ? "" : "s"}</b></li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Platform">
        <ul className="kv-list">
          <li><span>Uploaded pictures and videos</span><b>{a.platform.uploads.files} files · {bytes(a.platform.uploads.bytes)}</b></li>
          <li><span>Menus · logins</span><b>{t.menus} · {t.logins}</b></li>
          <li><span>Running version</span><b>{a.platform.commit || "local"} · player {a.platform.player}</b></li>
          <li><span>Where it runs</span><b>{a.platform.hosted ? "Render (online)" : "This computer"} · {a.platform.database}</b></li>
        </ul>
      </Section>
    </>
  );
}
