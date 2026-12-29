import Anthropic from "@anthropic-ai/sdk";

/**
 * The AI services a franchise can bring its own key for, behind one small interface:
 *  - a chat Session that runs a tool loop (the editor's design assistant)
 *  - askJson: one request answered with JSON matching a schema (the Prices assistant)
 *  - listModels: checks a key and lists the models it can use (the AI settings page)
 * Claude goes through Anthropic's SDK; OpenAI (Chat Completions) and Gemini (generateContent) through their REST APIs.
 * Server-only: keys never reach the browser.
 */
export type Provider = "anthropic" | "openai" | "gemini";
export const PROVIDERS: Provider[] = ["anthropic", "openai", "gemini"];
export const PROVIDER_NAME: Record<Provider, string> = { anthropic: "Claude", openai: "OpenAI", gemini: "Gemini" };

/** Whose key a request uses: one store's own key, the franchise's (franchise-wide work) or the server's default. */
export type KeySource = "store" | "franchise" | "server";
export interface Usage { calls: number; input: number; output: number }
export interface AiConfig {
  provider: Provider; model: string; key: string; source: KeySource; keyHint?: string;
  /** counts every request sent with this config and the tokens it used (see recordUsage) */
  usage?: Usage;
  /** how hard the model thinks (Claude): "low" for quick edits asked on a TV; unset = AI_EFFORT or medium */
  effort?: "low" | "medium" | "high";
}
function track(cfg: AiConfig, input = 0, output = 0) {
  const u = (cfg.usage ??= { calls: 0, input: 0, output: 0 });
  u.calls++; u.input += Number(input) || 0; u.output += Number(output) || 0;
}
const claudeIn = (u: any) => (u?.input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0) + (u?.cache_read_input_tokens ?? 0);
const geminiOut = (m: any) => (m?.candidatesTokenCount ?? 0) + (m?.thoughtsTokenCount ?? 0);
export interface ToolDef { name: string; description: string; parameters: Record<string, unknown> }
export interface ToolCall { id: string; name: string; input: any }
export interface ToolResult { id: string; name: string; content: string; isError?: boolean }
export interface StepResult { text: string; calls: ToolCall[]; stop: "done" | "tools" | "refusal" | "max_tokens" }
export interface Image { mediaType: string; data: string }

/** An error answer from a provider, with its HTTP status and its own message. */
export class AiHttpError extends Error {
  constructor(public provider: Provider, public status: number, message: string, public quota?: Quota) { super(message); }
}

/** What a "too many requests" (429) answer says about which limit was hit. */
export interface Quota {
  /** the key is being treated as free tier (Gemini's quota names say so) */
  freeTier: boolean;
  /** the limit is 0: this key can't use this model at all, waiting won't help */
  none: boolean;
  /** per minute (wait and retry), per day, or unknown */
  per: "minute" | "day" | "";
  /** the provider's suggested wait, in seconds */
  retryAfter?: number;
  /** out of credit / billing problem rather than a rate limit */
  billing: boolean;
}

function readQuota(data: any, text: string, res: Response): Quota {
  const err = data?.error ?? {};
  const details: any[] = Array.isArray(err.details) ? err.details : [];
  const violations: any[] = details.flatMap((d) => (Array.isArray(d?.violations) ? d.violations : []));
  const all = `${text} ${violations.map((v) => `${v.quotaMetric ?? ""} ${v.quotaId ?? ""}`).join(" ")}`;
  const delay = details.find((d) => typeof d?.retryDelay === "string")?.retryDelay as string | undefined;
  const header = Number(res.headers.get("retry-after"));
  const msg = String(err.message ?? data?.message ?? text);
  return {
    freeTier: /free[_-]?tier/i.test(all),
    none: violations.some((v) => String(v.quotaValue) === "0") || /limit: 0\b/.test(msg),
    per: /PerMinute|per minute|_minute|rpm|tpm/i.test(all) ? "minute" : /PerDay|per day|rpd/i.test(all) ? "day" : "",
    retryAfter: delay ? parseFloat(delay) : Number.isFinite(header) && header > 0 ? header : undefined,
    billing: /credit|billing|prepay|insufficient_quota|exceeded your current quota.*plan/i.test(msg) && !violations.length,
  };
}

