import { q1 } from "./db";
import { decrypt } from "./secrets";
import { PROVIDER_NAME, type AiConfig, type Provider } from "./ai-providers";

/**
 * Which AI service and key a franchise uses: its own (AI assistant page) if it saved one, otherwise the server's
 * default from the environment, if any:
 *   ANTHROPIC_API_KEY (+ AI_MODEL, default Claude Opus 5.5)
 *   OPENAI_API_KEY + OPENAI_MODEL,  GEMINI_API_KEY + GEMINI_MODEL
 */
export function serverAi(): AiConfig | null {
  const e = process.env;
  if (e.ANTHROPIC_API_KEY) return { provider: "anthropic", model: e.AI_MODEL || "claude-opus-5-5", key: e.ANTHROPIC_API_KEY, source: "server" };
  if (e.OPENAI_API_KEY && e.OPENAI_MODEL) return { provider: "openai", model: e.OPENAI_MODEL, key: e.OPENAI_API_KEY, source: "server" };
  if (e.GEMINI_API_KEY && e.GEMINI_MODEL) return { provider: "gemini", model: e.GEMINI_MODEL, key: e.GEMINI_API_KEY, source: "server" };
  return null;
}

export interface AiSettingsRow { provider: Provider; model: string; key_enc: string; key_hint: string; updated_at: string }

export const aiSettingsRow = (orgId: string) =>
  q1<AiSettingsRow>("select provider, model, key_enc, key_hint, updated_at from ai_settings where org_id = $1", [orgId]);

export async function aiFor(orgId: string | null | undefined): Promise<AiConfig | null> {
  if (orgId) {
    const row = await aiSettingsRow(orgId);
    const key = row && decrypt(row.key_enc);
    if (row && key) return { provider: row.provider, model: row.model, key, source: "franchise" };
  }
  return serverAi();
}

/** What the settings page may show: never the key itself. */
export async function aiStatus(orgId: string) {
  const row = await aiSettingsRow(orgId);
  const server = serverAi();
  return {
    own: row ? { provider: row.provider, model: row.model, keyHint: row.key_hint, updatedAt: row.updated_at, readable: decrypt(row.key_enc) !== null } : null,
    server: server ? { provider: server.provider, name: PROVIDER_NAME[server.provider], model: server.model } : null,
  };
}
export type AiStatus = Awaited<ReturnType<typeof aiStatus>>;
