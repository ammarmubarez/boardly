import { notFound } from "next/navigation";
import { LiveRefresh } from "@/components/LiveRefresh";
import { requireUser } from "@/lib/auth";
import { listLocations, storeFormOrgs, treeMenus } from "@/lib/queries";
import { FranchiseTree } from "@/components/FranchiseTree";
import { CreateOrgButton } from "@/components/forms";
import { PageHead } from "@/components/page";

/** with more menus than this, choosing one for a new TV is by name: a picture of each would weigh on every refresh */
const PICTURES = 60;

/** The Boardly team's way into everything: the companies using Boardly, each a branch with its stores. */
export default async function FranchisesPage() {
  const u = await requireUser();
  if (u.role !== "platform_admin") notFound();
  const [stores, orgs, menus] = await Promise.all([listLocations(u), storeFormOrgs(u), treeMenus(u)]);
  return (
    <>
      <PageHead title="Franchises" sub="The companies using Boardly. Press one to see its stores." actions={orgs.length > 0 && <CreateOrgButton />} />
      <LiveRefresh every={20} />
      <FranchiseTree orgs={orgs} stores={stores} menus={menus.length > PICTURES ? menus.map((m) => ({ ...m, slide: null })) : menus} />
    </>
  );
}
