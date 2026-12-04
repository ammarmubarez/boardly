export const MIN_PASSWORD = 8;

/** A temporary password that's easy to read out or type: three groups like "kq7m-4tzr-9hwc", no look-alike characters. */
export function temporaryPassword(): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const s = [...bytes].map((b) => chars[b % chars.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}