// Base URLs can be overridden for tests; in production they are the providers' own.
const base = {
  anthropic: () => process.env.ANTHROPIC_API_URL || "https://api.anthropic.com",
  openai: () => process.env.OPENAI_API_URL || "https://api.openai.com",
  gemini: () => process.env.GEMINI_API_URL || "https://generativelanguage.googleapis.com",
};

// one step of the design assistant can be a whole board of HTML from a reasoning model: allow it 10 minutes
async function call(provider: Provider, url: string, init: RequestInit, timeoutMs = 600_000): Promise<any> {
  // a short per-minute pause clears by itself: wait it out quietly (twice at most). Longer ones go back to the
  // caller, which can tell the person it's waiting (the design assistant does; see rateLimitWait)
  for (let attempt = 0; ; attempt++) {
    try {
      return await callOnce(provider, url, init, timeoutMs);
    } catch (e) {
      const q = e instanceof AiHttpError && (e.status === 429 || e.status === 503) ? e.quota : undefined;
      const wait = e instanceof AiHttpError && serverHiccup(e.status) ? 3 : q && !q.none && !q.billing && q.per !== "day" ? q.retryAfter ?? 10 : 0;
      if (!wait || wait > 12 || attempt >= 2) throw e;
      await new Promise((r) => setTimeout(r, wait * 1000));
    }
  }
}

async function callOnce(provider: Provider, url: string, init: RequestInit, timeoutMs: number): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e: any) {
    throw new AiHttpError(provider, 0, e?.name === "TimeoutError" ? "timed out" : `couldn't connect (${e?.cause?.code ?? e?.message ?? "network"})`);
  }
  const text = await res.text();
  let data: any = null;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok) {
    const msg = data?.error?.message ?? data?.message ?? text.slice(0, 300);
    throw new AiHttpError(provider, res.status, String(msg || res.statusText), res.status === 429 ? readQuota(data, text, res) : undefined);
  }
  return data;
}

// ---------------------------------------------------------------- Claude

