import { q, q1 } from "./db";
import { hoursOf, hoursSummary } from "./store-hours";
import { hoursText } from "./tv-updates";
import { getLocationFor, getMenuFor, HttpError, type User } from "./auth";
import { assertMenuAssignable } from "./locations";
import { extractPrices } from "./prices";
import type { Design } from "./design";

/**
 * History. Every change made from the dashboard is written here with who made it, a plain-English summary, a list
 * of what changed (old → new), and — for changes that can be undone — the state before and after. Undoing applies
 * the "before" state with the same permission checks as making the change, and is itself recorded (so it can be
 * redone).
 */

export interface Change { label: string; from?: string; to?: string }

export type Action =
  | "menu.create" | "menu.edit" | "menu.additems" | "menu.delete" | "menu.rollout"
  | "prices.edit"
  | "store.create" | "store.edit" | "store.delete" | "store.code" | "store.bulk_add"
  | "screen.add" | "screen.edit" | "screen.delete" | "screen.swap" | "screen.disconnect" | "screen.connect"
  | "franchise.create" | "franchise.rename" | "franchise.updates" | "franchise.alerts" | "franchise.logo" | "store.hours"
  | "team.add" | "team.edit" | "team.remove" | "team.password"
  | "ai.key" | "ai.remove"
  | "file.delete";

/** What undoing each action does (and which action records it, so an undo can be redone). */
const INVERSE: Partial<Record<Action, Action>> = {
  "menu.create": "menu.delete", "menu.delete": "menu.create", "menu.edit": "menu.edit", "menu.additems": "menu.edit",
  "prices.edit": "prices.edit", "store.edit": "store.edit",
  "screen.add": "screen.delete", "screen.delete": "screen.add", "screen.edit": "screen.edit", "screen.swap": "screen.swap",
  "franchise.rename": "franchise.rename",
};
export const undoable = (action: string) => action in INVERSE;

export const KINDS = { menu: "Menus", prices: "Prices", store: "Stores", screen: "Screens", team: "Team", franchise: "Franchise", ai: "AI assistant", file: "Files" } as const;
export type Kind = keyof typeof KINDS;

/** Edits by the same person to the same thing within this window become one entry (one Save after another). */
const MERGE_MINUTES = 10;
const MERGES = new Set<Action>(["menu.edit", "prices.edit", "store.edit", "screen.edit"]);

export interface LogEntry {
  orgId: string;
  locationId?: string | null;
  action: Action;
  targetId?: string | null;
  targetName?: string;
  summary: string;
  details?: Change[];
  before?: unknown;
  after?: unknown;
  undoOf?: string | null;
}

