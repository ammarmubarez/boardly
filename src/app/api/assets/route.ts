import { route, json } from "@/lib/api";
import { q } from "@/lib/db";
import { apiUser, assertOrgAccess, HttpError } from "@/lib/auth";
import { saveAsset } from "@/lib/storage";
import { mediaKind } from "@/lib/media";

const ALLOWED = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "video/mp4", "video/webm"]);
const MAX_BYTES = 150 * 1024 * 1024;

/** Upload an image or video (e.g. a design exported from Canva as PNG / MP4). */
export const POST = route(async (req) => {
  const u = await apiUser();
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "file is required");
  // a .mov (QuickTime) or .m4v is the same kind of file as an .mp4: kept as one, so TVs' browsers play it (src/lib/media.ts)
  const mov = mediaKind(file) === "video" && !/^video\/(mp4|webm)$/.test(file.type);
  const mime = mov ? "video/mp4" : file.type;
  if (!ALLOWED.has(mime)) throw new HttpError(400, "Only PNG, JPEG, WebP, GIF, MP4, MOV or WebM files are allowed");
  if (file.size > MAX_BYTES) throw new HttpError(400, "File is too large (150 MB max)");

  const orgId = u.role === "platform_admin" ? String(form.get("orgId") || "") : u.org_id!;
  if (!orgId) throw new HttpError(400, "orgId is required");
  await assertOrgAccess(u, orgId);

  const row = (
    await q<any>("insert into assets (org_id, filename, mime, size) values ($1,$2,$3,$4) returning id, mime", [
      orgId, file.name.slice(0, 200), mime, file.size,
    ])
  )[0];
  await saveAsset(row.id, Buffer.from(await file.arrayBuffer()));
  return json({ id: row.id, mime: row.mime, url: `/api/assets/${row.id}` }, 201);
});
