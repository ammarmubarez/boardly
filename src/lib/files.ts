import { q, q1 } from "./db";
import { deleteAsset } from "./storage";
import { logActivity } from "./activity";
import { HttpError, type User } from "./auth";
import type { Design, Slide } from "./design";

/**
 * A franchise's files (the pictures and videos it uploaded): where each is used, which store it belongs to, and how
 * much room they take in the database. Shown on the franchise's Files tab and on Boardly's home page.
 */

export interface MenuRef { id: string; name: string; location_id: string | null }
export interface FileRow {
  id: string; filename: string; mime: string; size: number; created_at: string;
  /** the store it was uploaded for (an upload from a store's menu); null for the whole franchise */
  location_id: string | null;
  usedOn: MenuRef[];
  /** the store whose room it counts against: the one it was uploaded for, or the only store whose menus use it */
  store: string | null;
}

/** What the database holds now, from the database itself. Supabase's free plan holds 500 MB. */
export const DB_LIMIT = (Number(process.env.BOARDLY_DB_LIMIT_MB) || 500) * 1024 * 1024;

const mentions = (designText: string, id: string) => designText.includes(id);

/** Every menu of these franchises with its design as text (to find which files it shows). */
async function menusOf(orgIds: string[] | null) {
  return q<MenuRef & { org_id: string; d: string }>(
    `select id, name, location_id, org_id, design::text as d from menus ${orgIds ? "where org_id = any($1)" : ""} order by name`,
    orgIds ? [orgIds] : [],
  );
}

function attach<T extends { id: string; location_id: string | null }>(files: T[], menus: (MenuRef & { d: string })[]) {
  return files.map((f) => {
    const usedOn = menus.filter((m) => mentions(m.d, f.id)).map(({ id, name, location_id }) => ({ id, name, location_id }));
    const stores = new Set(usedOn.map((m) => m.location_id));
    const store = f.location_id ?? (stores.size === 1 && !stores.has(null) ? [...stores][0] : null);
    return { ...f, usedOn, store };
  });
}

/** A franchise's files, newest first. */
export async function listFiles(orgId: string): Promise<FileRow[]> {
  const files = await q<Omit<FileRow, "usedOn" | "store">>(
    "select id, filename, mime, size, created_at, location_id from assets where org_id = $1 and ready order by created_at desc", [orgId]);
  return attach(files, await menusOf([orgId]));
}

/**
 * Remove a file. It comes off every menu that shows it too (a slide that was only that file goes; a menu is never
 * left without a slide), so no TV is left with a blank space. Owners and Boardly's team only.
 */
export async function deleteFile(u: User, id: string) {
  if (u.role === "location_manager") throw new HttpError(403, "Only the franchise's owners can delete its files");
  const a = await q1<{ id: string; org_id: string; filename: string; location_id: string | null }>("select id, org_id, filename, location_id from assets where id = $1", [id]);
  if (!a || (u.role !== "platform_admin" && a.org_id !== u.org_id)) throw new HttpError(404, "Not found");
  const menus = (await menusOf([a.org_id])).filter((m) => mentions(m.d, id));
  for (const m of menus) {
    const design = JSON.parse(m.d) as Design;
    const slides = design.slides
      .map((s) => {
        const elements = s.elements.filter((e) => !("assetId" in e && e.assetId === id))
          // a video whose cover picture this was keeps playing, without the cover
          .map((e) => (e.type === "video" && e.poster === id ? { ...e, poster: undefined, coverAt: undefined } : e));
        // a slide that was this file alone goes; one with other things keeps them
        return elements.length === 0 && s.elements.length > 0 ? null : { ...s, elements };
      })
      .filter((s): s is Slide => s !== null);
    const next: Design = { ...design, slides: slides.length ? slides : [{ id: design.slides[0]?.id ?? "s1", duration: 12, background: design.slides[0]?.background ?? "#111111", elements: [] }] };
    await q("update menus set design = $2, version = version + 1, updated_at = now() where id = $1", [m.id, JSON.stringify(next)]);
  }
  await q("delete from assets where id = $1", [id]); // its pieces go with it (on delete cascade)
  await deleteAsset(id);
  await logActivity(u, {
    orgId: a.org_id, locationId: a.location_id, action: "file.delete", targetId: id, targetName: a.filename,
    summary: `deleted the file “${a.filename}”${menus.length ? `, taking it off ${menus.map((m) => `“${m.name}”`).join(", ")}` : ""}`,
  });
  return { menus: menus.map((m) => m.name) };
}

export interface StorageReport {
  db: number; limit: number;
  /** what takes the room: files, TV screenshots, history, the rest */
  parts: { label: string; bytes: number }[];
  franchises: { id: string; name: string; files: number; bytes: number; stores: { id: string | null; name: string; files: number; bytes: number }[] }[];
}

/** The database's size and what takes it, with each franchise's and store's files (Boardly's home page). */
export async function storageReport(): Promise<StorageReport> {
  const db = Number((await q1<{ n: string }>("select pg_database_size(current_database())::bigint as n"))?.n ?? 0);
  const rel = async (t: string) => Number((await q1<{ n: string }>("select coalesce(pg_total_relation_size(to_regclass($1)), 0)::bigint as n", [t]))?.n ?? 0);
  const files = (await rel("asset_parts")) + (await rel("asset_blobs"));
  const shots = await rel("screen_snapshots");
  const history = await rel("activity");
  const parts = [
    { label: "Pictures and videos", bytes: files },
    { label: "TV screenshots", bytes: shots },
    { label: "History", bytes: history },
    { label: "Menus, stores, TVs and the rest", bytes: Math.max(0, db - files - shots - history) },
  ];

  const orgs = await q<{ id: string; name: string }>("select id, name from organizations order by name");
  const stores = await q<{ id: string; org_id: string; name: string }>("select id, org_id, name from locations order by name");
  const assets = await q<{ id: string; org_id: string; size: number; location_id: string | null }>("select id, org_id, size, location_id from assets where ready");
  const withStore = attach(assets, await menusOf(null));
  const franchises = orgs.map((o) => {
    const mine = withStore.filter((f) => f.org_id === o.id);
    const sum = (fs: typeof mine) => fs.reduce((t, f) => t + Number(f.size), 0);
    const rows = stores.filter((s) => s.org_id === o.id).map((s) => {
      const fs = mine.filter((f) => f.store === s.id);
      return { id: s.id as string | null, name: s.name, files: fs.length, bytes: sum(fs) };
    });
    const shared = mine.filter((f) => !f.store || !rows.some((r) => r.id === f.store));
    rows.push({ id: null, name: "Whole franchise (shared by its stores)", files: shared.length, bytes: sum(shared) });
    return { id: o.id, name: o.name, files: mine.length, bytes: sum(mine), stores: rows.sort((a, b) => b.bytes - a.bytes) };
  }).sort((a, b) => b.bytes - a.bytes);
  return { db, limit: DB_LIMIT, parts, franchises };
}
