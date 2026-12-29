import Link from "next/link";
import { redirect } from "next/navigation";
import { LiveRefresh } from "@/components/LiveRefresh";
import { requireUser } from "@/lib/auth";
import { currentOrg } from "@/lib/current-org";
import { listLocations, storeFormOrgs, treeMenus } from "@/lib/queries";
import { CreateLocationButton } from "@/components/forms";
import { StoresTable } from "@/components/StoresTable";
import { InOrg } from "@/components/OrgSwitch";
import { PageHead } from "@/components/page";

/** The franchise's stores. Boardly's team comes from Franchises (?franchise={id}), or lists every one's (?franchise=all). */
export default async function StoresPage({ searchParams }: { searchParams: Promise<{ franchise?: string }> }) {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}`);
  const { org: current, orgs: franchises } = await currentOrg();
  if (!current) redirect("/admin");
  const admin = u.role === "platform_admin", asked = admin ? (await searchParams).franchise : undefined;
  const all = asked === "all" && franchises.length > 1;
  const org = franchises.find((o) => o.id === asked) ?? current;
  const only = all ? undefined : org.id;
  const [rows, orgs, menus] = await Promise.all([listLocations(u, only), storeFormOrgs(u, only), treeMenus(u, only)]);
  const add = <CreateLocationButton orgs={orgs} orgId={org.id} />;
  return (
    <>
      {!all && asked && <InOrg id={org.id} />}
      {admin
        ? <PageHead crumb={<Link href="/admin/franchises">Franchises</Link>} title={all ? "All stores" : org.name} actions={add}
            sub={`${rows.length} store${rows.length === 1 ? "" : "s"}${all ? ` in ${franchises.length} franchises` : ""}`} />
        : <PageHead title="Stores" sub={org.name} actions={add} />}
      <LiveRefresh every={20} />
      <StoresTable rows={rows} menus={menus} emptyAction={add} franchises={franchises} franchise={all ? "all" : org.id} />
    </>
  );
}
