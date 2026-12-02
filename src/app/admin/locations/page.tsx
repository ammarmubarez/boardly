import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { listLocations } from "@/lib/queries";
import { LocationsTable } from "@/components/LocationsTable";
import { CreateLocationForm } from "@/components/forms";

export default async function LocationsPage() {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}`);
  const rows = await listLocations(u);
  return (
    <>
      <div className="head"><div><h1>{u.role === "platform_admin" ? "All stores" : "My stores"}</h1><div className="muted">{rows.length} location{rows.length === 1 ? "" : "s"}</div></div></div>
      <div className="card"><LocationsTable rows={rows} showOrg={u.role === "platform_admin"} /></div>
      {u.role === "org_owner" && <CreateLocationForm />}
      {u.role === "platform_admin" && <p className="muted small">To add a store, open its franchise from the Overview page.</p>}
    </>
  );
}
