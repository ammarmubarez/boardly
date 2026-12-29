import { managesFiles, requireUser } from "@/lib/auth";
import { AccountMenu } from "@/components/AccountMenu";
import { Avatar } from "@/components/Avatar";
import { Nav, type NavItem } from "@/components/Nav";
import { AppSetup } from "@/components/AppSetup";
import { TableCards } from "@/components/TableCards";
import { cloudUrl } from "@/lib/cloud";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const roleLabel = { platform_admin: "Platform admin", org_owner: "Franchise owner", location_manager: "Store manager" }[u.role];
  const items: NavItem[] = [{ href: "/admin", label: "Home", icon: "home" }];
  // AI keys live with the franchise (its AI assistant tab) and each store (its AI tab), not in the sidebar
  if (u.role === "location_manager") items.push({ href: `/admin/locations/${u.location_id}`, label: "My store", icon: "store" });
  // a store manager the owners let manage files: the franchise's Files page (owners reach it from their franchise's tabs)
  if (u.role === "location_manager" && managesFiles(u)) items.push({ href: `/admin/orgs/${u.org_id}/files`, label: "Files", icon: "file" });
  else if (u.role === "org_owner") items.push({ href: `/admin/orgs/${u.org_id}`, label: "My franchise", icon: "franchise", also: ["/admin/locations"] });
  else items.push({ href: "/admin/locations", label: "Stores", icon: "store", also: ["/admin/orgs"] });
  if (u.role !== "location_manager") items.push({ href: "/admin/team", label: "Team", icon: "team" });
  items.push({ href: "/admin/history", label: "History", icon: "history" });
  items.push({ href: "/admin/simulator", label: "TV simulator", icon: "tv" });
  if (u.role === "platform_admin") items.push({ href: "/admin/analytics", label: "Analytics", icon: "chart" });
  const online = cloudUrl();

  return (
    <div className="shell">
      <AppSetup />
      <aside className="side">
        <div className="brand"><span className="mark" aria-hidden>B</span>Boardly</div>
        <div className="nav-label">Pages</div>
        <Nav items={items} />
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
