import { route, json, body } from "@/lib/api";
import { q } from "@/lib/db";
import { apiUser, assertOrgAccess, HttpError, type User } from "@/lib/auth";
import { saveAsset } from "@/lib/storage";
import { canDeleteFile } from "@/lib/files";
import { MAX_UPLOAD, PART, mediaKind } from "@/lib/media";

const ALLOWED = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "video/mp4", "video/webm"]);
const BIG = `${MAX_UPLOAD / 1048576} MB`;

/** The type Boardly keeps it as: a .mov (QuickTime) or .m4v is the same kind of file as an .mp4, so TVs' browsers play it (src/lib/media.ts). */
function keptAs(f: { type: string; name: string }) {
  const mov = mediaKind(f) === "video" && !/^video\/(mp4|webm)$/.test(f.type);
  const mime = mov ? "video/mp4" : f.type;
  if (!ALLOWED.has(mime)) throw new HttpError(400, "Only PNG, JPEG, WebP, GIF, MP4, MOV or WebM files are allowed");
  return mime;
}

function orgOf(u: User, asked: unknown) {
  const orgId = u.role === "platform_admin" ? String(asked || "") : u.org_id!;
  if (!orgId) throw new HttpError(400, "orgId is required");
  return orgId;
}

/** A franchise's pictures and videos, newest first (the editor's Uploads library). */
export const GET = route(async (req) => {
  const u = await apiUser();
  const orgId = orgOf(u, new URL(req.url).searchParams.get("orgId"));
  await assertOrgAccess(u, orgId);
  const rows = await q<{ id: string; filename: string; mime: string; size: number; created_at: string; location_id: string | null }>(
    "select id, filename, mime, size, created_at, location_id from assets where org_id = $1 and ready and (mime like 'image/%' or mime like 'video/%') order by created_at desc limit 300",
    [orgId],
  );
  // canDelete: whether this person may delete it (a store manager: the files uploaded for their store)
  return json(rows.map((r) => ({ ...r, url: `/api/assets/${r.id}`, canDelete: canDeleteFile(u, { org_id: orgId, location_id: r.location_id }) })));
});

/**
 * Add a picture or video (e.g. a design exported from Canva as PNG / MP4).
 * - JSON {orgId, filename, type, size}: starts an upload; the file then comes a piece at a time
 *   (PUT /api/assets/{id}?n=0, 1, …, PART bytes each), so a big video never has to fit in the server's memory.
 *   This is what the dashboard does (uploadFile in src/lib/media.ts).
 * - A form with `file`: the whole file at once, for small files only.
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  if ((req.headers.get("content-type") || "").includes("application/json")) {
    const b = await body<{ orgId?: string; locationId?: string; filename?: string; type?: string; size?: number }>(req);
    const name = String(b.filename || "").slice(0, 200) || "upload";
    const size = Number(b.size);
    if (!Number.isInteger(size) || size <= 0) throw new HttpError(400, "size is required");
    if (size > MAX_UPLOAD) throw new HttpError(400, `“${name}” is too large (${BIG} max)`);
    const mime = keptAs({ type: String(b.type || ""), name });
    const orgId = orgOf(u, b.orgId);
    await assertOrgAccess(u, orgId);
    // the store it's for: one of this franchise's (a store manager's uploads are always for their store)
    let locationId: string | null = u.role === "location_manager" ? u.location_id : null;
    if (!locationId && b.locationId) {
      const l = await q<{ id: string }>("select id from locations where id = $1 and org_id = $2", [String(b.locationId), orgId]);
      locationId = l[0]?.id ?? null;
    }
    // uploads left unfinished a day ago won't be finished
    await q("delete from assets where org_id = $1 and not ready and created_at < now() - interval '1 day'", [orgId]);
    const row = (await q<{ id: string; mime: string }>(
      "insert into assets (org_id, filename, mime, size, ready, location_id) values ($1,$2,$3,$4,false,$5) returning id, mime", [orgId, name, mime, size, locationId],
    ))[0];
    return json({ id: row.id, mime: row.mime, url: `/api/assets/${row.id}`, part: PART }, 201);
  }

  // the whole file in one form: fine for pictures, too much memory for a big video
  if (Number(req.headers.get("content-length") || 0) > 2 * PART) throw new HttpError(413, "Send big files a piece at a time (the dashboard does this)");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "file is required");
  const mime = keptAs(file);
  if (file.size > 2 * PART) throw new HttpError(413, "Send big files a piece at a time (the dashboard does this)");
  const orgId = orgOf(u, form.get("orgId"));
  await assertOrgAccess(u, orgId);
  const row = (await q<{ id: string; mime: string }>(
    "insert into assets (org_id, filename, mime, size) values ($1,$2,$3,$4) returning id, mime", [orgId, file.name.slice(0, 200), mime, file.size],
  ))[0];
  await saveAsset(row.id, Buffer.from(await file.arrayBuffer()));
  return json({ id: row.id, mime: row.mime, url: `/api/assets/${row.id}` }, 201);
});
