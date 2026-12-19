import Link from "next/link";
import { Fragment } from "react";
import { LiveRefresh } from "@/components/LiveRefresh";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { listLocations, listMenus, ONLINE_SECONDS, storeFormOrgs } from "@/lib/queries";
import { CreateLocationButton, CreateOrgButton } from "@/components/forms";
import { LocationsTable } from "@/components/LocationsTable";
import { Empty, PageHead, Section, Tile, Tiles } from "@/components/page";
import { OfflineBanner } from "@/components/OfflineBanner";
import { listTvs } from "@/lib/tvs";
import { storageReport, type StorageReport } from "@/lib/files";
import { fileSize } from "@/lib/media";
import { usage } from "@/lib/usage";
import { UsageBanner, UsageSection } from "@/components/Usage";

export default async function Overview() {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}`);

  const locations = await listLocations(u);
  const menus = await listMenus(u);
  const screens = locations.reduce((a, l) => a + l.screens, 0);
  const online = locations.reduce((a, l) => a + l.online, 0);
  const admin = u.role === "platform_admin";
  const formOrgs = await storeFormOrgs(u);
  const tvs = await listTvs(u);
  const down = tvs.filter((t) => !t.online);
  const downStores = new Set(down.map((t) => t.location_id)).size;

  const orgs = admin
    ? await q<{ id: string; name: string; stores: number; screens: number; online: number; owners: string | null }>(
        `select o.id, o.name,
                (select count(*)::int from locations l where l.org_id = o.id) as stores,
                (select count(*)::int from screens s join locations l on l.id = s.location_id where l.org_id = o.id and s.token_hash is not null
                  and coalesce(s.device_info->>'ua', '') not like '%BoardlySim%') as screens,
                (select count(*)::int from screens s join locations l on l.id = s.location_id
                  where l.org_id = o.id and s.last_seen_at > now() - interval '${ONLINE_SECONDS} seconds'
                    and coalesce(s.device_info->>'ua', '') not like '%BoardlySim%') as online,
                (select string_agg(email, ', ') from users where org_id = o.id and role = 'org_owner') as owners
           from organizations o order by o.name`,
      )
    : [];

  const storage = admin ? await storageReport() : null;
  // what running Boardly uses against the hosting plans: only the Boardly team sees it
  const meters = admin ? await usage() : null;
  const greeting = new Date().getHours() < 12 ? "Good morning" : new Date().getHours() < 18 ? "Good afternoon" : "Good evening";

  return (
    <>
      <PageHead title={admin ? greeting : `${greeting}${u.name ? `, ${u.name.split(" ")[0]}` : ""}`}
        sub={admin ? "Every franchise and store on Boardly." : "Here's how your stores are doing."}
        actions={admin ? <><CreateLocationButton orgs={formOrgs} secondary /><CreateOrgButton /></> : <CreateLocationButton orgs={formOrgs} />} />

      <LiveRefresh every={20} />
      <OfflineBanner scope={admin ? {} : { orgId: u.org_id! }} />
      {meters && <UsageBanner meters={meters} />}
      <Tiles>
        {admin && <Tile label="Franchises" value={orgs.length} />}
        <Tile label="Stores" value={locations.length} />
        <Tile label="TVs connected" value={screens} />
        <Tile label="Online now" value={online} tone={screens === 0 ? undefined : online < screens ? "bad" : "ok"} />
        <Tile label="TVs offline" value={down.length} tone={tvs.length === 0 ? undefined : down.length ? "bad" : "ok"} href="/admin/tvs"
          note={down.length ? `${downStores} store${downStores === 1 ? "" : "s"} · see which` : tvs.length ? "See every TV" : undefined} />
        <Tile label="Menus" value={menus.length} />
      </Tiles>

      {admin ? (
        <Section title="Franchises" aside={<Link className="link" href="/admin/locations">View all stores</Link>}>
          {orgs.length === 0 ? (
            <Empty icon="org" title="No franchises yet" text="Create the first brand and give its owner a login." action={<CreateOrgButton />} />
          ) : (
            <div className="tbl-wrap"><table className="tbl">
              <thead><tr><th>Franchise</th><th>Owner login</th><th className="num">Stores</th><th>TVs</th></tr></thead>
              <tbody>
                {orgs.map((o) => (
                  <tr key={o.id}>
                    <td><Link className="rowlink" href={`/admin/orgs/${o.id}`}>{o.name}</Link></td>
                    <td className="muted">{o.owners ?? "—"}</td>
                    <td className="num">{o.stores}</td>
                    <td>{o.screens === 0 ? <span className="muted">None</span> : <span className={`pill ${o.online === o.screens ? "on" : o.online === 0 ? "off" : "wait"}`}>{o.online}/{o.screens} online</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </Section>
      ) : (
        <Section title="Stores" sub="Open a store to change what its TVs charge." aside={<Link className="link" href="/admin/prices">Franchise prices</Link>}>
          <LocationsTable rows={locations} showOrg={false} search={false} emptyAction={<CreateLocationButton orgs={formOrgs} secondary />} />
        </Section>
      )}

      {meters && <UsageSection meters={meters} />}
      {storage && <Storage r={storage} />}
    </>
  );
}

const PART_COLORS = ["#006aff", "#8b5cf6", "#f59e0b", "#9aa3ad"];

/** How full the database is, what fills it, and each franchise's and store's pictures and videos. */
function Storage({ r }: { r: StorageReport }) {
  const pct = (n: number) => Math.min(100, (n / r.limit) * 100);
  const used = pct(r.db);
  const biggest = Math.max(1, ...r.franchises.map((f) => f.bytes));
  // the franchises with files, biggest first; each with its biggest stores
  const withFiles = r.franchises.filter((f) => f.files > 0);
  const shown = withFiles.slice(0, 10);
  const none = r.franchises.length - withFiles.length;
  return (
    <Section title="Storage" sub={`Everything Boardly keeps is in one database: menus, stores, TVs and every uploaded picture and video. The plan holds ${fileSize(r.limit)}.`}>
      <div className="storage-head">
        <b className={used >= 85 ? "bad" : undefined}>{fileSize(r.db)}</b>
        <span className="muted">of {fileSize(r.limit)} used ({used < 1 ? "<1" : Math.round(used)}%) · {fileSize(Math.max(0, r.limit - r.db))} free</span>
      </div>
      <div className="store-meter" role="img" aria-label={`${Math.round(used)}% of the database used`}>
        {r.parts.map((p, i) => <i key={p.label} style={{ width: `${pct(p.bytes)}%`, background: PART_COLORS[i] }} title={`${p.label}: ${fileSize(p.bytes)}`} />)}
      </div>
      <div className="store-legend">
        {r.parts.map((p, i) => <span key={p.label}><i style={{ background: PART_COLORS[i] }} />{p.label} <b>{fileSize(p.bytes)}</b></span>)}
      </div>
      {shown.length > 0 && (
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>Pictures and videos by franchise and store</th><th className="num">Files</th><th className="num">Room</th><th className="bar-cell" aria-label="Share" /></tr></thead>
          <tbody>
            {shown.map((f) => (
              <Fragment key={f.id}>
                <tr>
                  <td><Link className="rowlink" href={`/admin/orgs/${f.id}/files`}>{f.name}</Link></td>
                  <td className="num">{f.files}</td>
                  <td className="num"><b>{fileSize(f.bytes)}</b></td>
                  <td className="bar-cell"><div className="store-meter"><i style={{ width: `${(f.bytes / biggest) * 100}%`, background: PART_COLORS[0] }} /></div></td>
                </tr>
                {f.stores.some((s) => s.id && s.files > 0) && f.stores.filter((s) => s.files > 0).slice(0, 6).map((s) => (
                  <tr key={`${f.id}:${s.id ?? "all"}`} className="sub">
                    <td>{s.id ? <Link className="link" href={`/admin/locations/${s.id}`}>{s.name}</Link> : <span className="muted">{s.name}</span>}</td>
                    <td className="num">{s.files}</td>
                    <td className="num">{fileSize(s.bytes)}</td>
                    <td className="bar-cell"><div className="store-meter"><i style={{ width: `${(s.bytes / biggest) * 100}%`, background: PART_COLORS[0], opacity: 0.6 }} /></div></td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table></div>
      )}
      {(withFiles.length > shown.length || none > 0) && <p className="muted small">{withFiles.length > shown.length ? `${withFiles.length - shown.length} more franchise${withFiles.length - shown.length === 1 ? "" : "s"} with smaller files. ` : ""}{none > 0 ? `${none} franchise${none === 1 ? " has" : "s have"} no files yet.` : ""}</p>}
      <p className="hint small">A file counts toward the store it was uploaded for, or the only store whose menus show it; the rest are shared by the franchise&apos;s stores. Open a franchise to see, use or delete its files.</p>
    </Section>
  );
}
