import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { latestTvApp } from "@/lib/tv-app";
import { clock, hoursText, inHours, localMinutes, updateStatus, type ScreenUpdateState, type UpdateStatus } from "@/lib/tv-updates";
import { PageHead, Section, StatusPill, Tile, Tiles } from "@/components/page";
import { FranchiseTabs } from "@/components/FranchiseTabs";
import { StoreUpdateHours, TvUpdateHours, UpdateNowButton } from "@/components/TvUpdates";
import { OfflineAlertSettings } from "@/components/Alerts";
import { OfflineBanner } from "@/components/OfflineBanner";
import { ALERT_MINUTES, alertSettings } from "@/lib/alerts";
import { hoursOf as openHoursOf, hoursSummary, openNow } from "@/lib/store-hours";

/**
 * A franchise's TV updates tab: new Boardly TV apps reach the TVs by themselves during the stores' quiet hours
 * (see tv-updates.ts). The owner sets those hours, a store can have its own, and each TV shows whether it updates
 * by itself or needs someone to press OK once.
 */
export default async function FranchiseTvPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  if (u.role === "location_manager" || (u.role === "org_owner" && u.org_id !== id)) notFound();
  const org = await q1<{ id: string; name: string; auto: boolean; from: number; to: number }>(
    `select id, name, tv_auto_update as auto, tv_update_from as "from", tv_update_to as "to" from organizations where id = $1`, [id]);
  if (!org) notFound();
  const latest = latestTvApp();
  const stores = await q<{ id: string; name: string; city: string; timezone: string; from: number | null; to: number | null; open_hours: unknown }>(
    `select id, name, city, timezone, tv_update_from as "from", tv_update_to as "to", open_hours from locations where org_id = $1 order by name`, [id]);
  const alerts = await alertSettings(id);
  const screens = await q<ScreenUpdateState & { id: string; name: string; location_id: string; app_version: string; simulated: boolean }>(
    `select s.id, s.name, s.location_id, s.app_code, s.app_version, s.app_silent, s.auto_update_at, s.auto_update_code, s.auto_update_note, s.vitals->>'android' as android,
            coalesce(s.device_info->>'ua', '') like '%BoardlySim%' as simulated
       from screens s join locations l on l.id = s.location_id
      where l.org_id = $1 and s.token_hash is not null order by l.name, s.name`, [id]);
  const storeOf = new Map(stores.map((s) => [s.id, s]));
  const hoursOf = (s: { from: number | null; to: number | null }) => ({ from: s.from ?? org.from, to: s.to ?? org.to });
  const rows = screens.map((s) => ({ ...s, status: updateStatus(s, latest?.versionCode ?? null, org.auto) }));
  const real = rows.filter((r) => !r.simulated);
  const count = (k: UpdateStatus["kind"]) => real.filter((r) => r.status.kind === k).length;
  const now = new Date();

  return (
    <>
      <PageHead
        crumb={u.role === "platform_admin" ? <><Link href="/admin">Home</Link><i>/</i><Link href={`/admin/orgs/${org.id}`}>{org.name}</Link><i>/</i><span>TVs</span></> : undefined}
        title={org.name}
        sub={latest ? `The newest Boardly TV app is ${latest.versionName}` : "Keep every TV on the newest Boardly app"} />
      <FranchiseTabs id={org.id} on="tv" />
      <OfflineBanner scope={{ orgId: org.id }} />

      <Tiles>
        <Tile label="TVs on the newest app" value={`${count("current")} of ${real.length}`} tone={real.length && count("current") === real.length ? "ok" : undefined} />
        <Tile label="Update by themselves" value={count("tonight") + count("failed")} />
        <Tile label="Need someone to press OK" value={count("needs-ok")} tone={count("needs-ok") ? "bad" : undefined} />
      </Tiles>

      <Section title="Offline alerts"
        sub="Hear about a TV that stops working while its store is open, before a customer does.">
        <OfflineAlertSettings orgId={org.id} on={alerts.on} minutes={alerts.minutes} choices={ALERT_MINUTES} email={alerts.email} />
      </Section>

      <Section title="Automatic updates"
        sub="When there's a new Boardly TV app, each TV installs it by itself during these hours: nothing appears on the screen, and the menu is back a few seconds later. TVs must be switched on then.">
        <TvUpdateHours orgId={org.id} auto={org.auto} from={org.from} to={org.to} />
        <div className="notice tvu-note">
          <b>Which TVs can update by themselves?</b> TVs on Android 12 or newer (onn 4K, onn 4K Pro, Chromecast with Google TV),
          once they have Boardly 0.6. Getting 0.6 onto a TV that has an older app needs one OK on the TV: press <i>Update now</i> below while
          someone is at the store. Fire TV and older Android boxes ask for an OK on every update, so they are never updated at night;
          a TV installed with the Boardly Helper can also be updated from the Helper.
        </div>
      </Section>

      <Section title="Stores" sub="A store that closes at a different time can have its own hours.">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Store</th><th>Time there now</th><th>Opening hours</th><th>Update hours</th></tr></thead>
            <tbody>
              {stores.map((s) => {
                const h = hoursOf(s), m = localMinutes(now, s.timezone);
                return (
                  <tr key={s.id}>
                    <td><Link className="rowlink" href={`/admin/locations/${s.id}`}>{s.name}</Link>{s.city && <div className="muted small">{s.city}</div>}</td>
                    <td className="nowrap">{clock(m)} <span className="muted small">{s.timezone.replace(/_/g, " ")}</span>
                      {org.auto && inHours(m, h.from, h.to) && <div className="tvu-now">Updating hours now</div>}</td>
                    <td className="small">{hoursSummary(openHoursOf(s.open_hours))}
                      <div className="muted">{openNow(openHoursOf(s.open_hours), s.timezone, now).open ? "Open now" : "Closed now"}</div></td>
                    <td><StoreUpdateHours storeId={s.id} from={s.from} to={s.to} franchise={{ from: org.from, to: org.to }} /></td>
                  </tr>
                );
              })}
              {stores.length === 0 && <tr><td colSpan={4} className="muted">No stores yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="TVs" sub={latest ? `Each connected TV and its Boardly app. The newest is ${latest.versionName}.` : undefined}>
        <div className="tbl-wrap">
          <table className="tbl tvu-tvs">
            <thead><tr><th>TV</th><th>Store</th><th>App</th><th>Updates</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const store = storeOf.get(r.location_id);
                const h = store ? hoursOf(store) : { from: org.from, to: org.to };
                return (
                  <tr key={r.id}>
                    <td><b>{r.name}</b>{r.simulated && <div className="muted small">TV simulator</div>}</td>
                    <td>{store?.name}</td>
                    <td className="nowrap">{r.app_version ? `Boardly ${r.app_version}` : <span className="muted">Unknown</span>}</td>
                    <td><Status s={r.status} hours={hoursText(h.from, h.to)} /></td>
                    <td className="right">{r.app_code >= 4 && latest && r.app_code < latest.versionCode && <UpdateNowButton screenId={r.id} />}</td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={5} className="muted">No TVs are connected yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}

function Status({ s, hours }: { s: UpdateStatus; hours: string }) {
  switch (s.kind) {
    case "current": return <StatusPill tone="on">Up to date</StatusPill>;
    case "tonight": return <><StatusPill tone="wait">Updates by itself</StatusPill><div className="muted small">Next {hours}</div></>;
    case "failed": return <><StatusPill tone="wait">Trying again</StatusPill><div className="muted small">Last try: {s.why}. Next {hours}</div></>;
    case "off": return <><StatusPill tone="none">Automatic updates are off</StatusPill></>;
    case "needs-ok": return <><StatusPill tone="off">Needs one OK</StatusPill><div className="muted small tvu-why">{s.why}</div></>;
    default: return <StatusPill tone="none">Not known yet</StatusPill>;
  }
}
