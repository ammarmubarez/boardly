import { managesFiles, requireUser } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { currentOrg } from "@/lib/current-org";
import { AccountMenu } from "@/components/AccountMenu";
import { Avatar } from "@/components/Avatar";
import { Nav, type NavItem } from "@/components/Nav";
import { OrgSwitch } from "@/components/OrgSwitch";
import { SearchAll } from "@/components/SearchAll";
import { AppSetup } from "@/components/AppSetup";
import { TableCards } from "@/components/TableCards";
import { cloudUrl } from "@/lib/cloud";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const roleLabel = { platform_admin: "Platform admin", org_owner: "Franchise owner", location_manager: "Store manager" }[u.role];
  const admin = u.role === "platform_admin", manager = u.role === "location_manager";
  const { org, orgs } = await currentOrg();
  const store = manager ? await q1<{ name: string }>("select name from locations where id = $1", [u.location_id]) : null;
  const base = `/admin/locations/${u.location_id}`;
  // what's about the franchise; everything about a store (its menus, prices, files) is on that store's page
  const items: NavItem[] = manager ? [
    { href: base, label: "TVs", icon: "tv" },
    { href: `${base}/menus`, label: "Menus", icon: "menu", also: [`${base}/import`] },
    { href: `${base}/prices`, label: "Prices", icon: "tag" },
    ...(managesFiles(u) ? [{ href: `${base}/files`, label: "Files", icon: "file" } as NavItem] : []),
    { href: "/admin/history", label: "History", icon: "history" },
    { href: `${base}/settings`, label: "Settings", icon: "gear", match: `${base}/settings`, also: [`${base}/pos`, `${base}/ai`] },
  ] : [
    { href: "/admin", label: "Home", icon: "home", also: ["/admin/tvs"] },
    // the Boardly team goes company → stores; an owner has one company, so its stores
    admin ? { href: "/admin/franchises", label: "Franchises", icon: "franchise", also: ["/admin/locations"] } : { href: "/admin/locations", label: "Stores", icon: "store" },
    { href: "/admin/team", label: "Team", icon: "team" },
    { href: "/admin/history", label: "History", icon: "history", also: org ? [`/admin/orgs/${org.id}/history`] : undefined },
    ...(org ? [{ href: `/admin/orgs/${org.id}`, label: "Settings", icon: "gear" } as NavItem] : []),
  ];
  const team: NavItem[] = [
    ...(admin ? [{ href: "/admin/analytics", label: "Analytics", icon: "chart" }] as NavItem[] : []),
    { href: "/admin/simulator", label: "TV simulator", icon: "remote" },
  ];
  const online = cloudUrl();

  return (
    <div className="shell">
      <AppSetup />
      <aside className="side">
        <OrgSwitch name={store?.name ?? org?.name ?? "Boardly"} sub={manager ? org?.name ?? "Boardly" : "Boardly"} orgs={admin ? orgs : undefined} current={org?.id} />
        <SearchAll me={u.id} pages={[...items, ...team].map(({ label, href }) => ({ label, href }))} />
        <Nav groups={[{ items }, { label: admin ? "Boardly team" : "Tools", items: team }]} />
        <div className="side-foot">
          <AccountMenu avatar={<Avatar id={u.id} name={u.name} email={u.email} color={u.avatar_color} size={32} />}
            name={u.name || u.email} sub={roleLabel} email={u.email} theme={u.theme} />
        </div>
      </aside>
      <main className="main">
        {online && (
          <div className="moved-note">
            Boardly now runs online, and the TVs follow that copy. Changes made here won't reach them.{" "}
            <a href={`${online}/admin`}>Open the online Boardly</a>
          </div>
        )}
        {children}
        <TableCards />
      </main>
    </div>
  );
}