/** Records a change. Never throws: history must not break the change itself. */
export async function logActivity(u: User, e: LogEntry) {
  try {
    const who = u.name || u.email;
    const locName = e.locationId ? (await q1<{ name: string }>("select name from locations where id = $1", [e.locationId]))?.name ?? "" : "";
    if (MERGES.has(e.action) && e.targetId && !e.undoOf) {
      // the latest entry for this thing, if it's this person's same kind of edit from a moment ago
      const last = await q1<{ id: string; user_id: string; action: string; before: any; undone_at: string | null; undo_of: string | null; recent: boolean }>(
        `select id, user_id, action, before, undone_at, undo_of, created_at > now() - interval '${MERGE_MINUTES} minutes' as recent
           from activity where target_id = $1 order by created_at desc limit 1`, [e.targetId]);
      if (last && last.user_id === u.id && last.action === e.action && !last.undone_at && !last.undo_of && last.recent
        && JSON.stringify(last.before ?? null) !== "null") {
        const before = mergeBefore(e.action, last.before, e.before);
        const details = describe(e.action, before, e.after);
        if (!details.length) {
          // back to how it was: nothing left to show
          await q("delete from activity where id = $1", [last.id]);
          return;
        }
        await q(
          `update activity set after = $2, before = $3, details = $4, summary = $5, target_name = $6, updated_at = now(), created_at = now()
            where id = $1`,
          [last.id, JSON.stringify(e.after ?? null), JSON.stringify(before), JSON.stringify(details.length ? details : e.details ?? []), e.summary, e.targetName ?? ""]);
        return;
      }
    }
    const details = e.details ?? (e.before !== undefined && e.after !== undefined ? describe(e.action, e.before, e.after) : []);
    if (MERGES.has(e.action) && !e.undoOf && !details.length) return; // saved without changing anything
    await q(
      `insert into activity (org_id, location_id, location_name, user_id, user_name, action, target_id, target_name, summary, details, before, after, undo_of)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [e.orgId, e.locationId ?? null, locName, u.id, who, e.action, e.targetId ?? null, e.targetName ?? "", e.summary,
        JSON.stringify(details), e.before === undefined ? null : JSON.stringify(e.before), e.after === undefined ? null : JSON.stringify(e.after),
        e.undoOf ?? null]);
  } catch (err) {
    console.error("[activity]", err);
  }
}

/** Two price edits in a row: keep the first "before" of every store price the second one touched too. */
function mergeBefore(action: Action, first: any, second: any) {
  if (action !== "prices.edit") return first;
  const overrides = { ...(second?.overrides ?? {}) };
  for (const [store, prices] of Object.entries<any>(first?.overrides ?? {})) overrides[store] = { ...(overrides[store] ?? {}), ...prices };
  return { ...second, ...first, overrides, design: first?.design ?? second?.design };
}

// ---------------------------------------------------------------- what changed, in words

const money = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));
const priceLabel = (e: { name: string; size: string; category: string }) => [e.name, e.size].filter(Boolean).join(" · ") || e.category;

/** "Latte · 12 oz: 4.00 → 4.50" lines and "Slide 2 changed" lines between two designs. */
export function designChanges(a: Design | undefined, b: Design | undefined): Change[] {
  if (!a || !b) return [];
  const out: Change[] = [];
  const pa = new Map(extractPrices(a).map((e) => [e.key, e]));
  const pb = new Map(extractPrices(b).map((e) => [e.key, e]));
  for (const [k, e] of pb) {
    const old = pa.get(k);
    if (!old) out.push({ label: `Added ${priceLabel(e)}`, to: e.price });
    else if (old.price !== e.price) out.push({ label: priceLabel(e), from: old.price, to: e.price });
  }
  for (const [k, e] of pa) if (!pb.has(k)) out.push({ label: `Removed ${priceLabel(e)}`, from: e.price });
  // anything else: which slides changed
  const strip = (d: Design) => JSON.stringify(d.slides.map((s) => ({ ...s, elements: s.elements.map(withoutPrices) })));
  if (a.slides.length !== b.slides.length) out.push({ label: "Slides", from: String(a.slides.length), to: String(b.slides.length) });
  else if (strip(a) !== strip(b)) {
    const changed = a.slides.map((s, i) => JSON.stringify({ ...s, elements: s.elements.map(withoutPrices) }) !== JSON.stringify({ ...b.slides[i], elements: b.slides[i].elements.map(withoutPrices) }) ? i + 1 : 0).filter(Boolean);
    out.push({ label: changed.length === 1 ? `Design of slide ${changed[0]} changed` : `Design of slides ${changed.join(", ")} changed` });
  }
  return out;
}
function withoutPrices(el: any) {
  if (el.type === "table") return { ...el, rows: el.rows.map((r: any) => ({ ...r, prices: [] })) };
  if (el.type === "menu") return { ...el, items: el.items.map((i: any) => ({ ...i, price: "" })) };
  if (el.type === "html") return { ...el, prices: el.prices.map((p: any) => ({ ...p, price: "" })) };
  return el;
}

const STORE_FIELDS: [string, string][] = [["name", "Name"], ["address", "Street address"], ["city", "City"], ["state", "State"], ["zip", "ZIP"], ["phone", "Phone"], ["timezone", "Time zone"], ["default_menu_name", "Default menu"]];

export function describe(action: Action | string, before: any, after: any): Change[] {
  switch (action) {
    case "menu.additems": // from the point of sale: an entry of its own, so undoing it keeps the edits just before it
    case "menu.edit": {
      const out: Change[] = [];
      if (before?.name !== after?.name) out.push({ label: "Menu name", from: before?.name, to: after?.name });
      return [...out, ...designChanges(before?.design, after?.design)];
    }
    case "prices.edit": {
      const out: Change[] = [];
      const labels: Record<string, string> = after?.labels ?? before?.labels ?? {};
      if (before?.design && after?.design) out.push(...designChanges(before.design, after.design).map((c) => ({ ...c, label: `${c.label} (every store)` })));
      const stores: Record<string, string> = after?.storeNames ?? before?.storeNames ?? {};
      const ids = new Set([...Object.keys(before?.overrides ?? {}), ...Object.keys(after?.overrides ?? {})]);
      for (const sid of ids) {
        const b = before?.overrides?.[sid] ?? {}, a = after?.overrides?.[sid] ?? {};
        for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
          if ((b[k] ?? null) === (a[k] ?? null)) continue;
          out.push({ label: `${labels[k] ?? k} at ${stores[sid] ?? "a store"}`, from: b[k] ?? "menu price", to: a[k] ?? "menu price" });
        }
      }
      return out;
    }
    case "store.edit":
      return STORE_FIELDS.filter(([k]) => (before?.[k] ?? "") !== (after?.[k] ?? "")).map(([k, label]) => ({ label, from: money(before?.[k]), to: money(after?.[k]) }));
    case "screen.edit": {
      const out: Change[] = [];
      if (before?.name !== after?.name) out.push({ label: "Name", from: before?.name, to: after?.name });
      if ((before?.menu_id ?? null) !== (after?.menu_id ?? null)) out.push({ label: "Shows", from: before?.menu_name || "Store default menu", to: after?.menu_name || "Store default menu" });
      const turn = (r: any) => (r === 90 ? "Turned right (portrait)" : r === 270 ? "Turned left (portrait)" : "Normal");
      if (before && after && "rotation" in before && (before.rotation ?? 0) !== (after.rotation ?? 0)) out.push({ label: "Mounted", from: turn(before.rotation), to: turn(after.rotation) });
      const part = (p: any) => (p == null ? "The whole menu" : `Part ${p + 1} from the left`);
      if (before && after && "span_part" in before && (before.span_part ?? null) !== (after.span_part ?? null)) out.push({ label: "Shows part", from: part(before.span_part), to: part(after.span_part) });
      return out;
    }
    case "franchise.rename":
      return [{ label: "Name", from: before?.name, to: after?.name }];
    case "franchise.updates": {
      const t = (x: any) => !x ? "" : x.auto === false ? "Off" : x.from == null ? "The franchise's hours" : hoursText(x.from, x.to);
      return [{ label: "TV app updates", from: t(before), to: t(after) }];
    }
    case "franchise.alerts": {
      const t = (x: any) => !x ? "" : x.on === false ? "Off" : `After ${x.minutes} minutes`;
      return [{ label: "Offline alerts", from: t(before), to: t(after) }];
    }
    case "store.hours":
      return [{ label: "Opening hours", from: hoursSummary(hoursOf(before?.hours)), to: hoursSummary(hoursOf(after?.hours)) }];
    default:
      return [];
  }
}

// ---------------------------------------------------------------- snapshots

export async function menuName(id: string | null | undefined) {
  return id ? (await q1<{ name: string }>("select name from menus where id = $1", [id]))?.name ?? "" : "";
}

export async function storeSnapshot(id: string) {
  const l = await q1<any>("select name, address, city, state, zip, phone, timezone, default_menu_id from locations where id = $1", [id]);
  return l ? { ...l, default_menu_name: await menuName(l.default_menu_id) } : null;
}

export async function screenSnapshot(id: string) {
  const s = await q1<any>("select id, location_id, name, menu_id, rotation, span_part from screens where id = $1", [id]);
  return s ? { ...s, menu_name: await menuName(s.menu_id) } : null;
}

/** The price lines of a menu ("Latte · 12 oz") by key, so history can name store prices. */
export function priceLabels(design: Design) {
  return Object.fromEntries(extractPrices(design).map((e) => [e.key, priceLabel(e)]));
}

// ---------------------------------------------------------------- reading

export interface ActivityRow {
  id: string; org_id: string; location_id: string | null; location_name: string; user_id: string | null; user_name: string;
  action: string; target_id: string | null; target_name: string; summary: string; details: Change[];
  undo_of: string | null; undone_at: string | null; undone_by_name: string; created_at: string;
  can_undo: boolean; newer: number; user_color: string | null; user_email: string | null;
}

export interface ActivityFilter { orgId?: string; storeId?: string; userId?: string; kind?: string; before?: string; limit?: number }

/** History the user may see: admins everything, owners their franchise, managers their store. Newest first. */
export async function listActivity(u: User, f: ActivityFilter = {}): Promise<{ items: ActivityRow[]; more: boolean }> {
  const where: string[] = [];
  const params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  if (u.role === "org_owner") where.push(`a.org_id = ${p(u.org_id)}`);
  if (u.role === "location_manager") where.push(`a.location_id = ${p(u.location_id)}`);
  if (f.orgId) where.push(`a.org_id = ${p(f.orgId)}`);
  if (f.storeId) where.push(`a.location_id = ${p(f.storeId)}`);
  if (f.userId) where.push(`a.user_id = ${p(f.userId)}`);
  if (f.kind && f.kind in KINDS) where.push(`a.action like ${p(`${f.kind}.%`)}`);
  if (f.before) where.push(`a.created_at < ${p(f.before)}`);
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 200);
  const rows = await q<any>(
    `select a.id, a.org_id, a.location_id, a.location_name, a.user_id, a.user_name, a.action, a.target_id, a.target_name, a.summary,
            a.details, a.undo_of, a.undone_at, a.undone_by_name, a.created_at,
            (a.before is not null) as has_before,
            ((coalesce(a.before ? 'franchiseMenu', false) or coalesce(a.after ? 'franchiseMenu', false))
              and (coalesce(a.before ? 'design', false) or coalesce(a.after ? 'design', false))) as franchise_design,
            u.avatar_color as user_color, u.email as user_email,
            (select count(*)::int from activity n
              where n.target_id = a.target_id and n.created_at > a.created_at and n.undone_at is null
                and (n.undo_of is null or n.undo_of <> a.id)) as newer
       from activity a left join users u on u.id = a.user_id
      where ${where.length ? where.join(" and ") : "true"}
      order by a.created_at desc limit ${limit + 1}`, params);
  const items = rows.slice(0, limit).map(({ has_before, franchise_design, ...r }) => ({
    ...r,
    created_at: new Date(r.created_at).toISOString(),
    undone_at: r.undone_at && new Date(r.undone_at).toISOString(),
    can_undo: !r.undone_at && undoable(r.action) && Boolean(has_before) && mayUndo(u, r, franchise_design ? { franchiseMenu: true, design: true } : null, null),
  }));
  return { items, more: rows.length > limit };
}

/** Whether this person could make (so undo) this change. The undo itself checks again, on the real rows. */
function mayUndo(u: User, r: { org_id: string; location_id: string | null; action: string }, before: any, after: any) {
  if (u.role === "platform_admin") return true;
  if (u.org_id !== r.org_id) return false;
  if (u.role === "org_owner") return true;
  if (r.location_id !== u.location_id) return false;
  if (r.action === "franchise.rename") return false;
  if (r.action === "prices.edit" && (before?.franchiseMenu || after?.franchiseMenu) && (before?.design || after?.design)) return false;
  return true;
}

// ---------------------------------------------------------------- undo

/**
 * Undo one entry: put back its "before" state. `force` is needed when the same thing was changed again since
 * (those later changes are overwritten).
 */
export async function undoActivity(u: User, id: string, force = false) {
  const a = await q1<any>("select * from activity where id = $1", [id]);
  if (!a) throw new HttpError(404, "That change isn't in the history");
  const visible = u.role === "platform_admin" || (u.org_id === a.org_id && (u.role === "org_owner" || a.location_id === u.location_id));
  if (!visible) throw new HttpError(404, "That change isn't in the history");
  if (a.undone_at) throw new HttpError(409, "That change was already undone");
  if (!undoable(a.action) || a.before === null) throw new HttpError(400, "This change can't be undone");
  if (!mayUndo(u, a, a.before, a.after)) throw new HttpError(403, "Only the franchise owner can undo this change");
  const newer = a.target_id ? (await q1<{ n: number }>(
    `select count(*)::int as n from activity where target_id = $1 and created_at > $2 and undone_at is null and (undo_of is null or undo_of <> $3)`,
    [a.target_id, a.created_at, a.id]))!.n : 0;
  if (newer && !force) throw new HttpError(409, `It was changed again since. Undoing this also undoes the ${newer === 1 ? "later change" : `${newer} later changes`}.`);

  const b = a.before, inverse = INVERSE[a.action as Action]!;
  let log: Omit<LogEntry, "orgId" | "action"> & { locationId?: string | null };

  switch (a.action as Action) {
    case "menu.additems": // from the point of sale: an entry of its own, so undoing it keeps the edits just before it
    case "menu.edit": {
      const m = await getMenuFor(u, a.target_id).catch(() => { throw new HttpError(404, "That menu no longer exists"); });
      await q("update menus set name = $2, design = $3, version = version + 1, updated_at = now() where id = $1", [m.id, b.name, JSON.stringify(b.design)]);
      log = { locationId: m.location_id, targetId: m.id, targetName: b.name, summary: `undid a change to “${b.name}”`, before: { name: m.name, design: m.design }, after: b };
      break;
    }
    case "menu.create": {
      const m = await getMenuFor(u, a.target_id).catch(() => { throw new HttpError(404, "That menu was already deleted"); });
      const snap = await menuDeleteSnapshot(m.id);
      await q("delete from menus where id = $1", [m.id]);
      log = { locationId: m.location_id, targetId: m.id, targetName: m.name, summary: `undid creating “${m.name}”, which deleted it`, before: snap, after: null };
      break;
    }
    case "menu.delete": {
      if (await q1("select 1 from menus where id = $1", [b.id])) throw new HttpError(409, "That menu is back already");
      if (b.location_id) await getLocationFor(u, b.location_id).catch(() => { throw new HttpError(404, "Its store no longer exists"); });
      else if (u.role === "location_manager") throw new HttpError(403, "Only the franchise owner can bring back a franchise menu");
      await restoreMenu(b);
      log = { locationId: b.location_id, targetId: b.id, targetName: b.name, summary: `brought back the menu “${b.name}”`, before: { id: b.id }, after: { id: b.id, name: b.name, location_id: b.location_id } };
      break;
    }
    case "prices.edit": {
      const menu = await q1<any>("select * from menus where id = $1", [b.menuId]);
      if (!menu || (u.role !== "platform_admin" && menu.org_id !== u.org_id)) throw new HttpError(404, "That menu no longer exists");
      const now: any = { menuId: menu.id, labels: b.labels, storeNames: b.storeNames, franchiseMenu: b.franchiseMenu, overrides: {} };
      if (b.design) {
        await getMenuFor(u, menu.id);
        now.design = menu.design;
        await q("update menus set design = $2, version = version + 1, updated_at = now() where id = $1", [menu.id, JSON.stringify(b.design)]);
      }
      for (const [sid, prices] of Object.entries<Record<string, string | null>>(b.overrides ?? {})) {
        const loc = await getLocationFor(u, sid).catch(() => null);
        if (!loc) continue;
        now.overrides[sid] = {};
        for (const [key, price] of Object.entries(prices)) {
          now.overrides[sid][key] = (await q1<{ price: string }>("select price from price_overrides where location_id = $1 and menu_id = $2 and key = $3", [sid, menu.id, key]))?.price ?? null;
          if (price === null) await q("delete from price_overrides where location_id = $1 and menu_id = $2 and key = $3", [sid, menu.id, key]);
          else await q(`insert into price_overrides (location_id, menu_id, key, price) values ($1,$2,$3,$4)
                        on conflict (location_id, menu_id, key) do update set price = excluded.price, updated_at = now()`, [sid, menu.id, key, price]);
        }
      }
      log = { locationId: a.location_id, targetId: menu.id, targetName: menu.name, summary: `undid price changes on “${menu.name}”`, before: now, after: b };
      break;
    }
    case "store.edit": {
      const loc = await getLocationFor(u, a.target_id).catch(() => { throw new HttpError(404, "That store no longer exists"); });
      if (b.default_menu_id) await assertMenuAssignable(b.default_menu_id, loc).catch(() => { throw new HttpError(409, `Its old default menu “${b.default_menu_name}” no longer exists`); });
      const now = await storeSnapshot(loc.id);
      await q("update locations set name=$2, address=$3, city=$4, state=$5, zip=$6, phone=$7, timezone=$8, default_menu_id=$9 where id=$1",
        [loc.id, b.name, b.address, b.city, b.state, b.zip, b.phone, b.timezone, b.default_menu_id ?? null]);
      log = { locationId: loc.id, targetId: loc.id, targetName: b.name, summary: `undid a change to the store's details`, before: now, after: b };
      break;
    }
    case "screen.add": {
      const s = await screenSnapshot(a.target_id);
      if (!s) throw new HttpError(404, "That screen was already deleted");
      await getLocationFor(u, s.location_id);
      await q("delete from screens where id = $1", [s.id]);
      log = { locationId: s.location_id, targetId: s.id, targetName: s.name, summary: `undid adding the screen “${s.name}”, which deleted it`, before: s, after: null };
      break;
    }
    case "screen.delete": {
      if (await q1("select 1 from screens where id = $1", [b.id])) throw new HttpError(409, "That screen is back already");
      const loc = await getLocationFor(u, b.location_id).catch(() => { throw new HttpError(404, "Its store no longer exists"); });
      const menuOk = b.menu_id && (await q1("select 1 from menus where id = $1 and org_id = $2", [b.menu_id, loc.org_id]));
      await q("insert into screens (id, location_id, name, menu_id, device_info) values ($1,$2,$3,$4,'{}'::jsonb)", [b.id, loc.id, b.name, menuOk ? b.menu_id : null]);
      log = { locationId: loc.id, targetId: b.id, targetName: b.name, summary: `brought back the screen “${b.name}” (its TV needs connecting again)`, before: { id: b.id }, after: b };
      break;
    }
    case "screen.edit": {
      const s = await screenSnapshot(a.target_id);
      if (!s) throw new HttpError(404, "That screen no longer exists");
      const loc = await getLocationFor(u, s.location_id);
      if (b.menu_id) await assertMenuAssignable(b.menu_id, loc).catch(() => { throw new HttpError(409, `The menu it showed, “${b.menu_name}”, no longer exists`); });
      await q("update screens set name = $2, menu_id = $3, rotation = coalesce($4, rotation), span_part = case when $5::boolean then $6 else span_part end where id = $1",
        [s.id, b.name, b.menu_id ?? null, b.rotation ?? null, "span_part" in b, b.span_part ?? null]);
      log = { locationId: s.location_id, targetId: s.id, targetName: b.name, summary: `undid a change to the screen “${b.name}”`, before: s, after: b };
      break;
    }
    case "screen.swap": {
      const [x, y] = [await screenSnapshot(b.a.id), await screenSnapshot(b.b.id)];
      if (!x || !y) throw new HttpError(404, "One of those screens no longer exists");
      await getLocationFor(u, x.location_id);
      await q("update screens set name = $2, menu_id = $3 where id = $1", [x.id, b.a.name, b.a.menu_id]);
      await q("update screens set name = $2, menu_id = $3 where id = $1", [y.id, b.b.name, b.b.menu_id]);
      log = { locationId: x.location_id, targetId: x.id, targetName: `${b.a.name} and ${b.b.name}`, summary: `swapped “${b.a.name}” and “${b.b.name}” back`, before: { a: x, b: y }, after: b };
      break;
    }
    case "franchise.rename": {
      if (u.role === "location_manager") throw new HttpError(403, "Only the franchise owner can rename the franchise");
      const org = await q1<{ name: string }>("select name from organizations where id = $1", [a.org_id]);
      if (!org) throw new HttpError(404, "That franchise no longer exists");
      await q("update organizations set name = $2 where id = $1", [a.org_id, b.name]);
      log = { targetId: a.org_id, targetName: b.name, summary: `renamed the franchise back to “${b.name}”`, before: { name: org.name }, after: b };
      break;
    }
    default:
      throw new HttpError(400, "This change can't be undone");
  }

  // later changes to the same thing were put back along with it
  if (newer) await q(
    `update activity set undone_at = now(), undone_by_name = $4
      where target_id = $1 and created_at > $2 and undone_at is null and (undo_of is null or undo_of <> $3)`,
    [a.target_id, a.created_at, a.id, u.name || u.email]);
  await q("update activity set undone_at = now(), undone_by_name = $2 where id = $1", [a.id, u.name || u.email]);
  // undoing an undo: the original change is in effect again
  if (a.undo_of) await q("update activity set undone_at = null, undone_by_name = '' where id = $1", [a.undo_of]);
  await logActivity(u, { orgId: a.org_id, action: inverse, undoOf: a.id, ...log, details: describe(inverse, log.before, log.after) });
  return { ok: true };
}