const anthropic = (cfg: AiConfig) => new Anthropic({ apiKey: cfg.key, baseURL: base.anthropic() });
/** Claude models before 4.6 don't take adaptive thinking / effort / server-side fallback. */
const modernClaude = (model: string) => !/claude-(3|instant|2)|claude-(opus|sonnet|haiku)-4(-[0-5])?(-\d{8})?$|claude-(opus|sonnet|haiku)-4-[0-5]-/.test(model);
const EFFORT = () => (["low", "medium", "high", "xhigh", "max"].includes(process.env.AI_EFFORT ?? "") ? process.env.AI_EFFORT : "medium") as "medium";
function claudeExtras(model: string) {
  // If the model declines a request (a safety-classifier false positive, say), the API re-runs it on a fallback model.
  return modernClaude(model)
    ? { thinking: { type: "adaptive" as const }, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
    : {};
}

class ClaudeSession implements Session {
  private client: Anthropic;
  private messages: Anthropic.Beta.BetaMessageParam[] = [];
  private tools: Anthropic.Beta.BetaTool[];
  constructor(private cfg: AiConfig, private system: string, tools: ToolDef[]) {
    this.client = anthropic(cfg);
    this.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters as any, eager_input_streaming: true }));
  }
  addTurn(role: "user" | "assistant", text: string, image?: Image) {
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (image) content.push({ type: "image", source: { type: "base64", media_type: image.mediaType as "image/jpeg", data: image.data } });
    content.push({ type: "text", text });
    this.messages.push({ role, content });
  }
  async step(): Promise<StepResult> {
    let retries = 0;
    for (;;) {
      const stream = this.client.beta.messages.stream({
        model: this.cfg.model, max_tokens: 64_000, ...claudeExtras(this.cfg.model),
        ...(modernClaude(this.cfg.model) ? { output_config: { effort: this.cfg.effort ?? EFFORT() } } : {}),
        cache_control: { type: "ephemeral" }, // caches the growing prefix from step to step
        system: this.system, tools: this.tools, messages: this.messages,
      });
      let msg: Anthropic.Beta.BetaMessage;
      try {
        msg = await stream.finalMessage();
        track(this.cfg, claudeIn(msg.usage), msg.usage?.output_tokens);
      } catch (e) {
        // a tool input that couldn't be parsed, or a dropped connection: re-issue the step; API errors propagate
        if (e instanceof Anthropic.APIError || retries++ >= 2) throw e;
        continue;
      }
      if (msg.stop_reason === "refusal") return { text: "", calls: [], stop: "refusal" };
      if (msg.stop_reason === "max_tokens") return { text: "", calls: [], stop: "max_tokens" };
      this.messages.push({ role: "assistant", content: msg.content });
      if (msg.stop_reason === "pause_turn") continue;
      const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
      const calls = msg.content.flatMap((b) => (b.type === "tool_use" ? [{ id: b.id, name: b.name, input: b.input }] : []));
      return { text, calls, stop: msg.stop_reason === "tool_use" && calls.length ? "tools" : "done" };
    }
  }
  addResults(results: ToolResult[]) {
    this.messages.push({ role: "user", content: results.map((r) => ({ type: "tool_result" as const, tool_use_id: r.id, content: r.content, ...(r.isError ? { is_error: true } : {}) })) });
  }
}

async function claudeJson(cfg: AiConfig, system: string, user: string, schema: Record<string, unknown>, o: JsonOptions = {}): Promise<string | null> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (o.image) content.push({ type: "image", source: { type: "base64", media_type: o.image.mediaType as "image/jpeg", data: o.image.data } });
  content.push({ type: "text", text: user });
  // streamed: a long answer (a whole menu read from a picture) would otherwise hit the SDK's non-streaming limit
  const msg = await anthropic(cfg).beta.messages.stream({
    model: cfg.model, max_tokens: o.maxTokens ?? 16_000, ...claudeExtras(cfg.model),
    output_config: { ...(modernClaude(cfg.model) ? { effort: EFFORT() } : {}), format: { type: "json_schema", schema } },
    system, messages: [{ role: "user", content }],
  }).finalMessage();
  track(cfg, claudeIn(msg.usage), msg.usage?.output_tokens);
  if (msg.stop_reason === "refusal") return null;
  return msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
}

// ---------------------------------------------------------------- OpenAI (Chat Completions)

const openaiHeaders = (cfg: { key: string }) => ({ authorization: `Bearer ${cfg.key}`, "content-type": "application/json" });

