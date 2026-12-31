import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, assertOrgAccess, HttpError } from "@/lib/auth";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/orgs/[id]/library — List reusable section/component library items (#13). */
export const GET = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  const { id } = await params;
  await assertOrgAccess(u, id);
  const items = await q<{ id: string; name: string; kind: string; element: unknown; created_at: string }>(
    "select id, name, kind, element, created_at from section_library where org_id = $1 order by created_at desc limit 100",
    [id],
  );
  return json(items);
});

/** POST /api/orgs/[id]/library — Save a styled element/section to the franchise's reusable library. */
export const POST = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const { id } = await params;
  await assertOrgAccess(u, id);
  const b = await body(req);
  const name = str(b.name, "name", 80);
  if (!b.element || typeof b.element !== "object" || typeof b.element.type !== "string") {
    throw new HttpError(400, "Invalid element");
  }
  const kind = String(b.element.type).slice(0, 24);
  const row = await q1<{ id: string; name: string; kind: string; element: unknown; created_at: string }>(
    "insert into section_library (org_id, name, kind, element) values ($1, $2, $3, $4) returning id, name, kind, element, created_at",
    [id, name, kind, JSON.stringify(b.element)],
  );
  return json(row, 201);
});