// ---------------------------------------------------------------- deleted menus

/** Everything needed to bring a deleted menu back: the menu, and the screens and stores that showed it. */
export async function menuDeleteSnapshot(id: string) {
  const m = await q1<any>("select id, org_id, location_id, name, design from menus where id = $1", [id]);
  if (!m) return null;
  const screens = (await q<{ id: string }>("select id from screens where menu_id = $1", [id])).map((s) => s.id);
  const defaults = (await q<{ id: string }>("select id from locations where default_menu_id = $1", [id])).map((l) => l.id);
  const overrides = await q<{ location_id: string; key: string; price: string }>("select location_id, key, price from price_overrides where menu_id = $1", [id]);
  return { ...m, screens, defaults, overrides };
}

async function restoreMenu(b: any) {
  await q("insert into menus (id, org_id, location_id, name, design) values ($1,$2,$3,$4,$5)", [b.id, b.org_id, b.location_id, b.name, JSON.stringify(b.design)]);
  // screens and stores that showed it and haven't been given something else since
  if (b.screens?.length) await q("update screens set menu_id = $1 where id = any($2::uuid[]) and menu_id is null", [b.id, b.screens]);
  if (b.defaults?.length) await q("update locations set default_menu_id = $1 where id = any($2::uuid[]) and default_menu_id is null", [b.id, b.defaults]);
  for (const o of b.overrides ?? []) {
    await q(`insert into price_overrides (location_id, menu_id, key, price) select $1,$2,$3,$4 where exists (select 1 from locations where id = $1)
             on conflict do nothing`, [o.location_id, b.id, o.key, o.price]);
  }
}

