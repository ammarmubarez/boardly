/**
 * Several stores at once (AddStores.tsx): a row per store, and reading a list of stores pasted from anywhere (an
 * email, a website, Maps) into rows. Nothing here talks to the server.
 */
export interface StoreRow {
  name: string;
  /** the whole address on one line, as people write it: "25-77 Steinway St, Astoria, NY 11103" */
  address: string;
  phone: string;
  /** "" until chosen: it follows the address's state (zoneOf) */
  timezone: string;
  tvs: string;
}
export const MAX_STORES = 100, MAX_TVS = 12;
export const blankRow = (): StoreRow => ({ name: "", address: "", phone: "", timezone: "", tvs: "" });
export const isBlank = (r: StoreRow) => !r.name.trim() && !r.address.trim() && !r.phone.trim();

const STATES: Record<string, string> = {
  "America/New_York": "CT Connecticut,DC District of Columbia,DE Delaware,FL Florida,GA Georgia,IN Indiana,KY Kentucky,MA Massachusetts,MD Maryland,ME Maine,MI Michigan,NC North Carolina,NH New Hampshire,NJ New Jersey,NY New York,OH Ohio,PA Pennsylvania,RI Rhode Island,SC South Carolina,VA Virginia,VT Vermont,WV West Virginia",
  "America/Chicago": "AL Alabama,AR Arkansas,IA Iowa,IL Illinois,KS Kansas,LA Louisiana,MN Minnesota,MO Missouri,MS Mississippi,ND North Dakota,NE Nebraska,OK Oklahoma,SD South Dakota,TN Tennessee,TX Texas,WI Wisconsin",
  "America/Denver": "CO Colorado,ID Idaho,MT Montana,NM New Mexico,UT Utah,WY Wyoming",
  "America/Phoenix": "AZ Arizona",
  "America/Los_Angeles": "CA California,NV Nevada,OR Oregon,WA Washington",
  "America/Anchorage": "AK Alaska",
  "Pacific/Honolulu": "HI Hawaii",
  "America/Toronto": "ON Ontario,QC Quebec",
};
const CODE = new Map<string, string>(), ZONE = new Map<string, string>();
for (const [zone, list] of Object.entries(STATES)) for (const s of list.split(",")) {
  const code = s.slice(0, 2);
  CODE.set(code.toLowerCase(), code); CODE.set(s.slice(3).toLowerCase(), code); ZONE.set(code, zone);
}
/** The time zone most of a state is in, or null for one that isn't known. */
export const zoneOf = (state: string) => ZONE.get(CODE.get(state.trim().toLowerCase()) ?? "") ?? null;

const ZIP = /^(?:\d{5}(?:-\d{4})?|[a-z]\d[a-z] ?\d[a-z]\d)$/i;
const COUNTRY = /^(?:usa|u\.s\.a?\.?|us|united states(?: of america)?|canada)$/i;

/** An address on one line, in its parts. What can't be told apart stays in `address`, so nothing typed is lost. */
export function splitAddress(line: string): { address: string; city: string; state: string; zip: string } {
  const parts = line.split(",").map((s) => s.trim()).filter(Boolean);
  while (parts.length > 1 && COUNTRY.test(parts[parts.length - 1])) parts.pop();
  let zip = "", state = "", city = "";
  const last = () => parts[parts.length - 1] ?? "";
  const end = /^(.*?)\s*(\d{5}(?:-\d{4})?|[A-Za-z]\d[A-Za-z] ?\d[A-Za-z]\d)$/.exec(last());
  // five digits that are all there is, or come after a state, are a ZIP; "Route 10001" isn't
  if (ZIP.test(last()) && parts.length > 1) zip = parts.pop()!;
  else if (end && stateAtEnd(end[1])) { zip = end[2]; parts[parts.length - 1] = end[1]; }
  const st = stateAtEnd(last());
  if (st && (parts.length > 1 || zip)) {
    state = st.code;
    if (st.rest) parts[parts.length - 1] = st.rest; else parts.pop();
  }
  // "…, Astoria": the part before the state is the city, unless that's the street itself
  if (state && parts.length && !/^\d/.test(last())) city = parts.pop()!;
  return { address: parts.join(", "), city, state, zip };
}
function stateAtEnd(s: string): { code: string; rest: string } | null {
  const whole = CODE.get(s.toLowerCase());
  if (whole) return { code: whole, rest: "" };
  const m = /^(.*\S)\s+([A-Z]{2})$/.exec(s);
  const code = m && CODE.get(m[2].toLowerCase());
  return code ? { code, rest: m![1] } : null;
}

