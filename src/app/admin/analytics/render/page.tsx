import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { usage, usageDays } from "@/lib/usage";
import { serverStats } from "@/lib/server-stats";
import { renderConnected, syncRender } from "@/lib/render-api";
import { AnalyticsHead } from "@/components/AnalyticsHead";
import { Chart } from "@/components/Chart";
import { UsageMeter } from "@/components/Usage";
import { Section, StatusPill, Tile, Tiles } from "@/components/page";
import { ago, bytes, duration, when } from "@/lib/say";

export const dynamic = "force-dynamic";

const DEPLOY: Record<string, ["on" | "off" | "wait" | "none", string]> = {
  live: ["on", "Live"], deactivated: ["none", "Replaced"], canceled: ["none", "Canceled"],
  build_failed: ["off", "Build failed"], update_failed: ["off", "Failed"], pre_deploy_failed: ["off", "Failed"],
  created: ["wait", "Starting"], queued: ["wait", "Waiting"], build_in_progress: ["wait", "Building"], update_in_progress: ["wait", "Going live"], pre_deploy_in_progress: ["wait", "Going live"],
};

/** Render: the server Boardly runs on (admins). */
export default async function RenderAnalyticsPage() {
  const u = await requireUser();
  if (u.role !== "platform_admin") notFound();
  const [meters, s, info] = await Promise.all([usage(), serverStats(), syncRender()]);
  const days = await usageDays();
  const hosted = !!process.env.RENDER, connected = renderConnected() && !info?.error;
  const day = s.hours.slice(-24);
  const requests = day.reduce((t, h) => t + h.requests, 0), errors = day.reduce((t, h) => t + h.errors, 0);
  const wait = requests ? day.reduce((t, h) => t + (h.wait ?? 0) * h.requests, 0) / requests : null;
  const cpu = day.length ? day.reduce((t, h) => t + h.cpu, 0) / day.length : null;
  // every hour of the last week, so a gap (the server was off) shows as one
  const by = new Map(s.hours.map((h) => [h.hour, h]));
  const hours: string[] = [];
  if (s.hours.length) for (let t = Date.parse(s.hours[0].hour); t <= Date.now(); t += 3600_000) hours.push(new Date(t).toISOString());
  if (hours.length > 2) hours.pop(); // the hour still going on would look like a drop
  // Boardly started counting what goes to the database later than the rest: say so while this month has days without it
  const since = days.find((d) => d.other > 0)?.day, month = new Date().toISOString().slice(0, 7);
  const partial = !connected && hosted && since && days.some((d) => d.day.startsWith(month) && d.day < since) ? since : "";
  const line = (f: (h: (typeof s.hours)[number]) => number | null) => hours.map((at) => { const h = by.get(at); return { at, values: [h ? f(h) : null] }; });
  return (
    <>
      <AnalyticsHead on="render" actions={hosted ? <a className="btn secondary" href="https://dashboard.render.com" target="_blank" rel="noreferrer">Open Render</a> : undefined} />
      {info?.error && <div className="notice">{info.error} Until then these are the last numbers it gave, and Boardly&apos;s own.</div>}
      <Tiles>
        <Tile label="Server" value="Running" tone="ok" note={`for ${duration(s.up)}`} />
        <Tile label="Processor" value={cpu == null ? "—" : `${cpu < 1 ? "<1" : Math.round(cpu)}%`} note="average, last 24 hours" />
        <Tile label="Memory" value={bytes(s.memory)} note={s.memLimit ? `of ${bytes(s.memLimit)}` : "in use now"} tone={s.memLimit && s.memory > s.memLimit * 0.9 ? "bad" : undefined} />
        <Tile label="Answer time" value={wait == null ? "—" : `${Math.max(1, Math.round(wait))} ms`} note={`${requests.toLocaleString("en-US")} requests in 24 hours`} />
        <Tile label="Errors" value={errors} tone={errors ? "bad" : undefined} note="last 24 hours" />
      </Tiles>

      <Section title="Data out" sub={connected ? "Counted by Render: this is what it bills." : `Counted by Boardly, so it can be a little under what Render bills.${partial ? ` Days before ${new Date(partial).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} leave out what went to the database, so this month shows too low.` : ""}`}>
        <div className="usage one"><UsageMeter m={meters[0]} /></div>
        <div className="charts">
          <div className="wide"><Chart title="Data out each day" kind="columns" unit="bytes" series={["To TVs and browsers", "To the database and other services"]}
            points={days.map((d) => ({ at: d.day, values: [d.web, d.other] }))} /></div>
        </div>
      </Section>

      {!renderConnected() && hosted && <ConnectRender />}

      <Section title="How hard the server works" sub={`Measured by the server itself, by the hour, for up to a week.${s.cpuLimit ? ` It may use ${s.cpuLimit < 1 ? `${Math.round(s.cpuLimit * 100)}% of a processor` : `${s.cpuLimit} processor${s.cpuLimit === 1 ? "" : "s"}`}${s.memLimit ? ` and ${bytes(s.memLimit)} of memory` : ""}.` : ""}`}>
        <div className="charts">
          <Chart title="Processor" kind="line" unit="percent" series={["Used"]} max={100} points={line((h) => h.cpu)} />
          <Chart title="Memory" kind="line" unit="bytes" series={["Most used"]} max={s.memLimit ?? undefined} points={line((h) => h.mem)} />
          <Chart title="Requests" sub="Pages, TV check-ins, pictures and videos" kind="line" unit="count" series={["Requests"]} points={line((h) => h.requests)} />
          <Chart title="Time to answer" sub="The average wait before an answer starts" kind="line" unit="ms" series={["Average"]} points={line((h) => h.wait)} />
        </div>
      </Section>

      {connected && info!.deploys.length > 0 ? (
        <Section title="Deploys" sub="The latest versions sent to Render.">
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>Change</th><th>Status</th><th>When</th><th className="num">Took</th></tr></thead>
            <tbody>{info!.deploys.map((d) => {
              const [tone, label] = DEPLOY[d.status] ?? ["none", d.status];
              return <tr key={d.at}><td>{d.message || "Deployed by hand"}<small className="sub">{d.version}</small></td><td><StatusPill tone={tone}>{label}</StatusPill></td>
                <td suppressHydrationWarning>{ago(d.at)}</td><td className="num">{d.secs == null ? "—" : duration(d.secs)}</td></tr>;
            })}</tbody>
          </table></div>
        </Section>
      ) : s.starts.length > 0 && (
        <Section title="Starts" sub="Each time the server started: a new version of Boardly, or a restart.">
          <ul className="kv-list">{s.starts.map((x) => <li key={x.at}><span suppressHydrationWarning>{when(x.at)}</span><b>{x.kind === "version" ? `New version ${x.version}` : "Restart"}</b></li>)}</ul>
        </Section>
      )}
    </>
  );
}

function ConnectRender() {
  return (
    <div className="steps-card">
      <h3>See Render&apos;s own numbers here</h3>
      <p>Everything on this page works without this. With an API key it also shows the exact data out Render bills you for, and every deploy. The key stays on Render; Boardly only reads with it.</p>
      <ol>
        <li>On Render, open <a href="https://dashboard.render.com/settings#api-keys" target="_blank" rel="noreferrer">Account settings → API keys</a>, choose <b>Create API key</b> and copy it.</li>
        <li>Open the Boardly service → <b>Environment</b> → <b>Add environment variable</b>. Name it <code>RENDER_API_KEY</code> and paste the key as its value.</li>
        <li>Choose <b>Save</b>. Boardly restarts, and this page fills in within a minute.</li>
      </ol>
    </div>
  );
}
