import { clock } from "./tv-updates";

/**
 * A store's opening hours, used for offline alerts (a TV that's off at night isn't news). Seven entries, Sunday first:
 * null when closed that day, or [from, to] in minutes after midnight. `to` at or before `from` runs past midnight
 * (6 PM – 2 AM), and from = to is open all day. A store that hasn't set any is open 7 AM – 9 PM every day.
 */
export type DayHours = [number, number] | null;
export type OpenHours = DayHours[];

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const DEFAULT_OPEN: OpenHours = Array.from({ length: 7 }, () => [7 * 60, 21 * 60] as [number, number]);

const minute = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 24 * 60;

/** The hours a store saved, checked; anything malformed counts as not set. */
export function parseHours(v: unknown): OpenHours | null {
  if (!Array.isArray(v) || v.length !== 7) return null;
  const out: OpenHours = [];
  for (const d of v) {
    if (d === null) out.push(null);
    else if (Array.isArray(d) && d.length === 2 && minute(d[0]) && minute(d[1])) out.push([d[0], d[1]]);
    else return null;
  }
  return out;
}
export const hoursOf = (v: unknown): OpenHours => parseHours(v) ?? DEFAULT_OPEN;

/** How long the day's hours last, in minutes (from = to: all day). */
const length = ([from, to]: [number, number]) => ((to - from + 1440) % 1440) || 1440;

/** The weekday (0 = Sunday) and minutes after midnight in a time zone. */
export function localDay(now: Date, timeZone: string): { day: number; m: number } {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    return { day: Math.max(0, SHORT.indexOf(get("weekday"))), m: (Number(get("hour")) % 24) * 60 + Number(get("minute")) };
  } catch {
    return { day: now.getDay(), m: now.getHours() * 60 + now.getMinutes() };
  }
}

/**
 * Whether the store is open now, and if so for how many minutes it has been (counting from opening time, or from
 * yesterday's opening for hours that ran past midnight).
 */
export function openNow(hours: OpenHours, timeZone: string, now = new Date()): { open: boolean; openFor: number } {
  const { day, m } = localDay(now, timeZone);
  const today = hours[day];
  if (today) {
    const since = m - today[0];
    if (since >= 0 && since < length(today)) return { open: true, openFor: since };
  }
  const y = hours[(day + 6) % 7];
  if (y) {
    const since = m + 1440 - y[0];
    if (since < length(y)) return { open: true, openFor: since };
  }
  return { open: false, openFor: 0 };
}

const dayText = (d: DayHours) => !d ? "Closed" : d[0] === d[1] ? "Open 24 hours" : `${clock(d[0])} – ${clock(d[1])}`;

/** "Every day 7:00 AM – 9:00 PM", or "Mon–Fri 7:00 AM – 9:00 PM · Sat–Sun 8:00 AM – 6:00 PM · …" */
export function hoursSummary(hours: OpenHours): string {
  const runs: { from: number; to: number; text: string }[] = [];
  // Monday first, which is how people read a week of opening hours
  for (const i of [1, 2, 3, 4, 5, 6, 0]) {
    const text = dayText(hours[i]);
    const last = runs[runs.length - 1];
    if (last && last.text === text) last.to = i; else runs.push({ from: i, to: i, text });
  }
  if (runs.length === 1) return runs[0].text === "Closed" ? "Closed every day" : runs[0].text === "Open 24 hours" ? "Open 24 hours every day" : `Every day ${runs[0].text}`;
  return runs.map((r) => `${SHORT[r.from]}${r.from === r.to ? "" : `–${SHORT[r.to]}`} ${r.text}`).join(" · ");
}

/** Approximate open minutes between `start` and `end` in `timeZone` (exact to 5-minute buckets). */
export function openMinutesBetween(start: Date, end: Date, timeZone: string, rawHours: unknown): number {
  const ms = end.getTime() - start.getTime();
  if (ms <= 0) return 0;
  const hours = hoursOf(rawHours);
  const weekMins = hours.reduce((acc, d) => acc + (d ? length(d) : 0), 0);
  if (weekMins === 0) return 0;
  // For multi-day windows, full weeks contribute exact `weekMins` in O(1); sample only the remainder
  const fullWeeks = Math.floor(ms / (7 * 86_400_000));
  let total = fullWeeks * weekMins;
  let cur = start.getTime() + fullWeeks * 7 * 86_400_000;
  const stop = end.getTime();
  const stepMs = 5 * 60_000;
  while (cur < stop) {
    const chunk = Math.min(stepMs, stop - cur);
    if (openNow(hours, timeZone, new Date(cur + chunk / 2)).open) total += chunk / 60_000;
    cur += chunk;
  }
  return total;
}
