import { route, json, body } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, assertOrgAccess, HttpError } from "@/lib/auth";
import type { BrandKit } from "@/lib/design";

type Ctx = { params: Promise<{ id: string }> };

const HEX = /^#[0-9a-f]{6}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** GET /api/orgs/[id]/brand-kit — Read franchise Brand Kit (#10). */
export const GET = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  const { id } = await params;
  await assertOrgAccess(u, id);
  const row = await q1<{ brand_kit: BrandKit }>("select brand_kit from organizations where id = $1", [id]);
  if (!row) throw new HttpError(404, "Organization not found");
  return json(row.brand_kit ?? {});
});

/** PUT /api/orgs/[id]/brand-kit — Update franchise Brand Kit (owners & platform admins). */
export const PUT = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  if (u.role === "location_manager") throw new HttpError(403, "Only franchise owners can edit the Brand Kit.");
  const { id } = await params;
  await assertOrgAccess(u, id);
  const b = await body(req);
  const colors: string[] = Array.isArray(b.colors)
    ? Array.from(new Set<string>(b.colors.filter((c: unknown): c is string => typeof c === "string" && HEX.test(c.trim())).map((c: string) => c.trim().toLowerCase()))).slice(0, 12)
    : [];
  const fonts: string[] = Array.isArray(b.fonts)
    ? Array.from(new Set<string>(b.fonts.filter((f: unknown): f is string => typeof f === "string" && f.trim().length > 0 && f.length <= 120).map((f: string) => f.trim()))).slice(0, 6)
    : [];
  const logoAssetId = typeof b.logoAssetId === "string" && UUID.test(b.logoAssetId) ? b.logoAssetId : null;
  const priceStyle = typeof b.priceStyle === "string" && b.priceStyle.length <= 20 ? b.priceStyle.trim() : "$0.00";
  const kit: BrandKit = { colors, fonts, logoAssetId, priceStyle };
  await q("update organizations set brand_kit = $2 where id = $1", [id, JSON.stringify(kit)]);
  return json({ ok: true, brandKit: kit });
});
