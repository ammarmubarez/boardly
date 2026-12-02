import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { LogoutButton } from "@/components/forms";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const roleLabel = { platform_admin: "Platform admin", org_owner: "Franchise owner", location_manager: "Store manager" }[u.role];
  return (
    <div className="shell">
      <aside className="side">
        <div className="logo">Board<span>ly</span></div>
        <Link className="nav" href="/admin">Overview</Link>
        {u.role === "location_manager" ? (
          <Link className="nav" href={`/admin/locations/${u.location_id}`}>My store</Link>
        ) : (
          <Link className="nav" href="/admin/locations">{u.role === "platform_admin" ? "All stores" : "My stores"}</Link>
        )}
        <Link className="nav" href="/admin/menus">Menus</Link>
        <div className="who">
          <b>{u.name || u.email}</b>
          {roleLabel}
          <div style={{ marginTop: 8 }}><LogoutButton /></div>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
