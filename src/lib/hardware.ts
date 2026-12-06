import { HttpError } from "./auth";

/**
 * A TV box's serial number and MAC address, as Boardly keeps them. Android apps can't read either (Android 10+ hides
 * them), so they come from Boardly Helper over adb (`getprop ro.serialno`, `/sys/class/net/<wlan0|eth0>/address`), or
 * are typed in from the box's label or the router.
 */

/** "aa-bb-cc-dd-ee-ff", "aabb.ccdd.eeff", "AABBCCDDEEFF" → "AA:BB:CC:DD:EE:FF"; null for empty. Throws on anything else. */
export function cleanMac(v: unknown): string | null {
  if (v == null || String(v).trim() === "") return null;
  const hex = String(v).replace(/[\s:.-]/g, "");
  if (!/^[0-9a-fA-F]{12}$/.test(hex)) throw new HttpError(400, "A MAC address has 12 letters and digits (0–9, A–F), like 1C:3B:F3:12:AB:90.");
  return hex.toUpperCase().match(/../g)!.join(":");
}

/** The serial on the label: letters, digits and dashes, up to 40. null for empty. Throws on anything else. */
export function cleanSerial(v: unknown): string | null {
  if (v == null || String(v).trim() === "") return null;
  const s = String(v).trim();
  if (!/^[\w-]{3,40}$/.test(s)) throw new HttpError(400, "A serial number is 3–40 letters, digits or dashes.");
  return s;
}

/** What a helper reported, never throwing: junk is dropped (and the all-zero or "unknown" values Android gives). */
export function reported(serial: unknown, mac: unknown): { serial: string | null; mac: string | null } {
  let s: string | null = null, m: string | null = null;
  try { s = cleanSerial(serial); } catch {}
  try { m = cleanMac(mac); } catch {}
  if (s && /^(unknown|0+|null)$/i.test(s)) s = null;
  if (m && /^(00:00:00:00:00:00|02:00:00:00:00:00|FF:FF:FF:FF:FF:FF)$/.test(m)) m = null;
  return { serial: s, mac: m };
}

/** A Wi-Fi MAC with the "locally administered" bit is a private (randomized) one, not the box's own. */
export const randomMac = (mac: string | null) => !!mac && (parseInt(mac.slice(0, 2), 16) & 2) === 2;
