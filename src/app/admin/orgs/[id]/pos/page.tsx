import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { boardPrices, connectionsOf, linksFor, providerName, type PriceChange } from "@/lib/pos";
import { oauthReady } from "@/lib/square";
import { PageHead, Section, StatusPill, Tile, Tiles } from "@/components/page";
import { FranchiseTabs } from "@/components/FranchiseTabs";
import { ConnectClover, ConnectSquare, PosAccountActions, PosItems, StoreLocationSelect, type ItemRow, type LocOption } from "@/components/Pos";

const money = (c: number | null) => (c == null ? "price set at the register" : `$${(c / 100).toFixed(2)}`);
const ago = (iso: string | null) => {
  if (!iso) return "not yet";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

const RESULT: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Square is connected. Boardly read your items and synced the prices it could match." },
  declined: { ok: false, text: "Square wasn't connected: the permission was declined in Square." },
  failed: { ok: false, text: "Square couldn't be connected. Try again, or use an access token." },
};

/**
 * A franchise's point of sale tab: connect Square (the whole franchise) or Clover (one account per store), link each
 * store to its location and each price on the boards to an item, then the boards follow those prices (src/lib/pos.ts).
 */
export default async function FranchisePosPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ square?: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  if (u.role === "location_manager" || (u.role === "org_owner" && u.org_id !== id)) notFound();
  const org = await q1<{ id: string; name: string }>("select id, name from organizations where id = $1", [id]);
  if (!org) notFound();
  const result = RESULT[(await searchParams).square ?? ""];
  const conns = await connectionsOf(org.id);
  const stores = await q<{ id: string; name: string; city: string; pos_connection_id: string | null; pos_location_id: string | null }>(
    "select id, name, city, pos_connection_id, pos_location_id from locations where org_id = $1 order by name", [org.id]);
  const entries = await boardPrices(org.id);
  const syncs = conns.length ? await q<{ id: string; created_at: string; changed: number; details: PriceChange[]; error: string | null; who: string | null; merchant: string }>(
    `select s.id, s.created_at, s.changed, s.details, s.error, coalesce(nullif(u.name, ''), u.email) as who, c.merchant_name as merchant
       from pos_syncs s join pos_connections c on c.id = s.connection_id left join users u on u.id = s.by_user
      where c.org_id = $1 order by s.created_at desc limit 8`, [org.id]) : [];
  const locOptions: LocOption[] = conns.flatMap((c) => c.pos_locations.map((l) => ({ conn: c.id, connName: `${c.merchant_name || providerName(c)} (${providerName(c)})`, ...l })));
  const storeChoices = stores.map((s) => ({ id: s.id, name: s.name, linked: !!s.pos_connection_id }));
  const providers = [...new Set(conns.map((c) => providerName(c)))];
  const posWord = providers.length === 1 ? providers[0] : "the point of sale";
  const locName = new Map(locOptions.map((o) => [`${o.conn}|${o.id}`, o.name]));
  const linkedStores = stores.filter((s) => s.pos_location_id && locName.has(`${s.pos_connection_id}|${s.pos_location_id}`)).length;
  const oauth = oauthReady();
  const admin = u.role === "platform_admin";

  return (
    <>
      <PageHead
        crumb={admin ? <><Link href="/admin">Home</Link><i>/</i><Link href={`/admin/orgs/${org.id}`}>{org.name}</Link><i>/</i><span>Point of sale</span></> : undefined}
        title={org.name}
        sub="Prices on the boards follow your point of sale: change a price in Square or Clover and every TV shows it within minutes" />
      <FranchiseTabs id={org.id} on="pos" />
      {result && <div className={`notice${result.ok ? " ok" : ""}`}>{result.text}</div>}

      {conns.length === 0 ? (
        <Section title="Connect your point of sale" sub="Boardly reads your items and each store's prices. It never changes anything in your point of sale.">
          <div className="pos-choices">
            <div className="pos-choice">
              <h3>Square</h3>
              <p>One Square account for the whole franchise, with a location per store.</p>
              <ol className="pos-steps">
                <li><b>Connect Square.</b> {oauth ? "Sign in to Square and allow Boardly to read your items and locations." : "Paste an access token from your Square developer app."}</li>
                <li><b>Link each store</b> to its Square location. Boardly matches them by name.</li>
                <li><b>Check the items.</b> Pick any Boardly couldn&apos;t match by name.</li>
              </ol>
              <ConnectSquare orgId={org.id} oauth={oauth} />
              {!oauth && admin && <p className="muted small">To let franchises sign in with Square, set SQUARE_APPLICATION_ID and SQUARE_APPLICATION_SECRET on the server (see the README).</p>}
            </div>
            <div className="pos-choice">
              <h3>Clover</h3>
              <p>Each store&apos;s own Clover account (one Clover merchant per store): connect each one.</p>
              <ol className="pos-steps">
                <li><b>Make an API token</b> in the Clover dashboard (Account &amp; Setup → API Tokens), with read access to Merchant and Inventory.</li>
                <li><b>Connect Clover</b> with the token and the merchant ID, and pick the store.</li>
                <li><b>Check the items.</b> Pick any Boardly couldn&apos;t match by name.</li>
              </ol>
              <ConnectClover orgId={org.id} stores={storeChoices} />
            </div>
          </div>
          <p className="muted small">Toast comes later: it needs Boardly to be approved as a Toast partner first.</p>
        </Section>
      ) : (
        <>
          <Tiles>
            <Tile label={`Stores following ${posWord}`} value={`${linkedStores} of ${stores.length}`} />
            <Tile label="Prices linked" value={`${conns.length === 1 ? [...(await linksFor(conns[0], entries, conns[0].catalog)).values()].filter((l) => l.variation).length : "—"} of ${entries.length}`} />
            <Tile label="Last sync" value={ago(conns.map((c) => c.last_sync_at).sort().at(-1) ?? null)} tone={conns.some((c) => c.last_sync_error) ? "bad" : undefined} />
          </Tiles>

          <Section title="Point-of-sale accounts" sub="Boardly checks every 10 minutes (Square: also right away when Square says the catalog changed).">
            <table className="tbl">
              <thead><tr><th>Business</th><th>Items</th><th>Last sync</th><th /></tr></thead>
              <tbody>
                {conns.map((c) => (
                  <tr key={c.id}>
                    <td><b>{c.merchant_name || providerName(c)}</b>{c.environment === "sandbox" && <> <StatusPill tone="wait">Sandbox</StatusPill></>}
                      <div className="muted small">{providerName(c)} · {c.provider === "clover"
                        ? `merchant ${c.merchant_id}${stores.find((s) => s.pos_connection_id === c.id) ? ` · ${stores.find((s) => s.pos_connection_id === c.id)!.name}` : " · not linked to a store"}`
                        : `${c.pos_locations.length} location${c.pos_locations.length === 1 ? "" : "s"}`}</div></td>
                    <td>{c.catalog.length}</td>
                    <td>{c.last_sync_error ? <span className="bad-text">{c.last_sync_error}</span> : ago(c.last_sync_at)}</td>
                    <td className="right"><PosAccountActions id={c.id} name={c.merchant_name || providerName(c)} provider={providerName(c)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="pos-accounts-actions">
              <ConnectSquare orgId={org.id} oauth={oauth} another />
              <ConnectClover orgId={org.id} stores={storeChoices} another />
            </div>
          </Section>

          <Section title="Stores" sub="Each store shows the prices of its point-of-sale location (a Square location, or its Clover account).">
            {stores.length === 0 ? <p className="muted small">No stores yet.</p> : (
              <table className="tbl">
                <thead><tr><th>Store</th><th>Prices from</th></tr></thead>
                <tbody>
                  {stores.map((s) => (
                    <tr key={s.id}>
                      <td><Link href={`/admin/locations/${s.id}`} className="link">{s.name}</Link>{s.city && <div className="muted small">{s.city}</div>}</td>
                      <td><StoreLocationSelect storeId={s.id} storeName={s.name} conn={s.pos_connection_id} loc={s.pos_location_id} options={locOptions} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>

          {await Promise.all(conns.map(async (c) => {
            const links = await linksFor(c, entries, c.catalog);
            const rows: ItemRow[] = entries.map((e) => ({ key: e.key, category: e.category, name: e.name, size: e.size, price: e.price,
              how: links.get(e.key)!.how, variation: links.get(e.key)!.variation }));
            const options = c.catalog.flatMap((i) => i.variations.map((v) => ({ id: v.id,
              label: `${i.name}${i.variations.length > 1 || (v.name && v.name !== "Regular") ? ` · ${v.name}` : ""} — ${money(v.cents)}` })))
              .sort((a, b) => a.label.localeCompare(b.label));
            return (
              <Section key={c.id} title={conns.length > 1 ? `Items: ${c.merchant_name || providerName(c)} (${providerName(c)})` : "Items"}
                sub={`Each price on your boards and the ${providerName(c)} item it follows.${c.provider === "square" ? " A store's price comes from its own Square location." : ""}`}>
                <PosItems conn={c.id} rows={rows} options={options} provider={providerName(c)} />
              </Section>
            );
          }))}

          <Section title="Recent price changes" sub={`Changes made by syncing with ${posWord}.`}>
            {syncs.length === 0 ? <p className="muted small">{`None yet: the boards already match ${posWord}.`}</p> : (
              <ul className="pos-log">
                {syncs.map((s) => (
                  <li key={s.id}>
                    <div><b>{s.error ? "Sync failed" : `${s.changed} price${s.changed === 1 ? "" : "s"} changed`}</b>
                      <span className="muted small"> · {ago(s.created_at)} · {s.who ? `by ${s.who}` : "automatic"}{conns.length > 1 ? ` · ${s.merchant}` : ""}</span></div>
                    {s.error ? <div className="bad-text small">{s.error}</div> : (
                      <ul className="muted small">
                        {s.details.slice(0, 6).map((d, i) => <li key={i}>{d.store}: {d.item} {d.from} → <b>{d.to}</b></li>)}
                        {s.details.length > 6 && <li>and {s.changed - 6} more</li>}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}
    </>
  );
}