class OpenAISession implements Session {
  private messages: any[];
  private tools: any[];
  constructor(private cfg: AiConfig, system: string, tools: ToolDef[]) {
    this.messages = [{ role: "system", content: system }];
    this.tools = tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
  }
  addTurn(role: "user" | "assistant", text: string, image?: Image) {
    this.messages.push(role === "user" && image
      ? { role, content: [{ type: "image_url", image_url: { url: `data:${image.mediaType};base64,${image.data}` } }, { type: "text", text }] }
      : { role, content: text });
  }
  async step(): Promise<StepResult> {
    const data = await call("openai", `${base.openai()}/v1/chat/completions`, {
      method: "POST", headers: openaiHeaders(this.cfg),
      body: JSON.stringify({ model: this.cfg.model, messages: this.messages, tools: this.tools }),
    });
    track(this.cfg, data?.usage?.prompt_tokens, data?.usage?.completion_tokens);
    const choice = data?.choices?.[0];
    const m = choice?.message;
    if (!m) throw new AiHttpError("openai", 502, "empty answer");
    if (m.refusal) return { text: "", calls: [], stop: "refusal" };
    if (choice.finish_reason === "length") return { text: "", calls: [], stop: "max_tokens" };
    if (choice.finish_reason === "content_filter") return { text: "", calls: [], stop: "refusal" };
    this.messages.push({ role: "assistant", content: m.content ?? null, ...(m.tool_calls?.length ? { tool_calls: m.tool_calls } : {}) });
    const calls: ToolCall[] = (m.tool_calls ?? []).filter((c: any) => c.type === "function").map((c: any) => {
      let input: any;
      try { input = JSON.parse(c.function.arguments || "{}"); } catch { input = { __invalid: c.function.arguments }; }
      return { id: c.id, name: c.function.name, input };
    });
    return { text: String(m.content ?? "").trim(), calls, stop: calls.length ? "tools" : "done" };
  }
  addResults(results: ToolResult[]) {
    for (const r of results) this.messages.push({ role: "tool", tool_call_id: r.id, content: r.isError ? `Error: ${r.content}` : r.content });
  }
}

async function openaiJson(cfg: AiConfig, system: string, user: string, schema: Record<string, unknown>, o: JsonOptions = {}): Promise<string | null> {
  const content = o.image ? [{ type: "image_url", image_url: { url: `data:${o.image.mediaType};base64,${o.image.data}`, detail: "high" } }, { type: "text", text: user }] : user;
  const data = await call("openai", `${base.openai()}/v1/chat/completions`, {
    method: "POST", headers: openaiHeaders(cfg),
    body: JSON.stringify({
      model: cfg.model,
      messages: [{ role: "system", content: system }, { role: "user", content }],
      response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } },
    }),
  }, o.timeoutMs ?? 120_000);
  track(cfg, data?.usage?.prompt_tokens, data?.usage?.completion_tokens);
  const m = data?.choices?.[0]?.message;
  if (!m || m.refusal) return null;
  return m.content ?? null;
}

// ---------------------------------------------------------------- Gemini (generateContent)

