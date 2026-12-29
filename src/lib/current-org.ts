import { cache } from "react";
import { cookies } from "next/headers";
import { requireUser } from "./auth";
import { q } from "./db";

/** which franchise a platform admin is working in (set in the browser by the switcher and by a franchise's own pages) */
export const ORG_COOKIE = "boardly_org";
export interface OrgRef { id: string; name: string }

/**
 * The franchise the dashboard is showing: owners and managers have one; a platform admin works in one at a time,
 * picked at the top of the sidebar (the first by name until they pick). `orgs` is what they can switch between.
 */
export const currentOrg = cache(async (): Promise<{ org: OrgRef | null; orgs: OrgRef[] }> => {
  const u = await requireUser();
  if (u.role !== "platform_admin") {
    const orgs = await q<OrgRef>("select id, name from organizations where id = $1", [u.org_id]);
    return { org: orgs[0] ?? null, orgs };
  }
  const orgs = await q<OrgRef>("select id, name from organizations order by name");
  const picked = (await cookies()).get(ORG_COOKIE)?.value;
  return { org: orgs.find((o) => o.id === picked) ?? orgs[0] ?? null, orgs };
});
