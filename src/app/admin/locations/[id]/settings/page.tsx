import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { assignableMenus } from "@/lib/queries";
import { aiStatus } from "@/lib/ai-config";
import { PROVIDER_NAME } from "@/lib/ai-providers";
import { connectionsOf, providerName } from "@/lib/pos";
import { TIMEZONES } from "@/lib/stores";
import { hoursOf, parseHours } from "@/lib/store-hours";
import { StoreHead } from "@/components/StoreHead";
import { SetCard, SetLink, SetRow } from "@/components/page";
import { AddLoginButton, EditLocationButton, RotateCode, TvPin } from "@/components/forms";
import { OpenHoursEditor } from "@/components/Alerts";

/** What's set once for a store: its details, hours, how its TVs connect and are edited, its point of sale, AI and people. */
export default async function StoreSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  // the PIN's hash never goes to the browser
  const pinMode = loc.tv_editor_open ? "open" : loc.tv_pin_hash ? "pin" : "off";
  { const { tv_pin_hash: _h, ...rest } = loc; loc = rest; }

  const [org, menus, managers, conns, ai] = await Promise.all([
    q1<{ name: string }>("select name from organizations where id = $1", [loc.org_id]),
    assignableMenus(loc),
    q<{ email: string; name: string }>("select email, name from users where location_id = $1 and role = 'location_manager' order by email", [loc.id]),
    connectionsOf(loc.org_id),
    aiStatus({ orgId: loc.org_id, storeId: loc.id }),
  ]);
  const canManage = u.role !== "location_manager";
  const pos = conns.find((c) => c.id === loc.pos_connection_id);
  const defaultMenu = menus.find((m) => m.id === loc.default_menu_id);
  const base = `/admin/locations/${loc.id}`;
  const notSet = <span className="muted">Not set</span>;

  return (
    <>
      <StoreHead u={u} loc={loc} on="settings" />
      <SetCard title="Store details">
        <SetRow label={loc.name} action={canManage && <EditLocationButton loc={loc} menus={menus} canDelete redirect="/admin/locations" label="Edit" />}>
          {[loc.address, [loc.city, [loc.state, loc.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean).join(", ") || "No address yet"}
          {loc.phone && <><br />{loc.phone}</>}
          <br />{TIMEZONES.find(([v]) => v === loc.timezone)?.[1] ?? loc.timezone} time
        </SetRow>
        <SetRow label="Franchise">{org?.name}</SetRow>
        <SetRow label="Default menu" action={defaultMenu && <Link className="btn secondary sm" href={`/editor/${defaultMenu.id}?from=${encodeURIComponent(`${base}/settings`)}`}>Edit menu</Link>}>
          {defaultMenu ? defaultMenu.name : notSet}. TVs show it until you choose another menu for them.
        </SetRow>
      </SetCard>

      <SetCard title="Opening hours" sub="You're told about a TV that goes offline only while the store is open.">
        <OpenHoursEditor storeId={loc.id} name={loc.name} hours={hoursOf(loc.open_hours)} isDefault={!parseHours(loc.open_hours)} />
      </SetCard>

      <SetCard title="TVs">
        <SetRow label="Store code"><span>Type it on a new TV to connect it to this store.</span>
          <RotateCode locationId={loc.id} code={loc.enroll_code} /></SetRow>
        <SetRow label="Editor on the TVs"><span>Staff can change the menu from a TV with its remote or by speaking.</span>
          <TvPin locationId={loc.id} mode={pinMode} /></SetRow>
      </SetCard>

      <SetCard title="Connections">
        <SetLink label="Point of sale" href={`${base}/pos`}>{pos ? `Prices follow ${pos.merchant_name || providerName(pos)} (${providerName(pos)})` : "Not connected. Prices can follow Square or Clover."}</SetLink>
        <SetLink label="AI assistant" href={`${base}/ai`}>{ai.own?.readable ? `On, with ${PROVIDER_NAME[ai.own.provider]}` : ai.server ? "On, included with your screens" : "Off. It needs an AI key."}</SetLink>
      </SetCard>

      <SetCard title="Store managers" sub="They can sign in and change this store only.">
        {managers.length === 0 && <p className="muted set-none">No manager logins yet.</p>}
        {managers.map((m) => <SetRow key={m.email} label={m.name || m.email}>{m.name ? m.email : undefined}</SetRow>)}
        {canManage && <div className="set-acts"><AddLoginButton role="location_manager" locationId={loc.id} label="Add manager login" /><Link className="link small" href="/admin/team">Manage on Team</Link></div>}
      </SetCard>
    </>
  );
}