// ---------------------------------------------------------------- filters for the History pages

/** The stores and people the History filters offer, within what the user may see (optionally one franchise / store). */
export async function historyFilters(u: User, f: { orgId?: string; storeId?: string } = {}) {
  const orgId = u.role === "platform_admin" ? f.orgId : u.org_id!;
  const storeId = u.role === "location_manager" ? u.location_id! : f.storeId;
  const stores = storeId ? [] : await q<{ id: string; name: string }>(
    `select id, name from locations ${orgId ? "where org_id = $1" : ""} order by name`, orgId ? [orgId] : []);
  const people = await q<{ id: string; name: string }>(
    `select distinct on (a.user_id) a.user_id as id, coalesce(nullif(u.name, ''), u.email, a.user_name) as name
       from activity a left join users u on u.id = a.user_id
      where a.user_id is not null ${orgId ? "and a.org_id = $1" : ""} ${storeId ? `and a.location_id = $${orgId ? 2 : 1}` : ""}
      order by a.user_id, a.created_at desc`, [...(orgId ? [orgId] : []), ...(storeId ? [storeId] : [])]);
  const orgs = u.role === "platform_admin" && !f.orgId && !f.storeId ? await q<{ id: string; name: string }>("select id, name from organizations order by name") : [];
  return { stores, people: people.sort((a, b) => a.name.localeCompare(b.name)), orgs };
}
