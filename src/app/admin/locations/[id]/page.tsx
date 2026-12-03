import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { assignableMenus, ONLINE_SECONDS } from "@/lib/queries";
import { AddScreenForm, CreateLoginForm, DeleteButton, LocationSettings, RotateCode, ScreenRow } from "@/components/forms";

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
  const managers = await q<{ email: string }>("select email from users where location_id = $1 and role = 'location_manager'", [loc.id]);

  return (
    <>
      <div className="crumb">
        {u.role === "platform_admin" && <><Link href="/admin">Overview</Link> / <Link href={`/admin/orgs/${loc.org_id}`}>{org.name}</Link> / </>}
        {u.role === "org_owner" && <><Link href="/admin/locations">My stores</Link> / </>}
        {loc.name}
      </div>
      <div className="head">
        <div><h1>{loc.name}</h1><div className="muted">{org.name}{loc.city ? ` · ${loc.city}${loc.state ? ", " + loc.state : ""}` : ""}</div></div>
        {u.role !== "location_manager" && (
          <DeleteButton url={`/api/locations/${loc.id}`} label="Delete store" redirect={u.role === "platform_admin" ? `/admin/orgs/${loc.org_id}` : "/admin/locations"}
            confirmText={`Delete ${loc.name}? Its screens will disconnect.`} />
        )}
      </div>

      <div className="card">
        <h2>Store code</h2>
        <div className="row" style={{ alignItems: "center", gap: 24 }}>
          <RotateCode locationId={loc.id} code={loc.enroll_code} />
          <ol className="muted" style={{ margin: 0, paddingLeft: 18 }}>
            <li>Install the Boardly app on each Fire TV Stick / onn device.</li>
            <li>Open it — it asks for a store code. Type this code with the remote.</li>
            <li>If you've added screens below, the TV asks <b>which screen it is</b> — pick one and it starts showing that screen's menu.</li>
          </ol>
        </div>
      </div>

      <div className="card">
        <h2>Screens ({screens.length})</h2>
        <p className="muted" style={{ marginTop: -4 }}>Each TV in this store is a screen with its own menu. Screens without a menu of their own show the store default.</p>
        {screens.length === 0 ? <div className="empty">No screens yet. Add one below, or just connect a TV and it appears here.</div> : (
          <table>
            <thead><tr><th>Screen</th><th>Status</th><th>Showing</th><th /></tr></thead>
            <tbody>{screens.map((s: any) => <ScreenRow key={s.id} screen={{ ...s, last_seen_at: s.last_seen_at && String(s.last_seen_at) }} menus={menus} online={!!s.online} />)}</tbody>
          </table>
        )}
        <AddScreenForm locationId={loc.id} menus={menus} />
      </div>

      <LocationSettings loc={loc} menus={menus} />

      <div className="card">
        <h2>Store manager logins</h2>
        {managers.length > 0 && <p>{managers.map((m) => m.email).join(", ")}</p>}
        {u.role !== "location_manager" ? <CreateLoginForm role="location_manager" locationId={loc.id} label="Add a store manager" /> : <p className="muted">Ask your franchise owner to add more logins.</p>}
      </div>
    </>
  );
}
