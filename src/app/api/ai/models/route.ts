import { route, body, json } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { assertCanManageAi } from "@/lib/ai-access";
import { aiSettingsRow } from "@/lib/ai-config";
import { decrypt } from "@/lib/secrets";
import { PROVIDERS, aiErrorMessage, listModels, type Provider } from "@/lib/ai-providers";

/**
 * POST /api/ai/models — { orgId, provider, key? } -> { models: [{id, label}] }, best first.
 * Checks the key with the provider. Without `key`, uses the franchise's saved key for that provider.
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  const orgId = String(b.orgId ?? "");
  assertCanManageAi(u, orgId);
  const provider = String(b.provider) as Provider;
  if (!PROVIDERS.includes(provider)) throw new HttpError(400, "Choose Claude, OpenAI or Gemini");
  let key = typeof b.key === "string" ? b.key.trim() : "";
  if (!key) {
    const row = await aiSettingsRow(orgId);
    key = (row?.provider === provider && decrypt(row.key_enc)) || "";
    if (!key) throw new HttpError(400, "Paste the API key first");
  }
  try {
    return json({ models: await listModels(provider, key) });
  } catch (e) {
    throw new HttpError(400, aiErrorMessage(e, { provider, source: "franchise" }));
  }
});
