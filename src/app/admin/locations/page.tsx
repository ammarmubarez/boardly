import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { listLocations, storeFormOrgs } from "@/lib/queries";
import { LocationsTable } from "@/components/LocationsTable";
import { CreateLocationButton } from "@/components/forms";
import { PageHead } from "@/components/page";

export default async function LocationsPage() {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}`);
  const rows = await listLocations(u);
  const admin = u.role === "platform_admin";
  const orgs = await storeFormOrgs(u);
  const action = <CreateLocationButton orgs={orgs} />;
  return (
    <>
      <PageHead title="Stores" sub={`${rows.length} location${rows.length === 1 ? "" : "s"}${admin ? " across all franchises" : ""}`} actions={action} />
      <LocationsTable rows={rows} showOrg={admin} emptyAction={action} />
    </>
  );
}
