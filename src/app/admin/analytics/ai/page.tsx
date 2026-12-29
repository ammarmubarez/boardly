import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { analytics } from "@/lib/analytics";
import { PROVIDER_NAME, type Provider } from "@/lib/ai-providers";
import { Section, Tile, Tiles } from "@/components/page";
import { fmtTokens } from "@/components/AiUsage";
import { AiPrices } from "@/components/AiPrices";
import { AnalyticsHead } from "@/components/AnalyticsHead";
import { money } from "@/lib/say";

export const dynamic = "force-dynamic";

/** What the AI assistant is used for and costs, by store and model (admins). */
export default async function AiAnalyticsPage() {
  const u = await requireUser();
  if (u.role !== "platform_admin") notFound();
  const a = await analytics();
  return (
    <>
      <AnalyticsHead on="ai" />
      {a.credits && (
        <Section title="Boardly AI this month" sub="Stores without their own AI key use Boardly's, up to what's included with their screens. Unused AI doesn't carry over. Costs are estimates from the model prices below (a model with no price counts at a high guess).">
          <Tiles>
            <Tile label="Included this month" value={money(a.credits.included)} />
            <Tile label="Used on Boardly's key" value={`${money(a.credits.used)}${a.credits.included ? ` (${Math.round((a.credits.used / a.credits.included) * 100)}%)` : ""}`} />
            <Tile label="Stores on Boardly AI" value={a.credits.stores} />
            <Tile label="Used up" value={a.credits.usedUp.length} tone={a.credits.usedUp.length ? "bad" : undefined} />
          </Tiles>
          {a.credits.usedUp.length > 0 && <p className="muted small">Used up: {a.credits.usedUp.map((x) => `${x.franchise} · ${x.name}`).join(", ")}. Add extra on the franchise&apos;s AI assistant tab.</p>}
        </Section>
      )}

      <Section title="AI usage this month" sub="Each store pays its AI provider with its own key, or uses Boardly's within its monthly AI. Costs here are estimates from the prices below; the provider's billing page has the exact amount.">
        {a.ai.length === 0 ? <p className="muted">No AI requests this month.</p> : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Store</th><th>Model</th><th className="num">Requests</th><th className="num">Tokens in</th><th className="num">Tokens out</th><th className="num">Estimated cost</th></tr></thead>
              <tbody>
                {a.ai.map((r, i) => (
                  <tr key={i}>
                    <td>{r.store}<small className="sub">{r.franchise}</small></td>
                    <td>{PROVIDER_NAME[r.provider as Provider] ?? r.provider} · {r.model}</td>
                    <td className="num">{r.calls.toLocaleString("en-US")}</td>
                    <td className="num">{fmtTokens(r.input)}</td>
                    <td className="num">{fmtTokens(r.output)}</td>
                    <td className="num">{r.cost === null ? <span className="muted">No price</span> : money(r.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <h3 className="sub-h">Prices per model</h3>
        <p className="muted small">Dollars per million tokens, from each provider&apos;s price list (Anthropic, OpenAI and Google publish them). Leave both empty to remove a price.</p>
        <AiPrices models={a.models.map((m) => ({ model: m.model, provider: PROVIDER_NAME[m.provider as Provider] ?? m.provider, input: m.input_per_m, output: m.output_per_m }))} />
      </Section>
    </>
  );
}