const PHONE = /(?:\+?1[ .-]?)?(?:\(\d{3}\)\s?|\d{3}[ .-])\d{3}[ .-]\d{4}(?!\d)/;
/** "25-77 Steinway St…", "1 Main…": starts like a street address */
const STREET = /^\d+[\w/-]*\s+\S/;

/**
 * A pasted list as rows. A store can be one line (name and address, or either) or several (name, address, phone),
 * with or without bullets, numbering or blank lines; columns copied from a table work too.
 */
export function readStoreList(text: string): StoreRow[] {
  const out: StoreRow[] = [];
  let cur: StoreRow | null = null;
  const add = (r: Partial<StoreRow>) => { cur = { ...blankRow(), ...r }; out.push(cur); };
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.replace(/\t+/g, ", ").replace(/\s+/g, " ").trim().replace(/^(?:[•·*▪◦‣]|[-–—](?= )|\d{1,3}[.)](?= ))\s*/, "");
    if (!line) { cur = null; continue; }
    const phone = PHONE.exec(line)?.[0] ?? "";
    if (phone) line = line.replace(phone, "").replace(/\b(?:phone|tel|call)\b\.?:?/i, "").replace(/[\s,|:–—-]+$/, "").replace(/^[\s,|:–—-]+/, "").trim();
    const open = cur as StoreRow | null;
    if (!line) { if (open && !open.phone) open.phone = phone; continue; }
    // the rest of an address: "Astoria, NY 11103" under its street
    const s = splitAddress(line);
    if (open?.address && !splitAddress(open.address).state && s.state && !s.address) { open.address += `, ${line}`; open.phone ||= phone; continue; }
    if (STREET.test(line)) {
      if (open && open.name && !open.address) { open.address = line; open.phone ||= phone; } else add({ address: line, phone });
      continue;
    }
    // "Astoria – 25-77 Steinway St, …"
    const both = /^(.+?)\s*(?:,|:|\||\s[-–—])\s*(\d+[\w/-]*\s+\S.*)$/.exec(line);
    if (both) add({ name: both[1].trim(), address: both[2].trim(), phone });
    else if (s.state && !s.address) add({ address: line, phone }); // only a city and state
    else add({ name: line, phone });
  }
  return out;
}

/** How this franchise names its stores: "Mokafé - Steinway" → "Mokafé - "; the brand's name when they don't follow one. */
export function namePrefix(brand: string, names: string[]): string {
  const seen = new Map<string, number>();
  for (const n of names) { const m = /^(.{2,}? [-–—] )\S/.exec(n); if (m) seen.set(m[1], (seen.get(m[1]) ?? 0) + 1); }
  const best = [...seen].sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : brand.trim() ? `${brand.trim()} – ` : "";
}

/** The name each row gets: its own, or one from its address: the city, or where two share one the street, or the whole street address. */
export function storeNames(rows: StoreRow[], prefix: string): string[] {
  const ways = rows.map((r) => {
    if (r.name.trim()) return [];
    const p = splitAddress(r.address), line = p.address.split(",")[0];
    return [p.city, line.replace(/^\d+[\w/-]*\s+/, "").trim(), line].filter(Boolean);
  });
  const only = (way: string) => ways.filter((w) => w.some((x) => x.toLowerCase() === way.toLowerCase())).length === 1;
  return rows.map((r, i) => {
    const place = ways[i].find(only) ?? ways[i][ways[i].length - 1];
    return r.name.trim() || (place ? `${prefix}${place}` : "");
  });
}

/** The rows as the server takes them (src/lib/add-stores.ts). `fallback`: the time zone where the address doesn't say. */
export function storesToSend(rows: StoreRow[], prefix: string, fallback = "America/New_York") {
  const names = storeNames(rows, prefix);
  return rows.map((r, i) => {
    const a = splitAddress(r.address);
    return { name: names[i], ...a, phone: r.phone.trim(), timezone: r.timezone || zoneOf(a.state) || fallback, tvs: Number(r.tvs) || 0 };
  }).filter((_, i) => !isBlank(rows[i]));
}
