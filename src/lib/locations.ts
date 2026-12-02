import { q1 } from "./db";
import { HttpError } from "./auth";
import { randomCode } from "./crypto";

/** Generate an enrollment code that is not in use. */
export async function uniqueCode(): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const code = randomCode();
    if (!(await q1("select 1 from locations where enroll_code = $1", [code]))) return code;
  }
  throw new HttpError(500, "Could not allocate a code");
}

/**
 * A menu can be assigned to a location/screen when it is in the same organization and is
 * either franchise-wide (location_id null) or belongs to that exact location.
 */
export async function assertMenuAssignable(menuId: string, location: { id: string; org_id: string }) {
  const m = await q1<any>("select org_id, location_id from menus where id = $1", [menuId]);
  if (!m || m.org_id !== location.org_id || (m.location_id && m.location_id !== location.id)) {
    throw new HttpError(400, "That menu can't be used at this location");
  }
}

export function formatCode(code: string) {
  return `${code.slice(0, 4)} ${code.slice(4)}`;
}

