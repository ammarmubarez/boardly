const COOKIE = "boardly_org";
/** Works in this franchise from now on (this browser). The server checks who may see it; this only says which one to show. */
export function pickOrg(id: string) { document.cookie = `${COOKIE}=${id}; path=/; max-age=31536000; samesite=lax`; }
export const pickedOrg = (id: string) => document.cookie.split("; ").includes(`${COOKIE}=${id}`);
