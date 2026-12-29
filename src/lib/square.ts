import { HttpError } from "./auth";

/**
 * Square's API, as Boardly uses it: sign-in (OAuth), the seller's locations and their item catalog (read only).
 *
 * Boardly's Square application comes from SQUARE_APPLICATION_ID and SQUARE_APPLICATION_SECRET (Square Developer
 * dashboard → the app → OAuth), for SQUARE_ENVIRONMENT "production" (default) or "sandbox". Its redirect URL there
 * must be <site>/api/pos/square/callback. SQUARE_BASE_URL replaces Square's address (for tests only).
 */
export type SquareEnv = "production" | "sandbox";
export const SCOPES = ["MERCHANT_PROFILE_READ", "ITEMS_READ"];

export const squareEnv = (): SquareEnv => (process.env.SQUARE_ENVIRONMENT === "sandbox" ? "sandbox" : "production");
export const oauthReady = () => !!(process.env.SQUARE_APPLICATION_ID && process.env.SQUARE_APPLICATION_SECRET);

export function squareBase(env: SquareEnv): string {
  if (process.env.SQUARE_BASE_URL) return process.env.SQUARE_BASE_URL.replace(/\/$/, "");
  return env === "sandbox" ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com";
}

/** Square turned the request down (`status` 401: the access was revoked or has run out). */
export class SquareError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function call<T>(env: SquareEnv, path: string, init: { token?: string; method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(squareBase(env) + path, {
      method: init.method ?? (init.body ? "POST" : "GET"),
      headers: {
        accept: "application/json",
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        ...init.headers,
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  } catch {
    throw new SquareError(0, "Couldn't reach Square. Try again in a minute.");
  }
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data?.errors?.[0]?.detail || data?.message || data?.error_description || `Square said ${res.status}`;
    throw new SquareError(res.status, res.status === 401 ? "Square no longer accepts Boardly's access. Connect Square again." : detail);
  }
  return data as T;
}

// ------------------------------------------------------------------ sign-in

export function authorizeUrl(state: string): string {
  const p = new URLSearchParams({ client_id: process.env.SQUARE_APPLICATION_ID!, scope: SCOPES.join(" "), session: "false", state });
  return `${squareBase(squareEnv())}/oauth2/authorize?${p}`;
}

export interface Tokens { access: string; refresh: string | null; expiresAt: string | null; merchantId: string }

const tokens = (d: any): Tokens => ({ access: d.access_token, refresh: d.refresh_token ?? null, expiresAt: d.expires_at ?? null, merchantId: d.merchant_id });

export async function exchangeCode(code: string): Promise<Tokens> {
  if (!oauthReady()) throw new HttpError(400, "Square isn't set up on this server");
  return tokens(await call(squareEnv(), "/oauth2/token", {
    body: { client_id: process.env.SQUARE_APPLICATION_ID, client_secret: process.env.SQUARE_APPLICATION_SECRET, code, grant_type: "authorization_code" },
  }));
}

/** A new access token (Square's last 30 days); the refresh token stays the same. */
export async function refreshTokens(env: SquareEnv, refresh: string): Promise<Tokens> {
  return tokens(await call(env, "/oauth2/token", {
    body: { client_id: process.env.SQUARE_APPLICATION_ID, client_secret: process.env.SQUARE_APPLICATION_SECRET, refresh_token: refresh, grant_type: "refresh_token" },
  }));
}

/** Give the access back (on Disconnect); never fails the disconnect. */
export async function revoke(env: SquareEnv, access: string) {
  if (!oauthReady()) return;
  await call(env, "/oauth2/revoke", {
    body: { client_id: process.env.SQUARE_APPLICATION_ID, access_token: access },
    headers: { authorization: `Client ${process.env.SQUARE_APPLICATION_SECRET}` },
  }).catch(() => {});
}

// ------------------------------------------------------------------ the seller's business

export async function merchant(env: SquareEnv, token: string): Promise<{ id: string; name: string }> {
  const d = await call<any>(env, "/v2/merchants/me", { token });
  return { id: d.merchant?.id ?? "", name: d.merchant?.business_name ?? "" };
}

export interface SqLocation { id: string; name: string; address: string }

export async function locations(env: SquareEnv, token: string): Promise<SqLocation[]> {
  const d = await call<any>(env, "/v2/locations", { token });
  return (d.locations ?? [])
    .filter((l: any) => l.status !== "INACTIVE")
    .map((l: any) => ({ id: l.id, name: l.name ?? "", address: [l.address?.address_line_1, l.address?.locality].filter(Boolean).join(", ") }));
}

/**
 * One way to buy an item ("Latte" → "12 oz"). `cents` is its price (null when the price is set at the register);
 * `at` holds prices a location charges instead. `everywhere`/`only`/`except` say which locations sell it.
 */
export interface SqVariation { id: string; name: string; cents: number | null; at: Record<string, number>; everywhere: boolean; only: string[]; except: string[];
  /** where it's sold out at the moment: a location's id, or "*" for everywhere */
  out?: string[] }
export interface SqItem { id: string; name: string; category: string;
  /** kept in the register but not offered there (Clover's hidden items) */
  hidden?: boolean;
  /** when the register last changed it (ISO) */
  changed?: string; everywhere: boolean; only: string[]; except: string[]; variations: SqVariation[] }

const presence = (o: any) => ({ everywhere: o.present_at_all_locations !== false, only: o.present_at_location_ids ?? [], except: o.absent_at_location_ids ?? [] });
const sells = (p: { everywhere: boolean; only: string[]; except: string[] }, loc: string) => p.everywhere ? !p.except.includes(loc) : p.only.includes(loc);

/** What a location's register says about a variation: on sale, sold out for now, or not sold there. */
export const saleAt = (item: SqItem, v: SqVariation, loc: string): "on" | "out" | "gone" =>
  !sells(item, loc) || !sells(v, loc) ? "gone" : v.out?.some((l) => l === "*" || l === loc) ? "out" : "on";

/** Whether a location sells this variation of the item, and its price there in cents. */
export function priceAt(item: SqItem, v: SqVariation, loc: string): number | null {
  if (!sells(item, loc) || !sells(v, loc)) return null;
  return v.at[loc] ?? v.cents;
}

/** The seller's whole item catalog (items with their variations and category names). */
export async function catalog(env: SquareEnv, token: string): Promise<SqItem[]> {
  const objects: any[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 200; page++) {
    const d = await call<any>(env, `/v2/catalog/list?types=ITEM,CATEGORY${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { token });
    objects.push(...(d.objects ?? []));
    cursor = d.cursor;
    if (!cursor) break;
  }
  const categories = new Map(objects.filter((o) => o.type === "CATEGORY").map((o) => [o.id, o.category_data?.name ?? ""]));
  return objects
    .filter((o) => o.type === "ITEM" && !o.is_deleted && o.item_data && !o.item_data.is_archived)
    .map((o) => {
      const d = o.item_data;
      const catId = d.categories?.[0]?.id ?? d.reporting_category?.id ?? d.category_id;
      return {
        id: o.id, name: d.name ?? "", category: categories.get(catId) ?? "", ...presence(o), ...(o.updated_at ? { changed: o.updated_at } : {}),
        variations: (d.variations ?? [])
          .filter((v: any) => !v.is_deleted && v.item_variation_data)
          .map((v: any) => {
            const vd = v.item_variation_data;
            const fixed = vd.pricing_type !== "VARIABLE_PRICING" && vd.price_money?.amount != null;
            const at: Record<string, number> = {};
            const out: string[] = [];
            for (const lo of vd.location_overrides ?? []) {
              if (lo.location_id && lo.sold_out && !(lo.sold_out_valid_until && new Date(lo.sold_out_valid_until).getTime() <= Date.now())) out.push(lo.location_id);
              if (lo.location_id && lo.price_money?.amount != null) at[lo.location_id] = Number(lo.price_money.amount);
            }
            return { id: v.id, name: vd.name ?? "", cents: fixed ? Number(vd.price_money.amount) : null, at, ...presence(v), ...(out.length ? { out } : {}) };
          }),
      };
    });
}