const geminiHeaders = (cfg: { key: string }) => ({ "x-goog-api-key": cfg.key, "content-type": "application/json" });
const geminiUrl = (model: string) => `${base.gemini()}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
const GEMINI_BLOCKED = ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "IMAGE_SAFETY"];

class GeminiSession implements Session {
  private contents: any[] = [];
  private tools: any[];
  constructor(private cfg: AiConfig, private system: string, tools: ToolDef[]) {
    this.tools = [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }];
  }
  addTurn(role: "user" | "assistant", text: string, image?: Image) {
    const parts: any[] = [];
    if (image) parts.push({ inlineData: { mimeType: image.mediaType, data: image.data } });
    parts.push({ text });
    this.contents.push({ role: role === "assistant" ? "model" : "user", parts });
  }
  async step(): Promise<StepResult> {
    let cand: any;
    // Gemini sometimes answers with nothing usable: no words and no edits, e.g. finishReason MALFORMED_FUNCTION_CALL
    // when it wrote its tool calls as code. Ask again (twice at most), telling it what went wrong.
    for (let attempt = 0; ; attempt++) {
      const data = await call("gemini", geminiUrl(this.cfg.model), {
        method: "POST", headers: geminiHeaders(this.cfg),
        body: JSON.stringify({ systemInstruction: { parts: [{ text: this.system }] }, contents: this.contents, tools: this.tools }),
      });
      track(this.cfg, data?.usageMetadata?.promptTokenCount, geminiOut(data?.usageMetadata));
      cand = data?.candidates?.[0];
      if (!cand) return { text: "", calls: [], stop: data?.promptFeedback?.blockReason ? "refusal" : "done" };
      if (GEMINI_BLOCKED.includes(cand.finishReason)) return { text: "", calls: [], stop: "refusal" };
      if (cand.finishReason === "MAX_TOKENS") return { text: "", calls: [], stop: "max_tokens" };
      const usable = (cand.content?.parts ?? []).some((p: any) => p.functionCall || (typeof p.text === "string" && !p.thought && p.text.trim()));
      if (usable) break;
      console.warn(`[boardly] Gemini gave an empty answer (${cand.finishReason ?? "no reason"}${cand.finishMessage ? `: ${String(cand.finishMessage).slice(0, 300)}` : ""})`);
      if (attempt >= 2) return { text: "", calls: [], stop: "done" };
      const last = this.contents[this.contents.length - 1];
      const nudge = cand.finishReason === "MALFORMED_FUNCTION_CALL"
        ? "(Your last answer was an invalid function call. Call the tools directly with plain JSON arguments, not as code, or reply in words.)"
        : "(Your last answer was empty. Make the change with the tools, or reply in words.)";
      if (last?.role === "user") last.parts = [...last.parts, { text: nudge }];
      else this.contents.push({ role: "user", parts: [{ text: nudge }] });
    }
    const parts: any[] = cand.content?.parts ?? [];
    // The model's turn goes back exactly as it came, including any thought signatures, which later steps need.
    this.contents.push({ role: "model", parts: parts.length ? parts : [{ text: "" }] });
    const text = parts.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join("").trim();
    const calls: ToolCall[] = parts.filter((p) => p.functionCall).map((p, i) => ({ id: p.functionCall.id ?? `call_${this.contents.length}_${i}`, name: p.functionCall.name, input: p.functionCall.args ?? {} }));
    return { text, calls, stop: calls.length ? "tools" : "done" };
  }
  addResults(results: ToolResult[]) {
    this.contents.push({
      role: "user",
      parts: results.map((r) => ({ functionResponse: {
        name: r.name, ...(r.id.startsWith("call_") ? {} : { id: r.id }),
        response: r.isError ? { error: r.content } : { result: r.content },
      } })),
    });
  }
}

async function geminiJson(cfg: AiConfig, system: string, user: string, schema: Record<string, unknown>, o: JsonOptions = {}): Promise<string | null> {
  const parts: object[] = o.image ? [{ inlineData: { mimeType: o.image.mediaType, data: o.image.data } }, { text: user }] : [{ text: user }];
  const ask = (generationConfig: object, sys = system) => call("gemini", geminiUrl(cfg.model), {
    method: "POST", headers: geminiHeaders(cfg),
    body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: "user", parts }], generationConfig }),
  }, o.timeoutMs ?? 120_000);
  let data: any;
  try {
    data = await ask({ responseMimeType: "application/json", responseJsonSchema: schema });
  } catch (e) {
    // older models only take a reduced schema format: fall back to plain JSON mode with the schema in the instructions
    if (!(e instanceof AiHttpError) || e.status !== 400) throw e;
    data = await ask({ responseMimeType: "application/json" }, `${system}\n\nAnswer with JSON only, matching this JSON Schema:\n${JSON.stringify(schema)}`);
  }
  track(cfg, data?.usageMetadata?.promptTokenCount, geminiOut(data?.usageMetadata));
  const cand = data?.candidates?.[0];
  if (!cand || GEMINI_BLOCKED.includes(cand.finishReason)) return null;
  return (cand.content?.parts ?? []).filter((p: any) => typeof p.text === "string" && !p.thought).map((p: any) => p.text).join("");
}

// ---------------------------------------------------------------- one interface

export interface Session {
  addTurn(role: "user" | "assistant", text: string, image?: Image): void;
  step(): Promise<StepResult>;
  addResults(results: ToolResult[]): void;
}

export function openSession(cfg: AiConfig, system: string, tools: ToolDef[]): Session {
  if (cfg.provider === "openai") return new OpenAISession(cfg, system, tools);
  if (cfg.provider === "gemini") return new GeminiSession(cfg, system, tools);
  return new ClaudeSession(cfg, system, tools);
}

/** A picture to look at with the question, a longer wait (reading a whole menu), a longer answer. */
export interface JsonOptions { image?: Image; timeoutMs?: number; maxTokens?: number }

/** One request whose answer is JSON matching `schema` (as text), or null if the model declined. */
export function askJson(cfg: AiConfig, system: string, user: string, schema: Record<string, unknown>, o: JsonOptions = {}): Promise<string | null> {
  if (cfg.provider === "openai") return openaiJson(cfg, system, user, schema, o);
  if (cfg.provider === "gemini") return geminiJson(cfg, system, user, schema, o);
  return claudeJson(cfg, system, user, schema, o);
}

// ---------------------------------------------------------------- keys and models

export interface ModelOption { id: string; label: string }

const version = (id: string) => parseFloat((/(\d+(?:[.-]\d+)?)/.exec(id)?.[1] ?? "0").replace("-", "."));

/**
 * Checks a key by listing the models it can use, best first (the first is what we suggest).
 * Throws AiHttpError (401/403 for a bad key).
 */
export async function listModels(provider: Provider, key: string): Promise<ModelOption[]> {
  if (provider === "anthropic") {
    const out: { id: string; label: string; created: string }[] = [];
    for await (const m of anthropic({ provider, key, model: "", source: "franchise" }).models.list({ limit: 100 })) {
      out.push({ id: m.id, label: m.display_name || m.id, created: m.created_at });
    }
    const tier = (id: string) => (/fable|mythos/.test(id) ? 0 : /opus/.test(id) ? 1 : /sonnet/.test(id) ? 2 : 3);
    return out.filter((m) => modernClaude(m.id))
      .sort((a, b) => tier(a.id) - tier(b.id) || b.created.localeCompare(a.created))
      .map(({ id, label }) => ({ id, label }));
  }
  if (provider === "openai") {
    const data = await call("openai", `${base.openai()}/v1/models`, { headers: openaiHeaders({ key }) }, 20_000);
    const small = (id: string) => /mini|nano/.test(id);
    return (data?.data ?? [])
      .filter((m: any) => /^(gpt-|o\d|chatgpt-)/.test(m.id) && !/audio|realtime|tts|transcribe|image|search|embedding|instruct|moderation|codex|oss|preview/.test(m.id))
      .sort((a: any, b: any) => Number(small(a.id)) - Number(small(b.id)) || (b.created ?? 0) - (a.created ?? 0))
      .map((m: any) => ({ id: m.id, label: m.id }));
  }
  const data = await call("gemini", `${base.gemini()}/v1beta/models?pageSize=1000`, { headers: geminiHeaders({ key }) }, 20_000);
  const tier = (id: string) => (/flash-lite/.test(id) ? 2 : /flash/.test(id) ? 1 : 0);
  const unstable = (id: string) => Number(/preview|exp|latest/.test(id));
  return (data?.models ?? [])
    .filter((m: any) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
    .map((m: any) => ({ id: String(m.name).replace(/^models\//, ""), label: m.displayName || m.name }))
    .filter((m: ModelOption) => /^gemini-/.test(m.id) && !/embedding|tts|image|live|audio|aqa|robotics|computer-use|native|thinking/.test(m.id))
    .sort((a: ModelOption, b: ModelOption) => version(b.id) - version(a.id) || tier(a.id) - tier(b.id) || unstable(a.id) - unstable(b.id));
}

/**
 * Seconds to wait before trying again when a provider asked us to slow down (a per-minute limit), or null when
 * waiting won't help (a daily limit, no access to the model, out of credit, or not a rate limit at all).
 */
/** A provider's own passing fault (Gemini's "Internal error encountered", overloaded, a gateway timeout): asking again usually works. */
export const serverHiccup = (status: number) => status === 500 || status === 502 || status === 503 || status === 504;

export function rateLimitWait(e: unknown): number | null {
  if (e instanceof AiHttpError) {
    if (serverHiccup(e.status)) return 5;
    const q = e.quota;
    if (e.status !== 429 || !q || q.none || q.billing || q.per === "day") return null;
    return Math.min(Math.max(q.retryAfter ?? 30, 5), 65);
  }
  if (e instanceof Anthropic.APIError && e.status === 429) {
    const after = Number((e.headers as any)?.get?.("retry-after") ?? (e.headers as any)?.["retry-after"]);
    return Math.min(Math.max(Number.isFinite(after) && after > 0 ? after : 30, 5), 65);
  }
  return null;
}

/** A sentence for the person, from an error any provider raised. */
export function aiErrorMessage(e: unknown, cfg?: Pick<AiConfig, "provider" | "source">): string {
  // the provider's own words, in the window where Boardly runs, for when the short message isn't enough
  if (e instanceof AiHttpError || e instanceof Anthropic.APIError) console.warn(`[boardly] AI request refused (${e.status}):`, e.message);
  const name = cfg ? PROVIDER_NAME[cfg.provider] : "AI";
  const where = cfg?.source === "store" ? "Check this store's key under its Settings › AI assistant." : cfg?.source === "franchise" ? "Check it under Settings › AI assistant." : "";
  let status: number | undefined, detail = "", quota: Quota | undefined;
  if (e instanceof Anthropic.APIError) { status = e.status; detail = (e.error as any)?.error?.message ?? ""; }
  else if (e instanceof AiHttpError) { status = e.status; detail = e.message; quota = e.quota; }
  else {
    const why = e instanceof Error && e.message ? ` (${e.message.slice(0, 160)})` : "";
    return `Something went wrong with the assistant${why}. Try again.`;
  }
  if (status === 401 || status === 403) return `The ${name} key isn't valid or doesn't have access. ${where}`.trim();
  if (status === 429) return quotaMessage(name, cfg?.provider, detail, quota, where);
  if (status === 404) return `${name} doesn't know the model chosen for this key. ${where || "Check AI_MODEL."}`.trim();
  if (status === 400) return `${name} couldn't take that request${detail ? `: ${detail.slice(0, 200)}` : "."}`;
  if (!status) return `Couldn't reach ${name} (${detail || "network"}). Try again.`;
  return `${name} had a problem (${status}). Try again.`;
}

