import { q, q1 } from "./db";
import { decrypt } from "./secrets";
import { PROVIDER_NAME, type AiConfig, type Provider } from "./ai-providers";

/**
 * Which AI key a piece of work uses. Billing follows the key, so they never mix:
 *  - work for one store (its own menus in the editor, its Prices tab) uses only that store's own key. A store without
 *    a key has no assistant; it never borrows the franchise's or the server's key.
 *  - franchise-wide work (franchise menus, Franchise prices) uses the franchise's key, otherwise the server's default
 *    from the environment, if any:
 *      ANTHROPIC_API_KEY (+ AI_MODEL, default Claude Opus 5.5)
 *      OPENAI_API_KEY + OPENAI_MODEL,  GEMINI_API_KEY + GEMINI_MODEL
 */
export function serverAi(): AiConfig | null {
  const e = process.env;
  if (e.ANTHROPIC_API_KEY) return { provider: "anthropic", model: e.AI_MODEL || "claude-opus-5-5", key: e.ANTHROPIC_API_KEY, source: "server" };
  if (e.OPENAI_API_KEY && e.OPENAI_MODEL) return { provider: "openai", model: e.OPENAI_MODEL, key: e.OPENAI_API_KEY, source: "server" };
  if (e.GEMINI_API_KEY && e.GEMINI_MODEL) return { provider: "gemini", model: e.GEMINI_MODEL, key: e.GEMINI_API_KEY, source: "server" };
  return null;
}

/** A franchise's key (no storeId) or one store's key. */
export interface AiTarget { orgId: string; storeId?: string | null }
export interface AiSettingsRow { provider: Provider; model: string; key_enc: string; key_hint: string; updated_at: string }

export const aiSettingsRow = (t: AiTarget) => t.storeId
  ? q1<AiSettingsRow>("select provider, model, key_enc, key_hint, updated_at from store_ai_settings where location_id = $1 and org_id = $2", [t.storeId, t.orgId])
  : q1<AiSettingsRow>("select provider, model, key_enc, key_hint, updated_at from ai_settings where org_id = $1", [t.orgId]);

export async function saveAiSettings(t: AiTarget, s: { provider: Provider; model: string; keyEnc: string; keyHint: string }) {
  if (t.storeId) {
    await q(
      `insert into store_ai_settings (location_id, org_id, provider, model, key_enc, key_hint) values ($1, $2, $3, $4, $5, $6)
       on conflict (location_id) do update set provider = excluded.provider, model = excluded.model, key_enc = excluded.key_enc,
         key_hint = excluded.key_hint, updated_at = now()`, [t.storeId, t.orgId, s.provider, s.model, s.keyEnc, s.keyHint]);
  } else {
    await q(
      `insert into ai_settings (org_id, provider, model, key_enc, key_hint) values ($1, $2, $3, $4, $5)
       on conflict (org_id) do update set provider = excluded.provider, model = excluded.model, key_enc = excluded.key_enc,
         key_hint = excluded.key_hint, updated_at = now()`, [t.orgId, s.provider, s.model, s.keyEnc, s.keyHint]);
  }
}

/** Change only the model of the saved key (same provider). False if there's no such key. */
export async function setAiModel(t: AiTarget, provider: Provider, model: string) {
  const r = t.storeId
    ? await q("update store_ai_settings set model = $3, updated_at = now() where location_id = $1 and org_id = $2 and provider = $4 returning 1", [t.storeId, t.orgId, model, provider])
    : await q("update ai_settings set model = $2, updated_at = now() where org_id = $1 and provider = $3 returning 1", [t.orgId, model, provider]);
  return r.length > 0;
}

export const removeAiSettings = (t: AiTarget) => t.storeId
  ? q("delete from store_ai_settings where location_id = $1 and org_id = $2", [t.storeId, t.orgId])
  : q("delete from ai_settings where org_id = $1", [t.orgId]);

export async function aiFor(orgId: string | null | undefined, storeId?: string | null): Promise<AiConfig | null> {
  if (!orgId) return null;
  const row = await aiSettingsRow({ orgId, storeId });
  const key = row && decrypt(row.key_enc);
  if (row && key) return { provider: row.provider, model: row.model, key, keyHint: row.key_hint, source: storeId ? "store" : "franchise" };
  return storeId ? null : serverAi();
}

/** What a settings page may show: never the key itself. `server` is only offered for franchise-wide work. */
export async function aiStatus(t: AiTarget) {
  const row = await aiSettingsRow(t);
  const server = t.storeId ? null : serverAi();
  return {
    own: row ? { provider: row.provider, model: row.model, keyHint: row.key_hint, updatedAt: row.updated_at, readable: decrypt(row.key_enc) !== null } : null,
    server: server ? { provider: server.provider, name: PROVIDER_NAME[server.provider], model: server.model } : null,
  };
}
export type AiStatus = Awaited<ReturnType<typeof aiStatus>>;

// ---------------------------------------------------------------- usage

/** Saves what one request to the assistant used, against the key that paid for it. Never throws. */
export async function recordUsage(cfg: AiConfig, w: { orgId: string; storeId?: string | null; userId: string; feature: "design" | "prices" }) {
  const u = cfg.usage;
  if (!u?.calls) return;
  try {
    await q(
      `insert into ai_usage (org_id, location_id, store_name, user_id, key_source, key_hint, provider, model, feature, calls, input_tokens, output_tokens)
       values ($1, $2, coalesce((select name from locations where id = $2), ''), $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [w.orgId, w.storeId ?? null, w.userId, cfg.source, cfg.keyHint ?? "", cfg.provider, cfg.model, w.feature, u.calls, u.input, u.output]);
  } catch (e) {
    console.error("[ai usage]", e);
  }
}

export interface UsageRow { requests: number; calls: number; input: number; output: number }
const SUMS = "count(*)::int as requests, coalesce(sum(calls), 0)::int as calls, coalesce(sum(input_tokens), 0)::float8 as input, coalesce(sum(output_tokens), 0)::float8 as output";

/** This month's usage for each store of a franchise (store id -> usage), plus franchise-wide work under "". */
export async function usageThisMonth(orgId: string): Promise<Record<string, UsageRow>> {
  const rows = await q<UsageRow & { store: string | null }>(
    `select location_id as store, ${SUMS} from ai_usage
      where org_id = $1 and created_at >= date_trunc('month', now())
      group by location_id`, [orgId]);
  return Object.fromEntries(rows.map(({ store, ...r }) => [store ?? "", r]));
}

/** One store's usage month by month (newest first), or the franchise key's when storeId is null. */
export function usageByMonth(orgId: string, storeId: string | null, months = 12) {
  return q<UsageRow & { month: string; provider: string; model: string; key_hint: string }>(
    `select to_char(date_trunc('month', created_at), 'YYYY-MM') as month, provider, model, key_hint, ${SUMS}
       from ai_usage
      where org_id = $1 and ${storeId ? "location_id = $2" : "location_id is null"}
        and created_at >= date_trunc('month', now()) - make_interval(months => $${storeId ? 3 : 2}::int)
      group by 1, 2, 3, 4 order by 1 desc, 2, 3`, storeId ? [orgId, storeId, months - 1] : [orgId, months - 1]);
}
