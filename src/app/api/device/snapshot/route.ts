import { route, json, body } from "@/lib/api";
import { q } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { deviceScreen } from "@/lib/device";

/**
 * POST /api/device/snapshot { image?: "data:image/jpeg;base64,…", menuId, etag, slide, slides, state } — the TV's
 * answer to "See the screen". The picture (TV app 0.7+) is a small JPEG of what's on the screen; without one, which
 * slide of which menu it shows is enough for the dashboard to draw it.
 */
const MAX_IMAGE = 1_500_000; // bytes

export const POST = route(async (req) => {
  const s = await deviceScreen(req);
  const b = await body(req);
  let image: Buffer | null = null;
  if (typeof b.image === "string" && b.image) {
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(b.image);
    if (!m) throw new HttpError(400, "The picture must be a JPEG");
    image = Buffer.from(m[1], "base64");
    if (image.length > MAX_IMAGE) throw new HttpError(413, "The picture is too big");
    if (image[0] !== 0xff || image[1] !== 0xd8) throw new HttpError(400, "The picture must be a JPEG");
  }
  const int = (v: unknown, max: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max ? (v as number) : 0);
  const state = ["menu", "home", "no-menu"].includes(b.state) ? b.state : "menu";
  const menuId = typeof b.menuId === "string" && /^[0-9a-f-]{36}$/.test(b.menuId) ? b.menuId : null;
  await q(
    `insert into screen_snapshots (screen_id, taken_at, image, menu_id, etag, slide, slides, state) values ($1, now(), $2, $3, $4, $5, $6, $7)
     on conflict (screen_id) do update set taken_at = now(), image = $2, menu_id = $3, etag = $4, slide = $5, slides = $6, state = $7`,
    [s.id, image, menuId, typeof b.etag === "string" ? b.etag.slice(0, 200) : "", int(b.slide, 500), int(b.slides, 500), state]);
  return json({ ok: true });
});
