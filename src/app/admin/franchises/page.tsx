import { notFound } from "next/navigation";
import { LiveRefresh } from "@/components/LiveRefresh";
import { requireUser } from "@/lib/auth";
import { listLocations, storeFormOrgs } from "@/lib/queries";
import { OrgsTable } from "@/components/OrgsTable";
import { CreateOrgButton } from "@/components/forms";
import { PageHead } from "@/components/page";

/** The Boardly team's way into everything: the companies using Boardly, each opening its stores. */
export default async function FranchisesPage() {
  const u = await requireUser();
  if (u.role !== "platform_admin") notFound();
  const [stores, orgs] = await Promise.all([listLocations(u), storeFormOrgs(u)]);
  return (
    <>
      <PageHead title="Franchises" sub="The companies using Boardly. Open one for its stores." actions={orgs.length > 0 && <CreateOrgButton />} />
      <LiveRefresh every={20} />
      <OrgsTable orgs={orgs} stores={stores} />
    </>
  );
}
