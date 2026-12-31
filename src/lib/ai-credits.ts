import { q, q1 } from "./db";
import { HttpError } from "./auth";
import type { AiConfig } from "./ai-providers";

/**
 * AI credits. A store without its own AI key uses Boardly's key (the server's, from the environment) and gets a
 * monthly allowance: AI_CREDIT_PER_SCREEN dollars (default $5) for each of its screens, plus any extra the platform
 * admin adds (every month, or this month only). Franchise-wide work (franchise menus, Franchise prices) has its own
 * pool of the same amount for each of the franchise's stores.
 *
 * Nothing is stored as a balance: each request works out what this store has used since the 1st of the month (in
 * its own time zone) from ai_usage and the model prices on the Analytics page, so last month's leftovers simply
 * aren't counted and nothing ever rolls over. A store with its own key has no cap; its provider bills it.
 */

export const creditPerScreen = () => {
  const v = Number(process.env.AI_CREDIT_PER_SCREEN ?? 5);
  return Number.isFinite(v) && v >= 0 ? v : 5;
};
/** For a model with no price on the Analytics page yet: a high guess, so a missing price never lets a store run free. */
export const FALLBACK_PRICE = { input: 5, output: 25 }; // dollars per million tokens

export interface Credit {
  allowance: number;      // dollars this month (included + extras)
  used: number;           // dollars used this month
  left: number;
  pct: number;            // 0–100, used of allowance
  included: number;       // the per-screen part
  extraMonthly: number;
  extraThisMonth: number;
  units: number;          // screens (a store) or stores (the franchise pool)
  resetsOn: string;       // YYYY-MM-DD, the 1st of next month where the store is
  unpriced: boolean;      // some usage is counted at the fallback price
}

/** This month's allowance and use of Boardly's AI for a store, or for franchise-wide work (storeId null). */
export async function creditFor(orgId: string, storeId: string | null): Promise<Credit> {
  const per = creditPerScreen();
  const t = storeId
    ? await q1<{ tz: string; units: number; extra_monthly: string; extra_amount: string; extra_month: string | null }>(
        `select l.timezone as tz, (select count(*)::int from screens s where s.location_id = l.id) as units,
                l.ai_extra_monthly as extra_monthly, l.ai_extra_amount as extra_amount, to_char(l.ai_extra_month, 'YYYY-MM') as extra_month
           from locations l where l.id = $1 and l.org_id = $2`, [storeId, orgId])
    : await q1<{ tz: string; units: number; extra_monthly: string; extra_amount: string; extra_month: string | null }>(
        `select coalesce((select timezone from locations where org_id = o.id order by created_at limit 1), 'America/New_York') as tz,
                (select count(*)::int from locations l where l.org_id = o.id) as units,
                o.ai_extra_monthly as extra_monthly, o.ai_extra_amount as extra_amount, to_char(o.ai_extra_month, 'YYYY-MM') as extra_month
           from organizations o where o.id = $1`, [orgId]);
  if (!t) throw new HttpError(404, "Not found");
  const tz = safeZone(t.tz);
  const m = await q1<{ month: string; next: string; used: string | null; unpriced: boolean }>(
    `with b as (select date_trunc('month', now() at time zone $3::text) as start)
     select to_char(b.start, 'YYYY-MM') as month, to_char(b.start + interval '1 month', 'YYYY-MM-DD') as next,
            sum(u.input_tokens * coalesce(p.input_per_m, $4) + u.output_tokens * coalesce(p.output_per_m, $5)) / 1e6 as used,
            coalesce(bool_or(u.model is not null and p.model is null), false) as unpriced
       from b left join ai_usage u
         on u.org_id = $1 and u.location_id is not distinct from $2::uuid and u.key_source = 'server' and u.created_at >= (b.start at time zone $3::text)
       left join ai_prices p on p.model = u.model
      group by b.start`,
    [orgId, storeId, tz, FALLBACK_PRICE.input, FALLBACK_PRICE.output]);
  const included = per * t.units;
  const extraMonthly = Number(t.extra_monthly) || 0;
  const extraThisMonth = t.extra_month === m?.month ? Number(t.extra_amount) || 0 : 0;
  const allowance = round(included + extraMonthly + extraThisMonth);
  const used = round(Number(m?.used ?? 0));
  return {
    allowance, used, left: round(Math.max(0, allowance - used)),
    pct: allowance > 0 ? Math.min(100, Math.round((used / allowance) * 100)) : 100,
    included, extraMonthly, extraThisMonth, units: t.units, resetsOn: m?.next ?? "", unpriced: !!m?.unpriced,
  };
}

/** Before a request on Boardly's key: stop politely once this month's allowance is used up. Own keys pass. */
export async function assertCredit(cfg: AiConfig, orgId: string, storeId: string | null, storeName?: string | null) {
  if (cfg.source !== "server") return null;
  const c = await creditFor(orgId, storeId);
  if (c.used >= c.allowance) {
    const who = storeId ? (storeName ? `${storeName}'s` : "This store's") : "The franchise's";
    throw new HttpError(402, `${who} AI for this month is used up. It comes back on ${dayName(c.resetsOn)}. For more now, ask Boardly for extra, or add your own AI key in the AI assistant settings.`);
  }
  return c;
}

/** What the assistant shows: how much of this month's AI is used (no dollars), when it was Boardly's key. */
export const creditMeter = (c: Credit | null) => c && { pct: c.pct, resetsOn: c.resetsOn, left: c.left > 0 };

export function dayName(ymd: string) {
  const d = new Date(`${ymd}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? "the 1st" : d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
}

/** Extra AI for a store or the franchise pool: every month, and/or this month only (platform admins). */
export async function setExtra(orgId: string, storeId: string | null, monthly: number, thisMonth: number) {
  const tz = storeId
    ? (await q1<{ tz: string }>("select timezone as tz from locations where id = $1", [storeId]))?.tz
    : (await q1<{ tz: string }>("select timezone as tz from locations where org_id = $1 order by created_at limit 1", [orgId]))?.tz;
  const zone = safeZone(tz ?? "America/New_York");
  if (storeId) {
    await q(`update locations set ai_extra_monthly = $3, ai_extra_amount = $4, ai_extra_month = date_trunc('month', now() at time zone $5::text)::date
              where id = $1 and org_id = $2`, [storeId, orgId, monthly, thisMonth, zone]);
  } else {
    await q(`update organizations set ai_extra_monthly = $2, ai_extra_amount = $3, ai_extra_month = date_trunc('month', now() at time zone $4::text)::date
              where id = $1`, [orgId, monthly, thisMonth, zone]);
  }
}

const round = (n: number) => Math.round(n * 100) / 100;
function safeZone(tz: string) {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return tz; } catch { return "America/New_York"; }
}
