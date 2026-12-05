import { route, body, json } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { q1 } from "@/lib/db";
import { apiUser, HttpError } from "@/lib/auth";
import { aiTarget, assertCanManageAi } from "@/lib/ai-access";
import { aiStatus, removeAiSettings, saveAiSettings, setAiModel } from "@/lib/ai-config";
import { encrypt } from "@/lib/secrets";
import { PROVIDERS, PROVIDER_NAME, aiErrorMessage, listModels, type Provider } from "@/lib/ai-providers";

/** GET /api/ai/settings?orgId=[&storeId=] — which AI service the franchise or store uses (never the key itself). */
export const GET = route(async (req) => {
  const u = await apiUser();
  const sp = new URL(req.url).searchParams;
  const t = aiTarget({ orgId: sp.get("orgId"), storeId: sp.get("storeId") });
  await assertCanManageAi(u, t);
  return json(await aiStatus(t));
});

/**
 * PUT /api/ai/settings — { orgId, storeId?, provider, model, key? }. A new key is checked with the provider before
 * it is saved (encrypted) and put in use. Without `key`, the saved key for that provider is put in use with that model.
 */
export const PUT = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  const t = aiTarget(b);
  await assertCanManageAi(u, t);
  if (!(await q1("select 1 from organizations where id = $1", [t.orgId]))) throw new HttpError(404, "Franchise not found");
  const provider = String(b.provider) as Provider;
  if (!PROVIDERS.includes(provider)) throw new HttpError(400, "Choose Claude, OpenAI or Gemini");
  const model = typeof b.model === "string" ? b.model.trim().slice(0, 120) : "";
  if (!model) throw new HttpError(400, "Choose a model");
  const key = typeof b.key === "string" ? b.key.trim() : "";

  if (!key) {
    if (!(await setAiModel(t, provider, model))) throw new HttpError(400, `Paste a ${PROVIDER_NAME[provider]} API key first`);
    return json(await aiStatus(t));
  }
  if (key.length < 20 || key.length > 400 || /\s/.test(key)) throw new HttpError(400, "That doesn't look like an API key — copy it again from the provider's site");
  let models;
  try {
    models = await listModels(provider, key);
  } catch (e) {
    throw new HttpError(400, aiErrorMessage(e, { provider, source: "server" }));
  }
  if (models.length && !models.some((m) => m.id === model)) throw new HttpError(400, `This key can't use ${model}. Pick one of the models listed.`);
  await saveAiSettings(t, { provider, model, keyEnc: encrypt(key), keyHint: key.slice(-4) });
  await logActivity(u, { orgId: t.orgId, locationId: t.storeId, action: "ai.key", targetId: t.storeId ?? t.orgId, targetName: "",
    summary: `added ${t.storeId ? "the store's" : "the franchise"} AI key ending ${key.slice(-4)} (${PROVIDER_NAME[provider]} · ${model})` });
  return json(await aiStatus(t));
});

/** DELETE /api/ai/settings — { orgId, storeId?, provider? }: forget that provider's key (or every key). */
export const DELETE = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  const t = aiTarget(b);
  await assertCanManageAi(u, t);
  const provider = PROVIDERS.includes(b.provider as Provider) ? (b.provider as Provider) : undefined;
  await removeAiSettings(t, provider);
  await logActivity(u, { orgId: t.orgId, locationId: t.storeId, action: "ai.remove", targetId: t.storeId ?? t.orgId, targetName: "",
    summary: `removed ${t.storeId ? "the store's" : "the franchise"} ${provider ? `${PROVIDER_NAME[provider]} ` : ""}AI key` });
  return json(await aiStatus(t));
});
