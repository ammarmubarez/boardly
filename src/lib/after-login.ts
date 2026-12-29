/**
 * Where to go once signed in: a page of this site someone was sent to (?next=, from the QR code on a TV), or the
 * dashboard. Only a plain path is followed, never another site's address.
 */
export const afterLogin = (next: unknown) => (typeof next === "string" && /^\/connect\/[A-Za-z0-9]{1,12}$/.test(next) ? next : "/admin");
