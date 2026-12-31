import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import Link from "next/link";
import { cashCents, connectionsOf, follows, itemFlags, linksFor, offMenus, providerName, renamedItems, type PriceChange } from "@/lib/pos";
import { priceAt } from "@/lib/square";
import { extractPrices, priceLike, syncEvery, type PriceEntry } from "@/lib/prices";
import type { Design } from "@/lib/design";
import { oauthReady } from "@/lib/square";
import { Section, StatusPill } from "@/components/page";
import { StoreHead } from "@/components/StoreHead";
import { PosLook, PosNew, PosRules, type NewItem, type OffRow, type RenamedRow } from "@/components/PosNew";
import { CashPrices, ConnectClover, SyncEvery, ConnectSquare, PosAccountActions, PosItems, StoreLocationSelect, type ItemRow, type LocOption } from "@/components/Pos";
import { BestSellersPanel } from "@/components/GrowthTools";

const money = (c: number | null) => (c == null ? "price set at the register" : `$${(c / 100).toFixed(2)}`);
const ago = (iso: string | null) => {
  if (!iso) return "not yet";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};
/** "2 prices changed, 1 taken off the TVs" */
const told = (d: PriceChange[]) => {
  const n = (w?: string) => d.filter((x) => x.what === w).length;
  const p = n(), a = n("added"), h = n("hidden"), b = n("back"), out = [p && `${p} price${p === 1 ? "" : "s"} changed`, a && `${a} added`, h && `${h} taken off the TVs`, b && `${b} back on the TVs`].filter(Boolean).join(", ");
  return out.charAt(0).toUpperCase() + out.slice(1);
};
const RESULT: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Square is connected. Boardly read your items and synced the prices it could match." },
  declined: { ok: false, text: "Square wasn't connected: the permission was declined in Square." },
  failed: { ok: false, text: "Square couldn't be connected. Try again, or use an access token." },
};

/**
 * A store's point of sale: the Square location or Clover account its prices come from, which item each price on its
 * boards follows, and the price changes syncing made (src/lib/pos.ts). Franchise owners and platform admins change
 * it; the store's managers see it.
 */
