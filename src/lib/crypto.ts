import crypto from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(crypto.scrypt) as (password: crypto.BinaryLike, salt: crypto.BinaryLike, keylen: number) => Promise<Buffer>;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

export async function verifyPasswordAsync(password: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scryptAsync(password, Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

/** 8-digit numeric code, easy to type with a TV remote. */
export function randomCode(): string {
  return String(crypto.randomInt(0, 100_000_000)).padStart(8, "0");
}

/** 6 characters for a TV to show and a person to type: no 0/O, 1/I/L, 5/S or 2/Z look-alikes. */
export function pairingCode(): string {
  const abc = "ABCDEFGHJKMNPQRTUVWXY346789";
  return Array.from({ length: 6 }, () => abc[crypto.randomInt(0, abc.length)]).join("");
}

export function slugify(s: string): string {
  // "Mokafé" -> "mokafe": split accented letters into letter + accent, then drop the accent
  return s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "org";
}

/** Compare two secrets without the time taken giving away how much of them matched. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(sha256(a), "hex"), y = Buffer.from(sha256(b), "hex");
  return crypto.timingSafeEqual(x, y);
}
