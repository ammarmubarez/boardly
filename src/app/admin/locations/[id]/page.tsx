import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { assignableMenus, menusFor, ONLINE_SECONDS } from "@/lib/queries";
import { MenusTable } from "@/components/MenusTable";
import { AddLoginButton, AddScreenButton, CreateMenuButton, EditLocationButton, RotateCode, ScreenRow } from "@/components/forms";
import { Empty, PageHead, Section } from "@/components/page";

export default async function LocationPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }

  const org = (await q1<{ name: string }>("select name from organizations where id = $1", [loc.org_id]))!;
  const menus = await assignableMenus(loc);
  const screens = await q<any>(
    `select s.id, s.name, s.menu_id, s.last_seen_at, m.name as menu_name, (s.token_hash is not null) as claimed,
            (s.token_hash is not null and s.last_seen_at > now() - interval '${ONLINE_SECONDS} seconds') as online
       from screens s left join menus m on m.id = s.menu_id
      where s.location_id = $1 order by s.created_at, s.name`, [loc.id]);
  const managers = await q<{ email: string; name: string }>("select email, name from users where location_id = $1 and role = 'location_manager' order by email", [loc.id]);
  const online = screens.filter((s: any) => s.online).length;
  const claimed = screens.filter((s: any) => s.claimed).length;
  const defaultMenu = menus.find((m) => m.id === loc.default_menu_id);
  const canManage = u.role !== "location_manager";
  const menuRows = await menusFor(loc.org_id, loc.id);
  const here = `/admin/locations/${loc.id}`;
  const createMenu = (secondary?: boolean) => (
    <CreateMenuButton orgId={loc.org_id} orgName={org.name} locations={[{ id: loc.id, name: loc.name }]} defaultLocationId={loc.id}
      lockedLocationId={canManage ? undefined : loc.id} from={here} secondary={secondary} />
  );

  return (
    <>
      <PageHead
        crumb={<>
          {u.role === "platform_admin" && <><Link href="/admin">Home</Link><i>/</i><Link href={`/admin/orgs/${loc.org_id}`}>{org.name}</Link><i>/</i></>}
          {u.role === "org_owner" && <><Link href="/admin/locations">Stores</Link><i>/</i></>}
          <span>{loc.name}</span>
        </>}
        title={loc.name}
        sub={[org.name, [loc.address, loc.city, loc.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
        actions={<>
          {canManage && <EditLocationButton loc={loc} menus={menus} canDelete redirect={u.role === "platform_admin" ? `/admin/orgs/${loc.org_id}` : "/admin/locations"} />}
          <AddScreenButton locationId={loc.id} menus={menus} />
        </>}
      />

      <Section title="Screens" sub={screens.length === 0 ? undefined : `${claimed} TV${claimed === 1 ? "" : "s"} connected · ${online} online`}>
        {screens.length === 0 ? (
          <Empty icon="screen" title="No screens yet" text="Add a screen for each TV, or just connect a TV with the store code and it shows up here."
            action={<AddScreenButton locationId={loc.id} menus={menus} secondary />} />
        ) : (
          <table className="tbl">
            <thead><tr><th>Screen</th><th>Status</th><th>Showing</th><th>Last seen</th><th className="right" /></tr></thead>
            <tbody>{screens.map((s: any) => <ScreenRow key={s.id} screen={{ ...s, last_seen_at: s.last_seen_at && String(s.last_seen_at) }} menus={menus} online={!!s.online} />)}</tbody>
          </table>
        )}
      </Section>

      <Section title="Menus" sub={`Menus made for ${loc.name}, plus ${org.name}'s franchise-wide menus.`} aside={menuRows.length > 0 && createMenu(true)}>
        <MenusTable rows={menuRows} from={here} emptyAction={createMenu(true)}
          canDelete={(m) => canManage || m.location_id === loc.id} />
      </Section>

      <div className="two-col">
        <Section title="Store code" sub="Type this on a new TV to connect it.">
          <RotateCode locationId={loc.id} code={loc.enroll_code} />
          <ol className="steps">
            <li>Install the Boardly app on the Fire TV Stick or onn box.</li>
            <li>Open it and enter the code with the remote.</li>
            <li>Pick which screen the TV is. It starts showing that screen's menu.</li>
          </ol>
        </Section>

        <Section title="Details" aside={canManage && <EditLocationButton loc={loc} menus={menus} canDelete redirect={u.role === "platform_admin" ? `/admin/orgs/${loc.org_id}` : "/admin/locations"} />}>
          <dl className="kv">
            <dt>Franchise</dt><dd>{org.name}</dd>
            <dt>Address</dt><dd>{[loc.address, [loc.city, loc.state].filter(Boolean).join(", ")].filter(Boolean).join(", ") || <span className="muted">Not set</span>}</dd>
            <dt>Default menu</dt><dd>{defaultMenu ? <Link className="link" href={`/editor/${defaultMenu.id}?from=${encodeURIComponent(here)}`}>{defaultMenu.name}</Link> : <span className="muted">None</span>}</dd>
            <dt>Managers</dt>
            <dd>
              {managers.length === 0 ? <span className="muted">No manager logins</span> : <ul className="plain">{managers.map((m) => <li key={m.email}>{m.name ? <>{m.name} <span className="muted">· {m.email}</span></> : m.email}</li>)}</ul>}
              {canManage && <div style={{ marginTop: 10 }}><AddLoginButton role="location_manager" locationId={loc.id} label="Add manager login" /></div>}
            </dd>
          </dl>
        </Section>
      </div>
    </>
  );
}
