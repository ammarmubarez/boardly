import { DB_LIMIT_MB, q, q1 } from "./db";
import { deleteAsset } from "./storage";
import { logActivity } from "./activity";
import { HttpError, managesFiles, type User } from "./auth";
import { dropFileFromDrafts } from "./drafts";
import { withoutFile, type Design } from "./design";

/**
 * A franchise's files (the pictures and videos it uploaded): where each is used, which store it belongs to, and how
 * much room they take in the database. Shown on each store's Files tab and in Analytics.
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
export const DB_LIMIT = DB_LIMIT_MB * 1024 * 1024;

const mentions = (designText: string, id: string) => designText.includes(id);

/** Every menu of these franchises with its design as text, and its draft's, to find which files it shows. */
async function menusOf(orgIds: string[] | null) {
  return q<MenuRef & { org_id: string; d: string; draft: string }>(
    `select id, name, location_id, org_id, design::text as d, coalesce((select (r.design - 'movie')::text from menu_drafts r where r.menu_id = menus.id), '') as draft
       from menus ${orgIds ? "where org_id = any($1)" : ""} order by name`,
    orgIds ? [orgIds] : [],
  );
}

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

function attach<T extends { id: string; location_id: string | null }>(files: T[], menus: (MenuRef & { d: string; draft: string })[]) {
  const byFile = new Map<string, MenuRef[]>();
  for (let i = 0; i < menus.length; i++) {
    const m = menus[i];
    const ref: MenuRef = { id: m.id, name: m.name, location_id: m.location_id };
    const seen = new Set<string>();
    for (const src of [m.d, m.draft]) {
      if (!src) continue;
      UUID_RE.lastIndex = 0;
      let hit: RegExpExecArray | null;
      while ((hit = UUID_RE.exec(src)) !== null) {
        const uid = hit[0].toLowerCase();
        if (seen.has(uid)) continue;
        seen.add(uid);
        let list = byFile.get(uid);
        if (!list) { list = []; byFile.set(uid, list); }
        list.push(ref);
      }
    }
  }
  return files.map((f) => {
    const usedOn = byFile.get(f.id.toLowerCase()) ?? [];
    let store: string | null = f.location_id;
    if (!store && usedOn.length) {
      let only: string | null = null;
      let valid = true;
      for (let i = 0; i < usedOn.length; i++) {
        const lid = usedOn[i].location_id;
        if (!lid) { valid = false; break; }
        if (only === null) only = lid;
        else if (only !== lid) { valid = false; break; }
      }
      if (valid) store = only;
    }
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
 * The files of one store: on a menu it can show (its own or a shared one), uploaded for it, or uploaded for the whole
 * franchise and not used yet. Files only other stores use are on those stores' pages.
 */
export async function storeFiles(orgId: string, storeId: string) {
  return (await listFiles(orgId)).filter((f) => f.location_id === storeId
    || (f.usedOn.length ? f.usedOn.some((m) => !m.location_id || m.location_id === storeId) : !f.location_id));
}

/**
 * Who may delete a file: Boardly's team and the franchise's owners any of its files; a store manager the files
 * uploaded for their own store (a franchise-wide file stays the owners'), or any of them once the owners let them
 * manage files (Team → Edit → Can manage files).
 */
export function canDeleteFile(u: User, a: { org_id: string; location_id: string | null }) {
  if (u.role === "platform_admin") return true;
  if (a.org_id !== u.org_id) return false;
  return managesFiles(u) || (!!a.location_id && a.location_id === u.location_id);
}

/**
 * Remove a file. It comes off every menu that shows it too (a slide that was only that file goes; a menu is never
 * left without a slide), so no TV is left with a blank space. `unusedOnly`: a file a menu still shows is kept. A store manager can't delete a file that other stores'
 * or franchise-wide menus show. Returns the menus it came off, with their new versions.
 */
export async function deleteFile(u: User, id: string, unusedOnly = false) {
  const a = await q1<{ id: string; org_id: string; filename: string; location_id: string | null }>("select id, org_id, filename, location_id from assets where id = $1", [id]);
  if (!a || (u.role !== "platform_admin" && a.org_id !== u.org_id)) throw new HttpError(404, "Not found");
  if (!canDeleteFile(u, a)) throw new HttpError(403, "Only the franchise's owners can delete files uploaded for the whole franchise");
  const menus = (await menusOf([a.org_id])).filter((m) => mentions(m.d + m.draft, id));
  if (unusedOnly && menus.length) return { menus: [], versions: {}, kept: true };
  if (!managesFiles(u) && menus.some((m) => m.location_id !== u.location_id)) {
    throw new HttpError(403, "This file is also on menus outside your store, so only the franchise's owners can delete it");
  }
  const versions: Record<string, number> = {};
  for (const m of menus) {
    if (!mentions(m.d, id)) continue; // only on its draft
    const next = withoutFile(JSON.parse(m.d) as Design, id);
    const row = await q1<{ version: number }>("update menus set design = $2, version = version + 1, updated_at = now() where id = $1 returning version", [m.id, JSON.stringify(next)]);
    if (row) versions[m.id] = row.version;
  }
  await dropFileFromDrafts(a.org_id, id);
  await q("delete from assets where id = $1", [id]); // its pieces go with it (on delete cascade)
  await deleteAsset(id);
  await logActivity(u, {
    orgId: a.org_id, locationId: a.location_id, action: "file.delete", targetId: id, targetName: a.filename,
    summary: `deleted the file “${a.filename}”${menus.length ? `, taking it off ${menus.map((m) => `“${m.name}”`).join(", ")}` : ""}`,
  });
  return { menus: menus.map((m) => m.name), versions };
}

export interface StorageReport {
  db: number; limit: number;
  /** what takes the room: files, TV screenshots, history, the rest */
  parts: { label: string; bytes: number }[];
  franchises: { id: string; name: string; files: number; bytes: number; stores: { id: string | null; name: string; files: number; bytes: number }[] }[];
}

/** The database's size and what takes it, with each franchise's and store's files (Analytics). */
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
