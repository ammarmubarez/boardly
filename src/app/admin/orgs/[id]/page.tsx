import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { listLocations, listScreensTree, menusFor, storeFormOrgs, treeMenus } from "@/lib/queries";
import { MenusTable } from "@/components/MenusTable";
import { StoreTree } from "@/components/StoreTree";
import { FranchiseTabs } from "@/components/FranchiseTabs";
import { AddLoginButton, CreateLocationButton, CreateMenuButton, OrgActions } from "@/components/forms";
import { PageHead, Section, Tile, Tiles } from "@/components/page";
import { OfflineBanner } from "@/components/OfflineBanner";
import { LogoScreenCard } from "@/components/LogoScreen";
import { franchiseImages, guessPictures } from "@/lib/logo-screen";
import type { Design } from "@/lib/design";

/**
 * A franchise's own page, for platform admins and the franchise's owners: its stores and their TVs (each editable
 * in place from its ··· menu), its menus and owner logins. The AI assistant tab holds every AI key of the franchise.
 */
export default async function OrgPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  if (u.role === "location_manager" || (u.role === "org_owner" && u.org_id !== id)) notFound();
  const org = await q1<{ id: string; name: string; created_at: string; logo_menu_id: string | null }>("select * from organizations where id = $1", [id]);
  if (!org) notFound();
  const admin = u.role === "platform_admin";

  const [locations, screensTree, owners, menus, formOrgs, allMenus] = await Promise.all([
    listLocations(u, id),
    listScreensTree(u, id),
    q<{ id: string; email: string; name: string }>("select id, email, name from users where org_id = $1 and role = 'org_owner' order by email", [id]),
    menusFor(id),
    storeFormOrgs(u, id),
    treeMenus(u, id),
  ]);
  const images = await franchiseImages(id);
  const logoMenu = org.logo_menu_id ? await q1<{ id: string; design: Design }>("select id, design from menus where id = $1", [org.logo_menu_id]) : null;
  const showingLogo = logoMenu ? locations.filter((l) => l.default_menu_id === logoMenu.id).length : 0;
  const here = `/admin/orgs/${id}`;
  const createMenu = <CreateMenuButton orgId={org.id} orgName={org.name} locations={locations.map((l) => ({ id: l.id, name: l.name }))} from={here} secondary />;
  const screens = locations.reduce((a, l) => a + l.screens, 0);
  const online = locations.reduce((a, l) => a + l.online, 0);
  const addStore = (secondary?: boolean) => <CreateLocationButton orgs={formOrgs} orgId={org.id} secondary={secondary} />;

  return (
    <>
      <PageHead
        crumb={admin ? <><Link href="/admin">Home</Link><i>/</i><span>{org.name}</span></> : undefined}
        title={org.name}
        sub={admin ? `Customer since ${new Date(org.created_at).toLocaleDateString("en-US", { month: "long", year: "numeric" })}` : "Your franchise"}
        actions={<><OrgActions org={org} canDelete={admin} />{addStore()}</>}
      />
      <FranchiseTabs id={org.id} on="overview" />
      <OfflineBanner scope={{ orgId: org.id }} />
      <Tiles>
        <Tile label="Stores" value={locations.length} />
        <Tile label="TVs connected" value={screens} />
        <Tile label="Online now" value={online} tone={screens === 0 ? undefined : online < screens ? "bad" : "ok"} />
        <Tile label="Menus" value={menus.length} />
      </Tiles>

      <Section title="Stores & TVs" sub="Use a row's ··· menu to edit a store, add or change its screens, or set up its AI assistant.">
        <StoreTree orgs={[{ id: org.id, name: org.name }]} stores={locations} screens={screensTree} showOrg={false}
          menus={allMenus} formOrgs={formOrgs} emptyAction={addStore(true)} />
      </Section>

      <Section title="Logo screen" sub="What a TV on “Store default” shows: your logo, with a shine passing over it.">
        <LogoScreenCard orgId={org.id} images={images} guess={guessPictures(images)} menu={logoMenu} stores={locations.length} showing={showingLogo} />
      </Section>

      <Section title="Menus" sub="Franchise-wide menus can go on any store's screens."
        aside={<><Link className="link" href={`/admin/prices?org=${org.id}`}>Franchise prices</Link>{menus.length > 0 && createMenu}</>}>
        <MenusTable rows={menus} from={here} canDelete={() => true} emptyAction={createMenu} />
      </Section>

      <Section title="Owner logins" sub="Franchise owners see every store of this brand." aside={<><Link className="link" href="/admin/team">Manage on Team</Link><AddLoginButton role="org_owner" orgId={org.id} label="Add owner login" /></>}>
        {owners.length === 0 ? <p className="muted">No owner logins yet.</p> : (
          <ul className="list">{owners.map((o) => <li key={o.id}><b>{o.name || o.email}</b>{o.name && <span className="muted"> · {o.email}</span>}</li>)}</ul>
        )}
      </Section>
    </>
  );
}
