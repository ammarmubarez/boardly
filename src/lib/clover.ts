import { SquareError as PosError, type SqItem, type SqLocation } from "./square";

/**
 * Clover's REST API, as Boardly uses it: one merchant (a Clover account is one store) and its inventory items, read
 * only. The merchant makes an API token in their Clover web dashboard (Account & Setup → API Tokens, with Inventory
 * and Merchant read access) and gives Boardly that token with their merchant ID. Items are turned into the same shape
 * as Square's (src/lib/square.ts), so prices sync the same way (src/lib/pos.ts): an item group ("Latte") with its
 * variants ("12 oz", "16 oz") is one item with variations; an item on its own has one.
 * CLOVER_BASE_URL replaces Clover's address (for tests only).
 */
export type CloverRegion = "na" | "eu" | "la" | "sandbox";
export const REGIONS: Record<CloverRegion, { label: string; base: string }> = {
  na: { label: "United States and Canada", base: "https://api.clover.com" },
  eu: { label: "Europe", base: "https://api.eu.clover.com" },
  la: { label: "Latin America", base: "https://api.la.clover.com" },
  sandbox: { label: "Sandbox (test)", base: "https://apisandbox.dev.clover.com" },
};
export const isRegion = (v: unknown): v is CloverRegion => typeof v === "string" && v in REGIONS;

const base = (region: CloverRegion) => (process.env.CLOVER_BASE_URL || REGIONS[region].base).replace(/\/$/, "");

/** A merchant ID is 13 letters and digits; one can also be pasted as a Clover dashboard link (…/m/<id>/…). */
export function merchantIdFrom(v: string): string | null {
  const s = v.trim();
  const fromUrl = /\/m\/([A-Z0-9]{10,16})(?:[/?#]|$)/i.exec(s)?.[1];
  const id = (fromUrl ?? s).toUpperCase();
  return /^[A-Z0-9]{10,16}$/.test(id) ? id : null;
}

async function call<T>(region: CloverRegion, path: string, token: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(base(region) + path, {
      headers: { accept: "application/json", authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  } catch {
    throw new PosError(0, "Couldn't reach Clover. Try again in a minute.");
  }
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) throw new PosError(401, "Clover no longer accepts Boardly's API token. Make a new one in Clover and connect again.");
    if (res.status === 403) throw new PosError(403, "Clover's API token doesn't allow reading the merchant and its inventory. Give it Merchant and Inventory read access.");
    if (res.status === 404) throw new PosError(404, "Clover doesn't know that merchant ID, or the token is for another merchant (or region).");
    if (res.status === 429) throw new PosError(429, "Clover asked Boardly to slow down. It tries again in 10 minutes.");
    throw new PosError(res.status, data?.message || `Clover said ${res.status}`);
  }
  return data as T;
}

/** The merchant, as the one "location" of its account. */
export async function merchant(region: CloverRegion, id: string, token: string): Promise<SqLocation> {
  const d = await call<any>(region, `/v3/merchants/${encodeURIComponent(id)}?expand=address`, token);
  const a = d.address ?? {};
  return { id: d.id ?? id, name: d.name ?? "", address: [a.address1, a.city].filter(Boolean).join(", ") };
}

async function all(region: CloverRegion, path: string, token: string): Promise<any[]> {
  const out: any[] = [];
  const sep = path.includes("?") ? "&" : "?";
  for (let page = 0; page < 50; page++) {
    const d = await call<any>(region, `${path}${sep}limit=1000&offset=${page * 1000}`, token);
    const got = d.elements ?? [];
    out.push(...got);
    if (got.length < 1000) break;
  }
  return out;
}

/**
 * The merchant's items, grouped like Square's: variants of an item group become one item ("Latte") with a
 * variation each, named after their options ("Small", "Hot 12 oz"). A price set at the register is null.
 */
export async function catalog(region: CloverRegion, id: string, token: string): Promise<SqItem[]> {
  const m = encodeURIComponent(id);
  const [items, groups, addons] = await Promise.all([
    all(region, `/v3/merchants/${m}/items?expand=categories,itemGroup,options`, token),
    all(region, `/v3/merchants/${m}/item_groups`, token),
    // a token that may not read these, or a merchant without them, is fine; any other trouble stops the sync (below)
    all(region, `/v3/merchants/${m}/modifier_groups?expand=modifiers,items`, token).catch((e) => { if ([400, 403, 404, 405].includes(e?.status)) return []; throw e; }),
  ]);
  // sizes kept as add-ons: one "Latte" with a "Size" question whose answers cost more. Each answer is a size with its price.
  const sizes = new Map<string, any[]>();
  for (const g of addons) {
    const mods = (g.modifiers?.elements ?? []).filter((x: any) => x.name && x.price != null);
    if (!/\bsizes?\b/i.test(g.name ?? "") || mods.length < 2) continue;
    for (const i of g.items?.elements ?? []) if (!sizes.has(i.id)) sizes.set(i.id, mods);
  }
  const groupName = new Map<string, string>(groups.map((g: any) => [g.id, g.name ?? ""]));
  const cents = (i: any) => (i.priceType === "VARIABLE" || i.price == null ? null : Number(i.price));
  const category = (i: any) => i.categories?.elements?.[0]?.name ?? "";
  const variation = (i: any, name: string) => ({ id: i.id, name, cents: cents(i), at: {}, everywhere: true, only: [], except: [], ...(i.available === false ? { out: ["*"] } : {}) });
  const extra = (i: any) => ({ ...(i.hidden ? { hidden: true } : {}), ...(i.modifiedTime ? { changed: new Date(Number(i.modifiedTime)).toISOString() } : {}) });
  const out: SqItem[] = [];
  const grouped = new Map<string, SqItem>();
  for (const i of items) {
    if (i.deleted || !i.id) continue;
    const gid = i.itemGroup?.id;
    if (!gid) {
      const own = variation(i, ""), mods = own.cents == null ? undefined : sizes.get(i.id);
      // the cheapest size keeps the item's own id, so a price that followed the item before still does
      const least = mods && [...mods].sort((a, b) => a.price - b.price)[0];
      out.push({ id: i.id, name: i.name ?? "", category: category(i), everywhere: true, only: [], except: [], ...extra(i),
        variations: mods ? mods.map((x) => ({ ...own, id: x === least ? i.id : `${i.id}+${x.id}`, name: x.name, cents: own.cents! + Number(x.price) })) : [own] });
      continue;
    }
    const gname = groupName.get(gid) || i.itemGroup?.name || i.name || "";
    let g = grouped.get(gid);
    if (!g) {
      g = { id: `group:${gid}`, name: gname, category: category(i), everywhere: true, only: [], except: [], ...extra(i), variations: [] };
      grouped.set(gid, g);
      out.push(g);
    }
    if (!g.category) g.category = category(i);
    // the variant's options ("Hot", "12 oz"), else what its name adds to the group's ("Latte 12 oz" → "12 oz")
    const opts = (i.options?.elements ?? []).map((o: any) => o.name).filter(Boolean).join(" ");
    const rest = String(i.name ?? "").startsWith(gname) ? String(i.name).slice(gname.length).replace(/^[\s\-–:,/]+/, "") : String(i.name ?? "");
    g.variations.push(variation(i, opts || rest));
  }
  return out;
}
