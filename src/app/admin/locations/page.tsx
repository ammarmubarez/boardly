import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { listLocations } from "@/lib/queries";
import { LocationsTable } from "@/components/LocationsTable";
import { CreateLocationButton } from "@/components/forms";
import { PageHead } from "@/components/page";

export default async function LocationsPage() {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}`);
  const rows = await listLocations(u);
  const admin = u.role === "platform_admin";
  const orgs = admin ? await q<{ id: string; name: string }>("select id, name from organizations order by name") : [];
  const action = admin ? (orgs.length > 0 ? <CreateLocationButton orgs={orgs} /> : null) : <CreateLocationButton />;
  return (
    <>
      <PageHead title="Stores" sub={`${rows.length} location${rows.length === 1 ? "" : "s"}${admin ? " across all franchises" : ""}`} actions={action} />
      <LocationsTable rows={rows} showOrg={admin} emptyAction={action} />
    </>
  );
}
