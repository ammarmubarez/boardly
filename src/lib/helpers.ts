import { q, q1 } from "./db";
import { HttpError, type User } from "./auth";
import { sha256 } from "./crypto";

/**
 * Boardly Helper: a program on a computer at a store that does what a website can't: find the TVs on the
 * store's Wi-Fi and install the TV app on them with adb. It links to a franchise once with a code shown in
 * the dashboard, then asks the online Boardly for work every couple of seconds (scan, install).
 */

/** A helper that asked for work within this long counts as running. */
export const ONLINE_MS = 20_000;
/** How long a link code shown in the dashboard stays valid. */
export const LINK_TTL_MIN = 15;
/** Jobs are given up when their helper has gone quiet this long (it asks every 2 s while idle, and reports steps). */
const SILENT_S = 30;
/** ...or when nobody picked them up / they never finished within this long. */
const QUEUED_MAX_S = 5 * 60;
const RUNNING_MAX_S = 6 * 60;

export interface HelperRow {
  id: string; org_id: string; name: string; info: Record<string, unknown>;
  last_seen_at: string | null; token_hash: string | null; link_code: string | null; link_expires_at: string | null;
  created_by: string | null;
}

export const isOnline = (h: { last_seen_at: string | Date | null }) =>
  !!h.last_seen_at && Date.now() - new Date(h.last_seen_at).getTime() < ONLINE_MS;

export function publicHelper(h: HelperRow) {
  return {
    id: h.id, name: h.name, online: isOnline(h), lastSeenAt: h.last_seen_at, linked: !!h.token_hash,
    computer: typeof h.info?.computer === "string" ? h.info.computer : null,
    address: typeof h.info?.address === "string" ? h.info.address : null,
    version: typeof h.info?.version === "string" ? h.info.version : null,
  };
}

/** The helper calling the API, from its bearer token. Also records that it's alive. */
export async function helperFromRequest(req: Request, touch = true): Promise<HelperRow> {
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") || "")?.[1];
  if (!token) throw new HttpError(401, "Missing helper token");
  const row = touch
    ? await q1<HelperRow>("update helpers set last_seen_at = now() where token_hash = $1 returning *", [sha256(token)])
    : await q1<HelperRow>("select * from helpers where token_hash = $1", [sha256(token)]);
  if (!row) throw new HttpError(401, "This helper was removed from Boardly. Link it again.");
  return row;
}

/** A helper the signed-in user may use: one of their franchise's (platform admins: any). */
export async function getHelperFor(u: User, id: string): Promise<HelperRow> {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, "Helper not found");
  const h = await q1<HelperRow>("select * from helpers where id = $1", [id]);
  if (!h || (u.role !== "platform_admin" && h.org_id !== u.org_id)) throw new HttpError(404, "Helper not found");
  return h;
}

/** Owners and admins can remove any of the franchise's helpers; a store manager only one they linked. */
export function canRemoveHelper(u: User, h: HelperRow) {
  return u.role === "platform_admin" || u.role === "org_owner" || h.created_by === u.id;
}

/** Give up on jobs a helper never picked up or never finished (it was closed, or lost its connection). */
export async function expireJobs() {
  await q(
    `update helper_jobs set status = 'failed', updated_at = now(), payload = payload - 'token',
       error = case when status = 'queued' then 'The helper didn''t pick this up. Is it still running on that computer?'
                    else 'The helper stopped answering before it finished.' end
     where (status = 'queued' and (created_at < now() - interval '${QUEUED_MAX_S} seconds'
              or exists (select 1 from helpers h where h.id = helper_id and (h.last_seen_at is null or h.last_seen_at < now() - interval '${SILENT_S} seconds'))))
        or (status = 'running' and updated_at < now() - interval '${RUNNING_MAX_S} seconds')`,
  );
}

export function publicJob(j: any) {
  return { id: j.id, kind: j.kind, status: j.status, steps: j.steps ?? [], result: j.result ?? null, error: j.error ?? null };
}

/** "192.168.1.30" or "192.168.1.30:5555" on a private network. */
export function parseLanAddress(raw: unknown): string | null {
  const m = /^\s*(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{2,5}))?\s*$/.exec(typeof raw === "string" ? raw : "");
  if (!m) return null;
  const o = m.slice(1, 5).map(Number);
  if (o.some((n) => n > 255)) return null;
  if (!(o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168))) return null;
  const port = m[5] ? Number(m[5]) : 5555;
  if (port < 1024 || port > 65535) return null;
  return `${o.join(".")}:${port}`;
}
