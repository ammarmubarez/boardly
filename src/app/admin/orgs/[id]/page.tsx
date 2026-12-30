import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { FranchiseHead } from "@/components/FranchiseHead";
import { AddLoginButton, OrgActions } from "@/components/forms";
import { SetCard, SetRow } from "@/components/page";
import { LogoScreenCard } from "@/components/LogoScreen";
import { franchiseImages, guessPictures } from "@/lib/logo-screen";
import type { Design } from "@/lib/design";

/** A franchise's settings, for its owners and platform admins: its name, its logo screen and who owns it. */
export default async function OrgSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  if (u.role === "location_manager" || (u.role === "org_owner" && u.org_id !== id)) notFound();
  const org = await q1<{ id: string; name: string; created_at: string; logo_menu_id: string | null; own_logo: boolean }>("select id, name, created_at, logo_menu_id, own_logo from organizations where id = $1", [id]);
  if (!org) notFound();
  const [owners, stores, images, logoMenu] = await Promise.all([
    q<{ id: string; email: string; name: string }>("select id, email, name from users where org_id = $1 and role = 'org_owner' order by email", [id]),
    q<{ default_menu_id: string | null }>("select default_menu_id from locations where org_id = $1", [id]),
    franchiseImages(id),
    org.logo_menu_id ? q1<{ id: string; design: Design }>("select id, design from menus where id = $1", [org.logo_menu_id]) : null,
  ]);

  return (
    <>
      <FranchiseHead org={org} on="general" actions={<OrgActions org={{ id: org.id, name: org.name }} canDelete={u.role === "platform_admin"} />} />
      <SetCard title="Logo screen" sub={`What ${org.name} TVs show until you choose a menu for them.`}>
        <LogoScreenCard orgId={org.id} orgName={org.name} images={images} guess={guessPictures(images)} menu={logoMenu ?? null} own={org.own_logo && !!logoMenu}
          others={stores.filter((s) => s.default_menu_id && s.default_menu_id !== logoMenu?.id).length} />
      </SetCard>
      <SetCard title="Owner logins" sub={`Owners see and change every ${org.name} store.`}>
        {owners.length === 0 && <p className="muted set-none">No owner logins yet.</p>}
        {owners.map((o) => <SetRow key={o.id} label={o.name || o.email}>{o.name ? o.email : undefined}</SetRow>)}
        <div className="set-acts"><AddLoginButton role="org_owner" orgId={org.id} label="Add owner login" /><Link className="link small" href="/admin/team">Manage on Team</Link></div>
      </SetCard>
    </>
  );
}
