/** Time zones offered when adding / editing a store (value = IANA name, label = what owners see). */
/** A time zone a store can be in: any real one (e.g. America/New_York); a made-up name is refused. */
export function validTimeZone(tz: string): boolean {
  if (!/^[A-Za-z_]+(\/[A-Za-z0-9_+\-]+)+$/.test(tz) && tz !== "UTC") return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

export const TIMEZONES = [
  ["America/New_York", "Eastern"], ["America/Chicago", "Central"], ["America/Denver", "Mountain"], ["America/Phoenix", "Arizona"],
  ["America/Los_Angeles", "Pacific"], ["America/Anchorage", "Alaska"], ["Pacific/Honolulu", "Hawaii"], ["America/Toronto", "Toronto"],
  ["Europe/London", "London"], ["Asia/Dubai", "Dubai"],
] as const;
