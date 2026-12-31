import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Encrypts secrets stored in the database (franchises' AI keys) with AES-256-GCM.
 * The encryption key comes from APP_SECRET; set it in production and keep it safe (if it changes, stored AI keys
 * can't be read and have to be entered again). Without it, a random one is created in .data/app-secret for local use.
 */
let cached: Buffer | null = null;
function masterKey(): Buffer {
  if (cached) return cached;
  let secret = process.env.APP_SECRET?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("APP_SECRET must be set in production (at least 32 characters) so encrypted keys survive restarts.");
    }
    const file = path.join(process.cwd(), ".data", "app-secret");
    if (fs.existsSync(file)) secret = fs.readFileSync(file, "utf8").trim();
    else {
      secret = crypto.randomBytes(32).toString("base64url");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, secret, { mode: 0o600 });
    }
  } else if (process.env.NODE_ENV === "production" && secret.length < 32) {
    throw new Error("APP_SECRET is too short for production; use a random string of at least 32 characters.");
  }
  return (cached = crypto.createHash("sha256").update(secret).digest());
}

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", masterKey(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${data.toString("base64url")}`;
}

/** The plain text, or null if it can't be read (e.g. APP_SECRET changed). */
export function decrypt(stored: string): string | null {
  const [v, iv, tag, data] = stored.split(".");
  if (v !== "v1" || !iv || !tag || !data) return null;
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** A signature for `value` that only this server can make (e.g. the state of a sign-in with Square). */
export function sign(value: string): string {
  return crypto.createHmac("sha256", masterKey()).update(value).digest("base64url");
}
