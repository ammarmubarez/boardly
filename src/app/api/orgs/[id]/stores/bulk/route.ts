import { route, json, body } from "@/lib/api";
import { tx } from "@/lib/db";
import { apiUser, assertOrgAccess, HttpError } from "@/lib/auth";
import { randomCode } from "@/lib/crypto";
import { logActivity } from "@/lib/activity";

type Ctx = { params: Promise<{ id: string }> };

interface BulkStoreInput {
  name: string;
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  phone?: string;
  timezone?: string;
  defaultMenuId?: string | null;
  screenNames?: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/orgs/[id]/stores/bulk — Bulk Store Onboarding via CSV (#20).
 * Creates up to 100 stores atomically with unique 8-digit enroll codes and optional pre-defined TVs.
 */
export const POST = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  if (u.role === "location_manager") throw new HttpError(403, "Only franchise owners can bulk-import stores.");
  const { id: orgId } = await params;
  await assertOrgAccess(u, orgId);
  const b = await body(req);
  const list = Array.isArray(b.stores) ? (b.stores as BulkStoreInput[]) : [];
  if (!list.length || list.length > 100) throw new HttpError(400, "Provide between 1 and 100 stores.");

  const created = await tx(async (query) => {
    const out: { id: string; name: string; enroll_code: string; screens: number }[] = [];
    for (const raw of list) {
      const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 120) : "";
      if (!name) throw new HttpError(400, "Every store row needs a name.");
      const tz = typeof raw.timezone === "string" && raw.timezone.trim() ? raw.timezone.trim().slice(0, 60) : "America/New_York";
      const menuId = typeof raw.defaultMenuId === "string" && UUID.test(raw.defaultMenuId) ? raw.defaultMenuId : null;
      let loc: { id: string; name: string; enroll_code: string } | undefined;
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = randomCode();
        const rows = await query<{ id: string; name: string; enroll_code: string }>(
          `insert into locations (org_id, name, address, city, state, zip, phone, timezone, enroll_code, default_menu_id)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           on conflict (enroll_code) do nothing
           returning id, name, enroll_code`,
          [
            orgId,
            name,
            String(raw.address ?? "").trim().slice(0, 200),
            String(raw.city ?? "").trim().slice(0, 80),
            String(raw.state ?? "").trim().slice(0, 40),
            String(raw.zip ?? "").trim().slice(0, 20),
            String(raw.phone ?? "").trim().slice(0, 40),
            tz,
            code,
            menuId,
          ],
        );
        if (rows[0]) { loc = rows[0]; break; }
      }
      if (!loc) throw new HttpError(503, "Could not generate unique enroll code.");
      const screenNames = Array.isArray(raw.screenNames)
        ? raw.screenNames.map((s) => String(s).trim().slice(0, 80)).filter(Boolean).slice(0, 12)
        : [];
      for (const sName of screenNames) {
        await query("insert into screens (location_id, name, menu_id) values ($1, $2, $3)", [loc.id, sName, menuId]);
      }
      out.push({ id: loc.id, name: loc.name, enroll_code: loc.enroll_code, screens: screenNames.length });
    }
    return out;
  });

  await logActivity(u, {
    orgId,
    locationId: null,
    action: "store.bulk_add",
    targetId: null,
    targetName: `${created.length} stores`,
    summary: `bulk-imported ${created.length} store${created.length === 1 ? "" : "s"} from CSV`,
  });
  return json({ created }, 201);
});
