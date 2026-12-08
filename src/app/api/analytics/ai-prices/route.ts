import { route, json, body } from "@/lib/api";
import { q } from "@/lib/db";
import { apiUser, HttpError } from "@/lib/auth";

/** PUT /api/analytics/ai-prices { model, input, output } — $ per million tokens, for the AI cost estimate (admins). */
export const PUT = route(async (req) => {
  const u = await apiUser();
  if (u.role !== "platform_admin") throw new HttpError(403, "Only the Boardly team can set AI prices");
  const b = await body(req);
  const model = typeof b.model === "string" ? b.model.trim() : "";
  const num = (v: unknown) => (typeof v === "number" ? v : Number(String(v ?? "").replace(/[$,\s]/g, "")));
  const input = num(b.input), output = num(b.output);
  if (!model || model.length > 120) throw new HttpError(400, "model is required");
  const blank = (v: unknown) => v == null || String(v).trim() === "";
  if (blank(b.input) && blank(b.output)) {
    await q("delete from ai_prices where model = $1", [model]);
    return json({ ok: true });
  }
  if (blank(b.input) || blank(b.output)) throw new HttpError(400, "Fill in both prices, or leave both empty to remove the model's price");
  if (!Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0 || input > 10_000 || output > 10_000) {
    throw new HttpError(400, "Prices are dollars per million tokens, like 3 or 0.25");
  }
  await q(`insert into ai_prices (model, input_per_m, output_per_m) values ($1, $2, $3)
           on conflict (model) do update set input_per_m = excluded.input_per_m, output_per_m = excluded.output_per_m, updated_at = now()`,
    [model, input, output]);
  return json({ ok: true });
});
