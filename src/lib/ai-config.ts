import { q, q1 } from "./db";
import { decrypt } from "./secrets";
import { PROVIDER_NAME, PROVIDERS, listModels, type AiConfig, type ModelOption, type Provider } from "./ai-providers";

/**
 * Which AI key a piece of work uses. Billing follows the key, so they never mix:
 *  - work for one store (its own menus in the editor, its Prices tab) uses that store's own key; without one, Boardly's
 *    key (the server's) within the store's monthly AI credits (ai-credits.ts). It never borrows the franchise's key.
 *  - franchise-wide work (franchise menus, Franchise prices) uses the franchise's key, otherwise Boardly's within the
 *    franchise's credits. Boardly's key comes from the environment:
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

/** Make this key the one in use (saving it among the target's keys, one per provider). */
export async function saveAiSettings(t: AiTarget, s: { provider: Provider; model: string; keyEnc: string; keyHint: string }) {
  await setActive(t, s);
  await q(
    `insert into ai_keys (org_id, location_id, provider, model, key_enc, key_hint) values ($1, $2, $3, $4, $5, $6)
     on conflict (org_id, coalesce(location_id, '00000000-0000-0000-0000-000000000000'::uuid), provider)
     do update set model = excluded.model, key_enc = excluded.key_enc, key_hint = excluded.key_hint, updated_at = now()`,
    [t.orgId, t.storeId ?? null, s.provider, s.model, s.keyEnc, s.keyHint]);
}

async function setActive(t: AiTarget, s: { provider: Provider; model: string; keyEnc: string; keyHint: string }) {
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

export interface AiKeyRow { provider: Provider; model: string; key_enc: string; key_hint: string; updated_at: string }
/** Every key the franchise (or the store) has saved, one per provider, most recently used first. */
export const aiKeys = (t: AiTarget) => q<AiKeyRow>(
  `select provider, model, key_enc, key_hint, updated_at from ai_keys
    where org_id = $1 and location_id is not distinct from $2 order by updated_at desc`, [t.orgId, t.storeId ?? null]);

/** Use the saved key for `provider` with `model` (switching provider if needed). False if there's no such key. */
export async function setAiModel(t: AiTarget, provider: Provider, model: string) {
  const key = (await aiKeys(t)).find((k) => k.provider === provider);
  if (!key) return false;
  await saveAiSettings(t, { provider, model, keyEnc: key.key_enc, keyHint: key.key_hint });
  return true;
}

/** Forget one provider's key (or all of them). If it was in use, the most recently used other key takes over. */
export async function removeAiSettings(t: AiTarget, provider?: Provider) {
  await q(`delete from ai_keys where org_id = $1 and location_id is not distinct from $2 ${provider ? "and provider = $3" : ""}`,
    provider ? [t.orgId, t.storeId ?? null, provider] : [t.orgId, t.storeId ?? null]);
  const active = await aiSettingsRow(t);
  if (provider && active && active.provider !== provider) return;
  const next = (await aiKeys(t))[0];
  if (next) await setActive(t, { provider: next.provider, model: next.model, keyEnc: next.key_enc, keyHint: next.key_hint });
  else if (t.storeId) await q("delete from store_ai_settings where location_id = $1 and org_id = $2", [t.storeId, t.orgId]);
  else await q("delete from ai_settings where org_id = $1", [t.orgId]);
}

/** A provider and model picked in the assistant for one request, instead of the one in use. */
export interface AiChoice { provider: Provider; model: string }
export function aiChoiceFrom(b: Record<string, unknown>): AiChoice | undefined {
  const provider = b.provider as Provider, model = typeof b.model === "string" ? b.model.trim() : "";
  if (!PROVIDERS.includes(provider) || !model || model.length > 120 || !/^[\w.:\/@-]+$/.test(model)) return undefined;
  return { provider, model };
}

export async function aiFor(orgId: string | null | undefined, storeId?: string | null, choice?: AiChoice): Promise<AiConfig | null> {
  if (!orgId) return null;
  const source = storeId ? "store" : "franchise";
  if (choice) {
    // a provider picked in the assistant: only one of this franchise's (or store's) own saved keys, never another's
    const k = (await aiKeys({ orgId, storeId })).find((x) => x.provider === choice.provider);
    const key = k && decrypt(k.key_enc);
    if (k && key) return { provider: k.provider, model: choice.model, key, keyHint: k.key_hint, source };
    const server = serverAi();
    if (server && server.provider === choice.provider && !(await aiSettingsRow({ orgId, storeId }))) return { ...server, model: choice.model };
  }
  const row = await aiSettingsRow({ orgId, storeId });
  const key = row && decrypt(row.key_enc);
  if (row && key) return { provider: row.provider, model: row.model, key, keyHint: row.key_hint, source };
  return serverAi();
}

export interface AiChoiceGroup { provider: Provider; name: string; keyHint: string; inUse: boolean; model: string; models: ModelOption[]; error?: string }
/**
 * What the assistant can switch between for a franchise or store: each saved key with the models it can use (asked
 * of the provider, a few seconds at most), or the server's built-in one. The one in use comes first.
 */
export async function aiChoices(t: AiTarget): Promise<AiChoiceGroup[]> {
  const active = await aiSettingsRow(t);
  const keys = await aiKeys(t);
  const groups = await Promise.all(keys.map(async (k): Promise<AiChoiceGroup> => {
    const inUse = active?.provider === k.provider;
    const model = inUse ? active!.model : k.model;
    const base = { provider: k.provider, name: PROVIDER_NAME[k.provider], keyHint: k.key_hint, inUse, model };
    const key = decrypt(k.key_enc);
    if (!key) return { ...base, models: [{ id: model, label: model }], error: "This key needs pasting again" };
    try {
      const models = await Promise.race([listModels(k.provider, key), new Promise<never>((_, no) => setTimeout(() => no(new Error("timeout")), 8000))]);
      return { ...base, models: models.some((m) => m.id === model) ? models : [{ id: model, label: model }, ...models] };
    } catch {
      return { ...base, models: [{ id: model, label: model }], error: `Couldn't ask ${PROVIDER_NAME[k.provider]} for its models` };
    }
  }));
  const server = active ? null : serverAi();
  if (server && !groups.some((g) => g.provider === server.provider)) {
    groups.push({ provider: server.provider, name: `${PROVIDER_NAME[server.provider]} (Boardly AI)`, keyHint: "", inUse: true, model: server.model, models: [{ id: server.model, label: server.model }] });
  }
  return groups.sort((a, b) => Number(b.inUse) - Number(a.inUse));
}

/** What a settings page may show: never the key itself. `server`: Boardly's AI, used within the monthly credits. */
export async function aiStatus(t: AiTarget) {
  const row = await aiSettingsRow(t);
  const server = serverAi();
  return {
    own: row ? { provider: row.provider, model: row.model, keyHint: row.key_hint, updatedAt: row.updated_at, readable: decrypt(row.key_enc) !== null } : null,
    keys: (await aiKeys(t)).map((k) => ({ provider: k.provider, model: k.model, keyHint: k.key_hint, readable: decrypt(k.key_enc) !== null, inUse: row?.provider === k.provider })),
    server: server ? { provider: server.provider, name: PROVIDER_NAME[server.provider], model: server.model } : null,
  };
}
export type AiStatus = Awaited<ReturnType<typeof aiStatus>>;

// ---------------------------------------------------------------- usage

/** Saves what one request to the assistant used, against the key that paid for it. Never throws. */
export async function recordUsage(cfg: AiConfig, w: { orgId: string; storeId?: string | null; userId: string; feature: "design" | "prices" | "import" }) {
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
