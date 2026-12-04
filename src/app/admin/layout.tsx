import { requireUser } from "@/lib/auth";
import { LogoutButton } from "@/components/forms";
import { Nav, type NavItem } from "@/components/Nav";
import { cloudUrl } from "@/lib/cloud";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const roleLabel = { platform_admin: "Platform admin", org_owner: "Franchise owner", location_manager: "Store manager" }[u.role];
  const items: NavItem[] = [{ href: "/admin", label: "Home", icon: "home" }];
  // AI keys live with the franchise (its AI assistant tab) and each store (its AI tab), not in the sidebar
  if (u.role === "location_manager") items.push({ href: `/admin/locations/${u.location_id}`, label: "My store", icon: "store" });
  else if (u.role === "org_owner") items.push({ href: `/admin/orgs/${u.org_id}`, label: "My franchise", icon: "franchise", also: ["/admin/locations"] });
  else items.push({ href: "/admin/locations", label: "Stores", icon: "store", also: ["/admin/orgs"] });
  if (u.role !== "location_manager") items.push({ href: "/admin/team", label: "Team", icon: "team" });
  const who = u.name || u.email;
  const online = cloudUrl();
  const initials = who.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((s) => s[0]!.toUpperCase()).join("");

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><span className="mark" aria-hidden>B</span>Boardly</div>
        <div className="acct">
          <div className="avatar" aria-hidden>{initials}</div>
          <div className="acct-text"><b>{who}</b><span>{roleLabel}</span></div>
        </div>
        <div className="nav-label">Pages</div>
        <Nav items={items} />
        <div className="side-foot">
          <a className="nav" href="/player" target="_blank" rel="noreferrer">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 5h18v12H3zM8 21h8" /></svg>
            Open TV player
          </a>
          <a className="nav" href="/password">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
            Change password
          </a>
          <LogoutButton />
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
      </main>
    </div>
  );
}
