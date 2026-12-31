/**
 * Connection settings for an online Postgres (Supabase, Railway, Render, Neon…) from its connection URL.
 *
 * Over the internet the connection is encrypted. Hosts such as Supabase sign their certificates with their own
 * authority rather than a public one, so the certificate isn't checked against public authorities (the traffic is
 * still encrypted). The URL's own sslmode is taken out because node-postgres reads `sslmode=require` as "check
 * the certificate fully", which fails on those hosts. Databases on this computer or on a host's private network
 * (no dots in the name, *.internal) are connected without SSL, as they usually don't offer it.
 */
import fs from "node:fs";

export function pgOptions(url: string): { connectionString: string; ssl: false | { rejectUnauthorized: boolean; ca?: string } } {
  let u: URL;
  try { u = new URL(url); } catch { return { connectionString: url, ssl: false }; }
  const mode = u.searchParams.get("sslmode");
  const rootCert = u.searchParams.get("sslrootcert") || process.env.PGSSLROOTCERT;
  for (const k of ["sslmode", "sslrootcert", "sslcert", "sslkey", "uselibpqcompat"]) u.searchParams.delete(k);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const local = mode === "disable" || /^(localhost|127\.\d+\.\d+\.\d+|::1)$/.test(host) || !host.includes(".") || /\.internal$/.test(host);
  if (local) return { connectionString: u.toString(), ssl: false };
  const verify = mode === "verify-full" || mode === "verify-ca" || Boolean(rootCert);
  const ca = rootCert && fs.existsSync(rootCert) ? fs.readFileSync(rootCert, "utf8") : undefined;
  return { connectionString: u.toString(), ssl: ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: verify } };
}

/** The server said it doesn't do SSL: worth one more try without it. */
export const noSslSupport = (e: unknown) => /does not support SSL|SSL off|no pg_hba.conf entry.*SSL off/i.test(String((e as any)?.message ?? e));
