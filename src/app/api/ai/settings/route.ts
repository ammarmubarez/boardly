import { route, body, json } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, HttpError } from "@/lib/auth";
import { assertCanManageAi } from "@/lib/ai-access";
import { aiStatus } from "@/lib/ai-config";
import { encrypt } from "@/lib/secrets";
import { PROVIDERS, aiErrorMessage, listModels, type Provider } from "@/lib/ai-providers";

/** GET /api/ai/settings?orgId= — which AI service the franchise uses (never the key itself). */
export const GET = route(async (req) => {
  const u = await apiUser();
  const orgId = new URL(req.url).searchParams.get("orgId") ?? "";
  assertCanManageAi(u, orgId);
  return json(await aiStatus(orgId));
});

/**
 * PUT /api/ai/settings — { orgId, provider, model, key? }. A new key is checked with the provider before it is
 * saved (encrypted). Without `key`, only the model changes (same provider as the saved key).
 */
export const PUT = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  const orgId = String(b.orgId ?? "");
  assertCanManageAi(u, orgId);
  if (!(await q1("select 1 from organizations where id = $1", [orgId]))) throw new HttpError(404, "Franchise not found");
  const provider = String(b.provider) as Provider;
  if (!PROVIDERS.includes(provider)) throw new HttpError(400, "Choose Claude, OpenAI or Gemini");
  const model = typeof b.model === "string" ? b.model.trim().slice(0, 120) : "";
  if (!model) throw new HttpError(400, "Choose a model");
  const key = typeof b.key === "string" ? b.key.trim() : "";

  if (!key) {
    const r = await q("update ai_settings set model = $2, updated_at = now() where org_id = $1 and provider = $3 returning org_id", [orgId, model, provider]);
    if (!r.length) throw new HttpError(400, "Paste the API key first");
    return json(await aiStatus(orgId));
  }
  if (key.length < 20 || key.length > 400 || /\s/.test(key)) throw new HttpError(400, "That doesn't look like an API key — copy it again from the provider's site");
  let models;
  try {
    models = await listModels(provider, key);
  } catch (e) {
    throw new HttpError(400, aiErrorMessage(e, { provider, source: "franchise" }));
  }
  if (models.length && !models.some((m) => m.id === model)) throw new HttpError(400, `This key can't use ${model}. Pick one of the models listed.`);
  await q(
    `insert into ai_settings (org_id, provider, model, key_enc, key_hint) values ($1, $2, $3, $4, $5)
     on conflict (org_id) do update set provider = excluded.provider, model = excluded.model, key_enc = excluded.key_enc,
       key_hint = excluded.key_hint, updated_at = now()`,
    [orgId, provider, model, encrypt(key), key.slice(-4)]);
  return json(await aiStatus(orgId));
});

/** DELETE /api/ai/settings — { orgId }: forget the franchise's key. */
export const DELETE = route(async (req) => {
  const u = await apiUser();
  const orgId = String((await body(req)).orgId ?? "");
  assertCanManageAi(u, orgId);
  await q("delete from ai_settings where org_id = $1", [orgId]);
  return json(await aiStatus(orgId));
});