export default async function StorePosPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ square?: string; tab?: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const org = (await q1<{ name: string }>("select name from organizations where id = $1", [loc.org_id]))!;
  const canManage = u.role !== "location_manager";
  const sp = await searchParams, result = RESULT[sp.square ?? ""];
  const conns = await connectionsOf(loc.org_id);
  const mine = conns.find((c) => c.id === loc.pos_connection_id) ?? null;
  const where = mine?.pos_locations.find((l) => l.id === loc.pos_location_id) ?? null;
  const name = mine ? providerName(mine) : "";
  const stores = await q<{ id: string; name: string; pos_connection_id: string | null }>("select id, name, pos_connection_id from locations where org_id = $1 order by name", [loc.org_id]);
  const sharing = mine ? stores.filter((s) => s.pos_connection_id === mine.id && s.id !== loc.id) : [];
  // a franchise's Square account, already connected for its other stores, that this store can use too
  const squareShared = conns.filter((c) => c.provider === "square" && c.id !== mine?.id);
  const squareOptions: LocOption[] = squareShared.flatMap((c) => c.pos_locations.map((l) => ({ conn: c.id, connName: c.merchant_name || "Square", ...l })));
  const oauth = oauthReady();

  // the prices on this store's boards: franchise-wide menus and its own
  let rows: ItemRow[] = [], options: { id: string; label: string }[] = [], followed: { label: string; cents: number }[] = [];
  const fee = Number(mine?.card_fee) || 0;
  const every = mine ? syncEvery(mine) : 10;
  let syncs: { id: string; created_at: string; error: string | null; who: string | null; details: PriceChange[] }[] = [];
  let news: NewItem[] = [], off: OffRow[] = [], renamed: RenamedRow[] = [], surcharge = 0;
  if (mine) {
    const menus = await q<{ id: string; design: Design }>("select id, design from menus where org_id = $1 and (location_id is null or location_id = $2) order by location_id nulls first, name", [loc.org_id, loc.id]);
    // the price this store's TVs show: its own price on a franchise-wide menu (what a sync writes), else the menu's
    const own = new Map((await q<{ menu_id: string; key: string; price: string }>("select menu_id, key, price from price_overrides where location_id = $1", [loc.id])).map((r) => [`${r.menu_id}|${r.key}`, r.price]));
    const seen = new Map<string, PriceEntry>();
    for (const m of menus) for (const e of extractPrices(m.design)) if (!seen.has(e.key)) seen.set(e.key, { ...e, price: own.get(`${m.id}|${e.key}`) ?? e.price });
    const entries = [...seen.values()];
    const links = await linksFor(mine, entries, mine.catalog);
    rows = entries.map((e) => ({ key: e.key, category: e.category, name: e.name, size: e.size, price: e.price, how: links.get(e.key)!.how, variation: links.get(e.key)!.variation }));
    const lines = new Map(mine.catalog.flatMap((item) => item.variations.map((v) => [v.id, { item, v }] as const)));
    // the price a match would put on the TVs
    let same = 0, over = new Map<number, number>();
    for (const row of rows) {
      const hit = row.variation ? lines.get(row.variation) : undefined, cents = hit && loc.pos_location_id ? priceAt(hit.item, hit.v, loc.pos_location_id) : null;
      if (!cents) continue;
      row.next = priceLike(row.price, cashCents(cents, fee));
      const now = Math.round(Number(/\d+(?:[.,]\d+)?/.exec(row.price)?.[0].replace(",", ".")) * 100);
      if (row.how !== "suggested" || !now) continue;
      if (now === cents) same++;
      else for (let pct = 1; pct <= 5; pct += 0.5) if (Math.abs(Math.round(now * (1 + pct / 100)) - cents) <= 1) { over.set(pct, (over.get(pct) ?? 0) + 1); break; }
    }
    // most suggested matches cost the same few percent more at the register: it holds card prices
    const [most] = [...over].sort((a, b) => b[1] - a[1]);
    if (!fee && most && most[1] >= 5 && most[1] > same) surcharge = most[0];

    if (loc.pos_location_id) {
      const flags = await itemFlags(mine.id);
      news = offMenus(mine.catalog, links, new Set(entries.map((e) => e.key)), loc.pos_location_id, flags)
        .sort((a, b) => Number(b.fresh) - Number(a.fresh) || b.changed.localeCompare(a.changed) || a.name.localeCompare(b.name))
        .map((d) => ({ id: d.id, name: d.name, category: d.category, fresh: d.fresh, leftOff: d.leftOff, changed: d.changed && Date.now() - new Date(d.changed).getTime() < 60 * 864e5 ? ago(d.changed) : "",
          prices: d.cells.filter((c) => c.cents).map((c) => { const h = lines.get(c.id)!, p = priceAt(h.item, h.v, loc.pos_location_id) ?? c.cents!;
            return `${[c.temp === "hot" ? "Hot" : c.temp === "iced" ? "Iced" : "", c.size].filter(Boolean).join(" ")} $${(cashCents(p, fee) / 100).toFixed(2)}`.trim(); }).join(" · ") }));
      const label = (e: PriceEntry) => [e.name, e.size].filter(Boolean).join(" · ");
      const byKey = new Map(entries.map((e) => [e.key, e]));
      off = (await q<{ key: string; reason: "gone" | "out"; since: string; hidden: boolean; decided: boolean }>("select key, reason, since, hidden, decided from pos_off where location_id = $1 order by since desc, key", [loc.id]))
        .flatMap((o) => (byKey.has(o.key) ? [{ key: o.key, name: label(byKey.get(o.key)!), reason: o.reason, hidden: o.hidden, decided: o.decided, since: ago(o.since) }] : []));
      renamed = (await renamedItems(mine.id)).flatMap((x) => { const e = entries.find((y) => follows(links.get(y.key)) === x.id); return e ? [{ id: x.id, from: x.renamed_from, to: x.name, on: label(e) }] : []; });
    }
    options = mine.catalog.flatMap((i) => i.variations.map((v) => ({ id: v.id,
      label: `${i.name}${i.variations.length > 1 || (v.name && v.name !== "Regular") ? ` · ${v.name}` : ""} — ${fee && v.cents != null ? `${money(cashCents(v.cents, fee))} cash (${money(v.cents)} card)` : money(v.cents)}` })))
      .sort((a, b) => a.label.localeCompare(b.label));
    // the point-of-sale prices this store's boards follow, once each
    const byId = new Map(mine.catalog.flatMap((i) => i.variations.map((v) => [v.id, { item: i, v }] as const)));
    const once = new Set<string>();
    for (const r of rows) {
      const hit = r.variation && (r.how === "auto" || r.how === "picked") ? byId.get(r.variation) : undefined;
      const cents = hit && loc.pos_location_id ? priceAt(hit.item, hit.v, loc.pos_location_id) : null;
      if (!hit || cents == null || cents <= 0 || once.has(hit.v.id)) continue;
      once.add(hit.v.id);
      followed.push({ label: [hit.item.name, hit.v.name].filter(Boolean).join(" · "), cents });
    }
    const all = await q<{ id: string; created_at: string; error: string | null; who: string | null; details: PriceChange[] }>(
      `select s.id, s.created_at, s.error, coalesce(nullif(us.name, ''), us.email) as who, s.details
         from pos_syncs s left join users us on us.id = s.by_user where s.connection_id = $1 order by s.created_at desc limit 40`, [mine.id]);
    syncs = all.map((s) => ({ ...s, details: s.details.filter((d) => d.store === loc.name) })).filter((s) => s.error || s.details.length).slice(0, 8);
  }

  const here = `/admin/locations/${loc.id}/pos`, waiting = off.some((o) => !o.decided) || renamed.length > 0;
  const tab = sp.tab === "menus" || sp.tab === "settings" || sp.tab === "new" ? sp.tab : rows.some((x) => x.how === "suggested") && !news.some((n) => n.fresh && !n.leftOff) ? "menus" : "new";
  return (
    <>
      <StoreHead u={u} loc={loc} on="settings" inside="Point of sale" sub={`What changes in ${loc.name}'s point of sale changes on its TVs within minutes`} />
      {result && <div className={`notice${result.ok ? " ok" : ""}`}>{result.text}</div>}

      {mine ? (
        <>
          <Section title={`Connected to ${name}`} sub={`Boardly checks ${name} for changes every ${every === 1 ? "minute" : `${every} minutes`}${mine.provider === "square" ? " (right away when Square says the catalog changed)" : ""}. It never changes anything in ${name}.`}>
            <div className="pos-store">
              <div>
                <div className="pos-store-name"><b>{mine.merchant_name || name}</b>{mine.environment === "sandbox" && <StatusPill tone="wait">Sandbox</StatusPill>}</div>
                <div className="muted small">
                  {name}{mine.provider === "clover" ? ` · merchant ${mine.merchant_id}` : where ? ` · location: ${where.name}${where.address ? `, ${where.address}` : ""}` : " · no location chosen"}
                  {" · "}{mine.catalog.length} items · last sync {mine.last_sync_error ? <span className="bad-text">{mine.last_sync_error}</span> : ago(mine.last_sync_at)}
                </div>
                {sharing.length > 0 && <div className="muted small">The same {name} account also gives prices to {sharing.map((s) => s.name).join(", ")}.</div>}
              </div>
              {canManage && <PosAccountActions id={mine.id} name={mine.merchant_name || name} provider={name} store={{ id: loc.id, name: loc.name }} />}
            </div>
          </Section>

          {(off.length > 0 || renamed.length > 0) && (
            <Section title={waiting ? "Needs a look" : "Changed at the register"} sub={waiting ? `These changed in ${name}. Choose what ${loc.name}'s TVs do.` : `What Boardly did on ${loc.name}'s TVs. Items come back by themselves when ${name} sells them again.`}>
              <PosLook conn={mine.id} store={loc.id} rows={off} renamed={renamed} provider={name} canManage={canManage} />
            </Section>
          )}

          <nav className="tabs" aria-label="Point of sale">
            {([["new", `Not on the menus ${news.filter((n) => !n.leftOff).length}`], ["menus", `On the menus ${rows.length}`], ["settings", "Settings and history"]] as const).map(([t, label]) =>
              <Link key={t} href={`${here}?tab=${t}`} scroll={false} className={`tab${t === tab ? " on" : ""}`} aria-current={t === tab ? "page" : undefined}>{label}</Link>)}
          </nav>

          {tab === "new" && (
            <Section title={`In ${name}, not on ${loc.name}'s menus`} sub="Pick the ones customers should see and add them to a menu. Leave off things like gift cards and delivery fees.">
              {loc.pos_location_id ? <PosNew key={mine.id} conn={mine.id} store={loc.id} storeName={loc.name} items={news} provider={name} canManage={canManage} /> : <p className="muted">Choose this store&apos;s location under Settings first.</p>}
            </Section>
          )}

          {tab === "menus" && (
          <Section title="Items on the menus" sub={`Each price on ${loc.name}'s boards and the ${name} item it follows.${sharing.length ? ` These choices count for every store on this ${name} account.` : ""}`}>
            {canManage ? <PosItems conn={mine.id} rows={rows} options={options} provider={name} surcharge={surcharge} settings={`${here}?tab=settings`} /> : (
              <p className="muted small">{rows.filter((r) => r.variation && (r.how === "auto" || r.how === "picked")).length} of {rows.length} prices follow {name}. The franchise owner chooses which item each price follows.</p>
            )}
          </Section>
          )}

          {tab === "settings" && (<>
          {canManage && (
            <Section title={`When something changes in ${name}`} sub={sharing.length ? `These count for every store on this ${name} account.` : undefined}>
              <PosRules id={mine.id} whenNew={mine.when_new} whenGone={mine.when_gone} provider={name} />
              <div className="pos-store-loc"><SyncEvery id={mine.id} minutes={every} provider={name} /></div>
            {canManage && mine.provider === "square" && mine.pos_locations.length > 1 && (
              <div className="pos-store-loc">
                <span className="muted small">Square location for {loc.name}</span>
                <StoreLocationSelect storeId={loc.id} storeName={loc.name} conn={mine.id} loc={loc.pos_location_id}
                  options={mine.pos_locations.map((l) => ({ conn: mine.id, connName: mine.merchant_name || "Square", ...l }))} />
              </div>
            )}
            </Section>
          )}

          <BestSellersPanel connectionId={mine.id} locationId={loc.id} provider={mine.provider} />

          <Section title="Cash or card prices" sub={`With a cash discount, ${name} keeps the card price (the cash price plus the card surcharge). Boardly can take the surcharge off so the TVs show cash prices.`}>
            <CashPrices id={mine.id} fee={fee} provider={name} items={followed} canManage={canManage} />
          </Section>

          <Section title="Recent changes" sub={`What ${name} changed on ${loc.name}'s boards.`}>
            {syncs.length === 0 ? <p className="muted small">{`None yet: ${loc.name}'s boards already match ${name}.`}</p> : (
              <ul className="pos-log">
                {syncs.map((s) => (
                  <li key={s.id}>
                    <div><b>{s.error ? "Sync failed" : told(s.details)}</b>
                      <span className="muted small"> · {ago(s.created_at)} · {s.who ? `by ${s.who}` : "automatic"}</span></div>
                    {s.error ? <div className="bad-text small">{s.error}</div> : (
                      <ul className="muted small">
                        {s.details.slice(0, 8).map((d, i) => <li key={i}>{d.what === "added" ? <>{d.item} added to “{d.menu}” at <b>{d.to}</b></> : d.what === "hidden" ? <>{d.item} taken off the TVs ({d.to === "out" ? "sold out" : `not in ${name} any more`})</> : d.what === "back" ? <>{d.item} back on the TVs</> : <>{d.item} {d.from} → <b>{d.to}</b></>}</li>)}
                        {s.details.length > 8 && <li>and {s.details.length - 8} more</li>}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>
          </>)}
        </>
      ) : !canManage ? (
        <Section title="Point of sale" sub={`${loc.name} isn't connected to a point of sale, so its prices are set in Boardly (the Prices tab). The franchise owner can connect its Square or Clover here.`}><span /></Section>
      ) : (
        <>
          {squareOptions.length > 0 && (
            <Section title={`Use ${org.name}'s Square account`} sub="Already connected for other stores: choose this store's Square location.">
              <StoreLocationSelect storeId={loc.id} storeName={loc.name} conn={null} loc={null} options={squareOptions} />
            </Section>
          )}
          <Section title={`Connect ${loc.name}'s point of sale`} sub="Boardly reads its items and prices and keeps the boards in step. It never changes anything in your point of sale.">
            <div className="pos-choices">
              <div className="pos-choice">
                <h3>Clover</h3>
                <p>{loc.name}&apos;s Clover account.</p>
                <ol className="pos-steps">
                  <li><b>Make an API token</b> in the Clover dashboard (Account &amp; Setup → API Tokens), with read access to Merchant and Inventory.</li>
                  <li><b>Connect Clover</b> with the token and the merchant ID.</li>
                  <li><b>Check the items.</b> Pick any Boardly couldn&apos;t match by name.</li>
                </ol>
                <ConnectClover orgId={loc.org_id} stores={[]} storeId={loc.id} />
              </div>
              <div className="pos-choice">
                <h3>Square</h3>
                <p>The Square account {loc.name} sells with{squareOptions.length ? " (if it isn't the one above)" : ""}.</p>
                <ol className="pos-steps">
                  <li><b>Connect Square.</b> {oauth ? "Sign in to Square and allow Boardly to read your items and locations." : "Paste an access token from your Square developer app."}</li>
                  <li><b>Check the location</b> Boardly picked for {loc.name}.</li>
                  <li><b>Check the items.</b> Pick any Boardly couldn&apos;t match by name.</li>
                </ol>
                <ConnectSquare orgId={loc.org_id} oauth={oauth} storeId={loc.id} />
              </div>
            </div>
            <p className="muted small">Toast comes later: it needs Boardly to be approved as a Toast partner first.</p>
          </Section>
        </>
      )}
    </>
  );
}
