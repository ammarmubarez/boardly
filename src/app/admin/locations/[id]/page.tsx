import Link from "next/link";
import { LiveRefresh } from "@/components/LiveRefresh";
import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { assignableMenus, menusFor, ONLINE_SECONDS } from "@/lib/queries";
import { MenusTable } from "@/components/MenusTable";
import { localToolsEnabled } from "@/lib/adb";
import { AddLoginButton, AddScreenButton, ConnectTvButton, CreateMenuButton, EditLocationButton, RotateCode, ScreenRow, TvPin } from "@/components/forms";
import { TIMEZONES } from "@/lib/stores";
import { Empty, PageHead, Section } from "@/components/page";
import { StoreTabs } from "@/components/StoreTabs";
import { OfflineBanner } from "@/components/OfflineBanner";
import { OpenHoursEditor } from "@/components/Alerts";
import { hoursOf, parseHours } from "@/lib/store-hours";

export default async function LocationPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  // the PIN's hash never goes to the browser
  const pinMode = loc.tv_editor_open ? "open" : loc.tv_pin_hash ? "pin" : "off";
  { const { tv_pin_hash: _h, ...rest } = loc; loc = rest; }

  const org = (await q1<{ name: string }>("select name from organizations where id = $1", [loc.org_id]))!;
  const menus = await assignableMenus(loc);
  const screens = await q<any>(
    `select s.id, s.name, s.menu_id, s.last_seen_at, s.device_info, s.app_code, s.app_version, m.name as menu_name, (s.token_hash is not null) as claimed,
            s.rotation, s.span_part, coalesce(m.design, dm.design)->'screen' as menu_screen, s.serial, s.mac, s.hw_source,
            (s.token_hash is not null and s.last_seen_at > now() - interval '${ONLINE_SECONDS} seconds') as online
       from screens s left join menus m on m.id = s.menu_id
       left join locations l on l.id = s.location_id left join menus dm on dm.id = l.default_menu_id
      where s.location_id = $1 order by s.name, s.created_at`, [loc.id]);
  const managers = await q<{ email: string; name: string }>("select email, name from users where location_id = $1 and role = 'location_manager' order by email", [loc.id]);
  const online = screens.filter((s: any) => s.online).length;
  const claimed = screens.filter((s: any) => s.claimed).length;
  const defaultMenu = menus.find((m) => m.id === loc.default_menu_id);
  const canManage = u.role !== "location_manager";
  const menuRows = await menusFor(loc.org_id, loc.id);
  const here = `/admin/locations/${loc.id}`;
  const createMenuBtn = (secondary?: boolean) => (
    <CreateMenuButton orgId={loc.org_id} orgName={org.name} locations={[{ id: loc.id, name: loc.name }]} defaultLocationId={loc.id}
      lockedLocationId={canManage ? undefined : loc.id} from={here} secondary={secondary} />
  );
  const redirectTo = `/admin/orgs/${loc.org_id}`;
  const canInstall = localToolsEnabled() && (u.role === "platform_admin" || u.role === "org_owner");
  const connectTv = (secondary?: boolean) => (
    <ConnectTvButton locationId={loc.id} menus={menus} secondary={secondary} canInstall={canInstall}
      screens={screens.map((x: any) => ({ id: x.id, name: x.name, claimed: !!x.claimed }))} />
  );
  const steps = [
    { done: !!(loc.address && loc.city), title: "Add the store's address and phone", text: "So your team can tell locations apart.",
      action: canManage && <EditLocationButton loc={loc} menus={menus} canDelete={false} redirect={redirectTo} label="Add details" /> },
    { done: !!loc.default_menu_id || screens.some((s: any) => s.menu_id), title: "Choose a menu", text: "Pick a franchise menu as the store default, or create one just for this store.",
      action: <>{canManage && menus.length > 0 && <EditLocationButton loc={loc} menus={menus} canDelete={false} redirect={redirectTo} label="Pick a menu" />} {createMenuBtn(true)}</> },
    { done: screens.length > 0, title: "Add a screen for each TV", text: "For example “TV 1 – Drinks” and “TV 2 – Food”.",
      action: <AddScreenButton locationId={loc.id} menus={menus} defaultMenuId={loc.default_menu_id} secondary /> },
    { done: claimed > 0, title: "Connect a TV", text: "Open the Boardly app on the TV, then type the code it shows here. (Or enter the store code on the TV with the remote.)",
      action: connectTv(true) },
  ];
  const stepsDone = steps.filter((x) => x.done).length;
  const createMenu = createMenuBtn;

  return (
    <>
      <PageHead
        crumb={<>
          {u.role === "platform_admin" && <><Link href="/admin">Home</Link><i>/</i><Link href={`/admin/orgs/${loc.org_id}`}>{org.name}</Link><i>/</i></>}
          {u.role === "org_owner" && <><Link href={`/admin/orgs/${loc.org_id}`}>{org.name}</Link><i>/</i></>}
          <span>{loc.name}</span>
        </>}
        title={loc.name}
        sub={[org.name, [loc.address, loc.city, loc.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
        actions={<>
          {canManage && <EditLocationButton loc={loc} menus={menus} canDelete redirect={redirectTo} />}
          <AddScreenButton locationId={loc.id} menus={menus} defaultMenuId={loc.default_menu_id} secondary />
          {connectTv()}
        </>}
      />
      <StoreTabs id={loc.id} on="overview" />
      <OfflineBanner scope={{ locationId: loc.id }} links={false} />

      {stepsDone < steps.length && (
        <section className="setup" aria-label="Store setup">
          <div className="setup-head">
            <div><h2>Set up {loc.name}</h2><p>{stepsDone} of {steps.length} done</p></div>
            <div className="meter" aria-hidden><i style={{ width: `${(stepsDone / steps.length) * 100}%` }} /></div>
          </div>
          <ol className="setup-steps">
            {steps.map((st, i) => (
              <li key={i} className={st.done ? "done" : ""}>
                <span className="tick" aria-hidden>{st.done ? "✓" : i + 1}</span>
                <div><b>{st.title}</b>{!st.done && <p>{st.text}</p>}</div>
                {!st.done && st.action && <div className="setup-act">{st.action}</div>}
              </li>
            ))}
          </ol>
        </section>
      )}

      <Section title="Screens" aside={screens.length > 0 && <><LiveRefresh button />{connectTv(true)}</>} sub={screens.length === 0 ? undefined : `${claimed} TV${claimed === 1 ? "" : "s"} connected · ${online} online · Click a name to rename it; choose what it shows under “Showing”. TVs update within 30 seconds, and this list on its own.`}>
        {screens.length === 0 ? (
          <Empty icon="screen" title="No screens yet" text="Open the Boardly app on the TV and connect it with the code it shows, or add the screens first."
            action={<>{connectTv(true)} <AddScreenButton locationId={loc.id} menus={menus} defaultMenuId={loc.default_menu_id} secondary /></>} />
        ) : (
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>TV name</th><th>Status</th><th>Showing</th><th>Serial number</th><th>MAC address</th><th className="seen-col">Last seen</th><th className="right" /></tr></thead>
            <tbody>{screens.map((s: any) => <ScreenRow key={s.id} screen={{ ...s, last_seen_at: s.last_seen_at && String(s.last_seen_at) }} menus={menus} online={!!s.online}
              others={screens.filter((o: any) => o.id !== s.id).map((o: any) => ({ id: o.id, name: o.name, claimed: !!o.claimed }))} />)}</tbody>
          </table></div>
        )}
      </Section>

      <Section title="Opening hours" sub="Boardly emails the franchise owner and this store's managers when a TV goes offline while the store is open.">
        <OpenHoursEditor storeId={loc.id} name={loc.name} hours={hoursOf(loc.open_hours)} isDefault={!parseHours(loc.open_hours)} />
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

        <Section title="Editor on the TVs" sub="Staff can change the menu from a TV: the AI assistant (they can speak to the remote) and Suggested Looks, with a preview before saving.">
          <TvPin locationId={loc.id} mode={pinMode} />
        </Section>

        <Section title="Details" aside={canManage && <EditLocationButton loc={loc} menus={menus} canDelete redirect={redirectTo} />}>
          <dl className="kv">
            <dt>Franchise</dt><dd>{org.name}</dd>
            <dt>Address</dt><dd>{[loc.address, [loc.city, [loc.state, loc.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean).join(", ") || <span className="muted">Not set</span>}</dd>
            <dt>Phone</dt><dd>{loc.phone || <span className="muted">Not set</span>}</dd>
            <dt>Time zone</dt><dd>{TIMEZONES.find(([v]) => v === loc.timezone)?.[1] ?? loc.timezone}</dd>
            <dt>Default menu</dt><dd>{defaultMenu ? <Link className="link" href={`/editor/${defaultMenu.id}?from=${encodeURIComponent(here)}`}>{defaultMenu.name}</Link> : <span className="muted">None</span>}</dd>
            <dt>Managers</dt>
            <dd>
              {managers.length === 0 ? <span className="muted">No manager logins</span> : <ul className="plain">{managers.map((m) => <li key={m.email}>{m.name ? <>{m.name} <span className="muted">· {m.email}</span></> : m.email}</li>)}</ul>}
              {canManage && <div style={{ marginTop: 10, display: "flex", gap: 12, alignItems: "center" }}><AddLoginButton role="location_manager" locationId={loc.id} label="Add manager login" /><Link className="link small" href="/admin/team">Manage on Team</Link></div>}
            </dd>
          </dl>
        </Section>
      </div>
    </>
  );
}
