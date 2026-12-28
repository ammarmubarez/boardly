/**
 * Automatic TV app updates. A new Boardly TV app (android/dist) reaches every TV by itself during its store's quiet
 * hours, in the store's own time zone: the TV checks in, Boardly sees it is inside those hours and behind, and tells
 * it to update quietly. The app downloads and installs the update without putting anything on the screen and
 * restarts on its menu a few seconds later.
 *
 * Android only lets an app install its own update without someone pressing OK on Android 12 and newer, and only once
 * the app (0.6+) is the one asking. Older TVs (Fire TV, Android 9–11) and older apps still need "Update the TV app"
 * pressed on the website while someone is at the store; those are never touched at night, so no Install screen is
 * left waiting on a menu board in the morning.
 */

/** The first app that can update itself quietly, and tells Boardly whether this TV allows it. */
export const QUIET_UPDATE_APP = 6;
export const DEFAULT_HOURS = { from: 180, to: 300 }; // 3:00–5:00 AM
/** How long to wait before telling a TV again (a download that failed is tried again later in the same night). */
export const RETRY_MINUTES = 30;

/** Minutes after midnight in a time zone (falls back to the server's clock for an unknown zone). */
export function localMinutes(now: Date, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(now);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    return (get("hour") % 24) * 60 + get("minute");
  } catch {
    return now.getHours() * 60 + now.getMinutes();
  }
}

/** Whether `m` falls in [from, to); hours that pass midnight (11 PM–2 AM) wrap. */
export function inHours(m: number, from: number, to: number): boolean {
  if (from === to) return false;
  return from < to ? m >= from && m < to : m >= from || m < to;
}

export const validMinutes = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 24 * 60;

/** "3:00 AM" */
export function clock(m: number): string {
  const h = Math.floor(m / 60) % 24, mm = m % 60;
  return `${h % 12 || 12}:${String(mm).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
export const hoursText = (from: number, to: number) => `${clock(from)} – ${clock(to)}`;

export interface ScreenUpdateState {
  app_code: number;
  app_silent: boolean;
  auto_update_code: number | null;
  auto_update_at: string | Date | null;
  auto_update_note: string | null;
  /** its Android version ("12"), from the TV's own readings, when it has sent them */
  android?: string | null;
}

/** A failed try that won't fix itself by trying again (the TV asked for an OK, or Boardly isn't allowed to install). */
export const stuckNote = (note: string | null) => !!note && /^(needs-ok|permission)\b/.test(note);

/**
 * Whether to tell this TV to update now. `now` and the store's time zone and hours decide the quiet hours;
 * the screen's own record keeps it to one try every RETRY_MINUTES, and none after a try that can't work.
 * `rush`: this app is being sent out now, whatever the hour.
 */
export function shouldAutoUpdate(o: {
  on: boolean; latest: number | null; screen: ScreenUpdateState; timeZone: string; from: number; to: number; now: Date; rush?: boolean;
}): boolean {
  const s = o.screen;
  if (!o.on || !o.latest || s.app_code < QUIET_UPDATE_APP || !s.app_silent || s.app_code >= o.latest) return false;
  if (!o.rush && !inHours(localMinutes(o.now, o.timeZone), o.from, o.to)) return false;
  if (s.auto_update_code === o.latest) {
    if (stuckNote(s.auto_update_note)) return false;
    if (s.auto_update_at && o.now.getTime() - new Date(s.auto_update_at).getTime() < RETRY_MINUTES * 60_000) return false;
  }
  return true;
}

export type UpdateStatus =
  | { kind: "current" }                                   // has the newest app
  | { kind: "tonight" }                                   // will update itself in the quiet hours
  | { kind: "off" }                                       // automatic updates are off for the franchise
  | { kind: "needs-ok"; why: string }                     // the next update needs "Update the TV app" pressed once
  | { kind: "failed"; why: string }                       // the last quiet try went wrong (tried again later)
  | { kind: "unknown" };                                  // never checked in with a version (very old app or a browser)

/** What the TV updates tab says about one TV. */
export function updateStatus(s: ScreenUpdateState, latest: number | null, on: boolean): UpdateStatus {
  if (!s.app_code) return { kind: "unknown" };
  if (!latest || s.app_code >= latest) return { kind: "current" };
  if (s.app_code < 4) return { kind: "needs-ok", why: "Its app is too old to update itself. Install the new app once with Downloader." };
  if (s.app_code < QUIET_UPDATE_APP) return { kind: "needs-ok", why: "Press “Update the TV app” once while someone is at the store. After that it updates by itself." };
  // Android could do it, but the TV's "Install unknown apps" switch is off for Boardly
  if (!s.app_silent && Number.parseInt(s.android ?? "", 10) >= 12) return { kind: "needs-ok", why: "“Install unknown apps” is off for Boardly on this TV. Press “Update now” while someone is at the store and turn it on when the TV asks, or install from the Boardly Helper, which turns it on by itself. After that this TV updates by itself." };
  if (!s.app_silent) return { kind: "needs-ok", why: "This TV asks for an OK on every update (Fire TV, or Android before 12). Press “Update the TV app” while someone is at the store." };
  if (!on) return { kind: "off" };
  if (s.auto_update_code === latest && s.auto_update_note) {
    const why = s.auto_update_note.replace(/^[\w-]+:\s*/, "");
    return stuckNote(s.auto_update_note) ? { kind: "needs-ok", why: `The TV asked for an OK last time (${why}). Press “Update the TV app” while someone is at the store.` } : { kind: "failed", why };
  }
  return { kind: "tonight" };
}