/** Which limit a 429 hit, in words, with what to do about it. */
function quotaMessage(name: string, provider: Provider | undefined, detail: string, q: Quota | undefined, where: string): string {
  const model = /model: ([\w.-]+)/.exec(detail)?.[1];
  // Gemini's first line is generic ("You exceeded your current quota…"); the line naming the limit is the useful one
  const line = detail.split("\n").map((l) => l.replace(/^\*\s*/, "").trim()).find((l) => /Quota exceeded for metric/i.test(l))
    ?? detail.split(/\n|\. For more/)[0];
  const said = line ? ` (${name}: “${line.slice(0, 200)}”)` : "";
  if (q?.freeTier) {
    return `${name} answered that this key is on the free tier${q.none ? `, which can't use ${model ?? "this model"}` : ""}, even if your account is paid${said}. `
      + (provider === "gemini"
        ? "That happens when the key was made in a different Google project from the one with your credit. In Google AI Studio → API keys, check which project this key belongs to and that the project shows a paid tier, or create a new key in the project with your credit and paste it here. "
        : "Check that billing is set up for the account this key belongs to. ")
      + where;
  }
  if (q?.billing) return `${name} says this account is out of credit or its billing isn't set up${said}. ${where}`.trim();
  if (q?.per === "day") return `${name}'s daily limit for ${model ?? "this model"} on this key is used up${said}. It resets tomorrow; a Flash model has higher limits.`;
  if (q?.per === "minute") return `${name} is still limiting how fast this key can send requests to ${model ?? "this model"}${said}, after Boardly waited for it. Ask again in a minute.`;
  return `${name} turned the request away as too many${said}. Try again in a minute.`;
}
