import Link from "next/link";
import { notFound } from "next/navigation";
import { LiveRefresh } from "@/components/LiveRefresh";
import { requireUser } from "@/lib/auth";
import { listLocations, listScreensTree, storeFormOrgs, treeMenus } from "@/lib/queries";
import { StoreTree } from "@/components/StoreTree";
import { CreateOrgButton } from "@/components/forms";
import { PageHead } from "@/components/page";

/** The Boardly team's page: every franchise, with its stores and TVs folded under it. */
export default async function FranchisesPage() {
  const u = await requireUser();
  if (u.role !== "platform_admin") notFound();
  const [rows, screens, orgs, menus] = await Promise.all([listLocations(u), listScreensTree(u), storeFormOrgs(u), treeMenus(u)]);
  const tvs = rows.reduce((n, l) => n + l.screens, 0);
  return (
    <>
      <PageHead title="Franchises"
        sub={`${orgs.length} franchise${orgs.length === 1 ? "" : "s"} · ${rows.length} store${rows.length === 1 ? "" : "s"} · ${tvs} TV${tvs === 1 ? "" : "s"}`}
        actions={<><Link className="btn secondary" href="/admin/history?all=1">History of all</Link><CreateOrgButton /></>} />
      <LiveRefresh />
      <StoreTree orgs={orgs.map(({ id, name }) => ({ id, name }))} stores={rows} screens={screens} showOrg emptyAction={<CreateOrgButton />} menus={menus} formOrgs={orgs} />
    </>
  );
}
