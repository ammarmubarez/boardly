import Link from "next/link";
import { LiveRefresh } from "@/components/LiveRefresh";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { listLocations, listMenus, storeFormOrgs } from "@/lib/queries";
import { CreateLocationButton, CreateOrgButton } from "@/components/forms";
import { LocationsTable } from "@/components/LocationsTable";
import { Empty, PageHead, Section, Tile, Tiles } from "@/components/page";
import { OfflineBanner } from "@/components/OfflineBanner";
import { listTvs } from "@/lib/tvs";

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
                  where l.org_id = o.id and s.last_seen_at > now() - interval '90 seconds'
                    and coalesce(s.device_info->>'ua', '') not like '%BoardlySim%') as online,
                (select string_agg(email, ', ') from users where org_id = o.id and role = 'org_owner') as owners
           from organizations o order by o.name`,
      )
    : [];

  const greeting = new Date().getHours() < 12 ? "Good morning" : new Date().getHours() < 18 ? "Good afternoon" : "Good evening";

  return (
    <>
      <PageHead title={admin ? greeting : `${greeting}${u.name ? `, ${u.name.split(" ")[0]}` : ""}`}
        sub={admin ? "Every franchise and store on Boardly." : "Here's how your stores are doing."}
        actions={admin ? <><CreateLocationButton orgs={formOrgs} secondary /><CreateOrgButton /></> : <CreateLocationButton orgs={formOrgs} />} />

      <LiveRefresh every={20} />
      <OfflineBanner scope={admin ? {} : { orgId: u.org_id! }} />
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
            <table className="tbl">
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
            </table>
          )}
        </Section>
      ) : (
        <Section title="Stores" sub="Open a store to change what its TVs charge." aside={<Link className="link" href="/admin/prices">Franchise prices</Link>}>
          <LocationsTable rows={locations} showOrg={false} search={false} emptyAction={<CreateLocationButton orgs={formOrgs} secondary />} />
        </Section>
      )}
    </>
  );
}
