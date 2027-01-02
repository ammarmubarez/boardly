import { str } from "./api";
import { HttpError } from "./auth";
import { copyStoreIn, type StoreDetails } from "./copy-store";
import { q1, tx } from "./db";
import { uniqueCode } from "./locations";
import { MAX_STORES, MAX_TVS } from "./store-list";
import { validTimeZone } from "./stores";

export interface NewStore extends StoreDetails { tvs: number }
export interface AddedStore { id: string; name: string; enroll_code: string; tvs: number }

/** The stores in a request, checked; a mistake says which one it is in. Nameless ones are an error, not skipped. */
export function readStores(list: unknown, max = MAX_STORES): NewStore[] {
  const rows = Array.isArray(list) ? list : [];
  if (rows.length > max) throw new HttpError(400, `Add at most ${max} stores at a time`);
  return rows.map((x: any, i) => {
    if (!x || typeof x !== "object" || typeof x.name !== "string" || !x.name.trim()) throw new HttpError(400, `Store ${i + 1} needs a name`);
    const timezone = str(x.timezone, "timezone", 64, false) || "America/New_York", tvs = Number(x.tvs ?? 0);
    if (!validTimeZone(timezone)) throw new HttpError(400, `${x.name.trim()}: that isn't a time zone`);
    if (!Number.isInteger(tvs) || tvs < 0 || tvs > MAX_TVS) throw new HttpError(400, `${x.name.trim()}: a store can start with up to ${MAX_TVS} TVs`);
    return {
      name: str(x.name, "store name"), address: str(x.address, "address", 300, false), city: str(x.city, "city", 100, false),
      state: str(x.state, "state", 50, false), zip: str(x.zip, "zip", 20, false), phone: str(x.phone, "phone", 40, false), timezone, tvs,
    };
  });
}

/**
 * Opens several stores of a franchise, all or none. `like`: each is set up like that store (copy-store.ts). Otherwise
 * they show `menuId` by default, or the franchise's own logo screen if it uses one, and each gets its number of TVs,
 * waiting to be connected. The caller has checked who may do it; whose menu and store these are is checked here.
 */
export async function addStores(orgId: string, stores: NewStore[], set: { like?: string; menuId?: string | null } = {}): Promise<{ stores: AddedStore[]; like: string | null }> {
  const like = set.like ? await q1<{ id: string; org_id: string; name: string }>("select id, org_id, name from locations where id::text = $1 and org_id = $2", [set.like, orgId]) : null;
  if (set.like && !like) throw new HttpError(400, "That store can't be copied");
  if (set.menuId && !(await q1("select 1 from menus where id::text = $1 and org_id = $2 and location_id is null", [set.menuId, orgId]))) throw new HttpError(400, "That menu can't be used for these stores");
  const codes = new Set<string>();
  while (codes.size < stores.length) codes.add(await uniqueCode());
  const code = [...codes];
  const made = await tx(async (query) => {
    const out: AddedStore[] = [];
    const fallback = ((await query("select case when own_logo then logo_menu_id end as m from organizations where id = $1", [orgId])) as { m: string | null }[])[0]?.m ?? null;
    for (const [i, s] of stores.entries()) {
      if (like) {
        const c = await copyStoreIn(query, like, s, code[i]);
        out.push({ id: c.loc.id, name: s.name, enroll_code: code[i], tvs: c.tvs });
        continue;
      }
      const [loc] = (await query(
        `insert into locations (org_id, name, address, city, state, zip, phone, timezone, enroll_code, default_menu_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
        [orgId, s.name, s.address, s.city, s.state, s.zip, s.phone, s.timezone, code[i], set.menuId || fallback])) as { id: string }[];
      for (let n = 1; n <= s.tvs; n++) await query("insert into screens (location_id, name) values ($1, $2)", [loc.id, `TV ${n}`]);
      out.push({ id: loc.id, name: s.name, enroll_code: code[i], tvs: s.tvs });
    }
    return out;
  });
  return { stores: made, like: like?.name ?? null };
}
