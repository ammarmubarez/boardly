import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { usage, usageDays } from "@/lib/usage";
import { dbStats } from "@/lib/server-stats";
import { storageReport } from "@/lib/files";
import { AnalyticsHead } from "@/components/AnalyticsHead";
import { Chart } from "@/components/Chart";
import { Storage } from "@/components/Storage";
import { UsageMeter } from "@/components/Usage";
import { Section, Tile, Tiles } from "@/components/page";
import { bytes, duration } from "@/lib/say";

export const dynamic = "force-dynamic";

const TABLE: Record<string, string> = {
  asset_parts: "Pictures and videos", asset_blobs: "Pictures and videos (older uploads)", assets: "List of files", tv_events: "TV diagnostic logs", screen_snapshots: "TV screenshots",
  activity: "History", menus: "Menus", pos_connections: "Point of sale items", pos_syncs: "Point of sale updates", users: "Logins", sessions: "Signed-in devices", screens: "TVs", locations: "Stores",
  screen_outages: "TV outages", price_overrides: "Stores' own prices", ai_usage: "AI usage", server_hours: "Server measurements", db_reads: "Daily usage",
};

/** Supabase: the database (admins). */
export default async function SupabaseAnalyticsPage() {
  const u = await requireUser();
  if (u.role !== "platform_admin") notFound();
  const [meters, db, storage] = await Promise.all([usage(), dbStats(), storageReport()]);
  const days = await usageDays();
  const sizes = days.filter((d) => d.size != null);
  const url = process.env.DATABASE_URL ?? "", supabase = /supabase/.test(url);
  const biggest = Math.max(1, ...db.tables.map((t) => t.bytes));
  return (
    <>
      <AnalyticsHead on="supabase" actions={supabase ? <a className="btn secondary" href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Open Supabase</a> : undefined} />
      <Tiles>
        <Tile label="Database" value="Running" tone="ok" note={db.startedAt ? `for ${duration((Date.now() - Date.parse(db.startedAt)) / 1000)}${db.version ? ` · Postgres ${db.version}` : ""}` : undefined} />
        <Tile label="Space used" value={bytes(db.size)} note={`of ${bytes(meters[2].limit)}`} tone={meters[2].level === "over" ? "bad" : undefined} />
        {db.connections != null && <Tile label="Connections" value={db.connections} note={db.maxConnections ? `of ${db.maxConnections} allowed` : undefined} tone={db.maxConnections && db.connections > db.maxConnections * 0.9 ? "bad" : undefined} />}
        {db.queryMs != null && <Tile label="Average query" value={db.queryMs < 1 ? "<1 ms" : `${Math.round(db.queryMs)} ms`} note="time to answer" />}
        {db.fromMemory != null && <Tile label="Read from memory" value={`${db.fromMemory >= 99.95 ? "100" : db.fromMemory.toFixed(1)}%`} note={db.fromMemory >= 95 ? "without waiting for the disk" : "low: a bigger plan would help"} tone={db.fromMemory < 95 ? "bad" : undefined} />}
      </Tiles>

      <Section title="Against the plan" sub="A warning shows here and on Home from 80%.">
        <div className="usage"><UsageMeter m={meters[1]} /><UsageMeter m={meters[2]} /></div>
        <div className="charts">
          <Chart title="Data out each day" sub="What Boardly reads from the database" kind="columns" unit="bytes" series={["Data out"]} points={days.map((d) => ({ at: d.day, values: [d.db] }))} />
          <Chart title="Space used" sub={sizes.length < 2 ? "Kept by the day from now on" : "At the end of each day"} kind="line" unit="bytes" series={["Space used"]} max={meters[2].limit} points={sizes.map((d) => ({ at: d.day, values: [d.size] }))} />
        </div>
      </Section>

      <Storage r={storage} />

      {db.tables.length > 0 && (
        <details className="about-nums"><summary>Biggest tables</summary>
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>What</th><th className="num">Room</th><th className="bar-cell" aria-label="Share" /></tr></thead>
            <tbody>{db.tables.map((t) => (
              <tr key={t.name}><td>{TABLE[t.name] ?? t.name}<small className="sub">{t.name}</small></td><td className="num"><b>{bytes(t.bytes)}</b></td>
                <td className="bar-cell"><div className="store-meter"><i style={{ width: `${(t.bytes / biggest) * 100}%`, background: "var(--chart-1)" }} /></div></td></tr>
            ))}</tbody>
          </table></div>
        </details>
      )}
      <details className="about-nums"><summary>About these numbers</summary><p className="hint small">
        Data out is counted by Boardly from what it reads; Supabase&apos;s own count adds a little for connections. Everything else comes from the database itself.
        The limits are the free plan&apos;s (5 GB a month out, 500 MB of space). After upgrading, set <code>DB_EGRESS_LIMIT_GB</code> (Pro: 250) and <code>DB_LIMIT_MB</code> (Pro: 8192) on Render.
      </p></details>
    </>
  );
}
