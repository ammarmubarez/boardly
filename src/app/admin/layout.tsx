import { requireUser } from "@/lib/auth";
import { LogoutButton } from "@/components/forms";
import { Nav, type NavItem } from "@/components/Nav";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const roleLabel = { platform_admin: "Platform admin", org_owner: "Franchise owner", location_manager: "Store manager" }[u.role];
  const items: NavItem[] = [{ href: "/admin", label: "Overview", icon: "home" }];
  if (u.role === "location_manager") items.push({ href: `/admin/locations/${u.location_id}`, label: "My store", icon: "store" });
  else items.push({ href: "/admin/locations", label: u.role === "platform_admin" ? "All stores" : "My stores", icon: "store" });
  items.push({ href: "/admin/menus", label: "Menus", icon: "menu" });
  const initials = (u.name || u.email).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((s) => s[0]!.toUpperCase()).join("");

  return (
    <div className="shell">
      <aside className="side">
        <div className="logo"><span className="mark">B</span>Boardly</div>
        <Nav items={items} />
        <div className="who">
          <div className="avatar" aria-hidden>{initials}</div>
          <div className="who-text"><b>{u.name || u.email}</b>{roleLabel}</div>
          <LogoutButton />
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
