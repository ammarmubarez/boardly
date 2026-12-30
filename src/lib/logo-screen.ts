import { q, q1, tx } from "./db";
import { readAsset } from "./storage";
import { imageSize } from "./image-size";
import { HttpError } from "./auth";
import { uid, type Design, type ImageEl, type Shine } from "./design";

/**
 * A franchise's logo screen: its logo, with a picture beside it if it has one (Mokafé's sketched cup), on a dark
 * board, catching a shine that passes every few seconds. It's an ordinary franchise-wide menu
 * (`organizations.logo_menu_id`), so it can be edited and restyled with any suggested look, and it is the store
 * default of the franchise's stores when the franchise chose its own logo (`organizations.own_logo`): a TV left on
 * "Store default" shows it, and so does every new store. Otherwise they show Boardly's logo (boardly-screen.ts).
 */
export interface Pic { id: string; w: number; h: number }

const SHINE: Shine = { color: "#ffffff", sweep: 4, pause: 5, seconds: 9 };
const BACKGROUND = "radial-gradient(ellipse at 50% 48%, #1b1b1b 0%, #010101 72%)";

/** Fit w x h inside box bw x bh. */
const fit = (p: Pic, bw: number, bh: number) => { const s = Math.min(bw / p.w, bh / p.h); return { w: Math.round(p.w * s), h: Math.round(p.h * s) }; };

export function logoScreenDesign(logo: Pic, art: Pic | null): Design {
  const img = (p: Pic, x: number, y: number, w: number, h: number, extra: Partial<ImageEl> = {}): ImageEl =>
    ({ id: uid(), type: "image", x, y, w, h, assetId: p.id, fit: "contain", radius: 0, shine: { ...SHINE }, ...extra });
  const W = 1920, H = 1080;
  if (!art) {
    const l = fit(logo, 1200, 560);
    return { slides: [{ id: uid(), duration: 60, background: BACKGROUND, elements: [img(logo, (W - l.w) / 2, (H - l.h) / 2, l.w, l.h, { logo: true })] }] };
  }
  // the picture stands tall on the left, the logo beside it; the pair is centred
  const a = fit(art, 620, 880), l = fit(logo, 820, 360), gap = 70;
  const x0 = Math.round((W - (a.w + gap + l.w)) / 2);
  return {
    slides: [{
      id: uid(), duration: 60, background: BACKGROUND,
      elements: [
        img(art, x0, Math.round((H - a.h) / 2), a.w, a.h),
        img(logo, x0 + a.w + gap, Math.round((H - l.h) / 2), l.w, l.h, { logo: true }),
      ],
    }],
  };
}

async function pic(orgId: string, id: string): Promise<Pic> {
  const a = await q1<{ mime: string }>("select mime from assets where id = $1 and org_id = $2", [id, orgId]);
  if (!a || !a.mime.startsWith("image/")) throw new HttpError(400, "Choose one of the franchise's pictures");
  const bytes = await readAsset(id, 0, 64 * 1024);
  const size = bytes && imageSize(bytes);
  if (!size || !size.w || !size.h) throw new HttpError(400, "Boardly couldn't read that picture's size; try a PNG or WebP");
  return { id, ...size };
}

/** canDelete: from the editor's Uploads library (GET /api/assets), whether this person may delete it */
export interface Upload { id: string; filename: string; mime: string; canDelete?: boolean }

/** The franchise's pictures, newest first. */
export const franchiseImages = (orgId: string) =>
  q<Upload>("select id, filename, mime from assets where org_id = $1 and ready and mime like 'image/%' order by created_at desc", [orgId]);

/** The pictures a logo screen would likely use: the newest named like a logo, and the newest cup or emblem drawing. */
export function guessPictures(images: Upload[]): { logo: string | null; art: string | null } {
  const logo = images.find((i) => /logo/i.test(i.filename) && !/outline/i.test(i.filename)) ?? images.find((i) => /logo/i.test(i.filename));
  const art = images.find((i) => i.id !== logo?.id && /sketch|emblem|mascot|icon/i.test(i.filename))
    ?? images.find((i) => i.id !== logo?.id && /cup/i.test(i.filename));
  return { logo: logo?.id ?? null, art: art?.id ?? null };
}

/** The design a logo screen made of these pictures would have (for a preview before saving). */
export async function previewLogoScreen(orgId: string, logo: string, art: string | null) {
  return logoScreenDesign(await pic(orgId, logo), art ? await pic(orgId, art) : null);
}

/**
 * Make or remake the franchise's logo screen. A remade one keeps the look it was given (background, moving
 * backdrop, logo colour). `everyStore`: make it the store default of every store; otherwise only of stores
 * without one. Returns the menu and the stores that now show it by default.
 */
export async function saveLogoScreen(orgId: string, logoId: string, artId: string | null, everyStore: boolean) {
  const design = await previewLogoScreen(orgId, logoId, artId);
  const org = await q1<{ name: string; logo_menu_id: string | null }>("select name, logo_menu_id from organizations where id = $1", [orgId]);
  if (!org) throw new HttpError(404, "Not found");
  const old = org.logo_menu_id ? await q1<{ id: string; design: Design }>("select id, design from menus where id = $1", [org.logo_menu_id]) : null;
  let menuId: string;
  if (old) {
    const was = old.design.slides?.[0];
    if (was) {
      const s = design.slides[0];
      s.background = was.background;
      if (was.effect) s.effect = was.effect;
      const ink = was.elements.find((e): e is ImageEl => e.type === "image" && !!e.logo)?.ink;
      const shine = was.elements.find((e): e is ImageEl => e.type === "image" && !!e.shine)?.shine;
      for (const e of s.elements) if (e.type === "image") { if (e.logo && ink) e.ink = ink; if (shine) e.shine = { ...shine }; }
    }
    await q("update menus set design = $2, version = version + 1, updated_at = now() where id = $1", [old.id, JSON.stringify(design)]);
    menuId = old.id;
  } else {
    menuId = (await q1<{ id: string }>("insert into menus (org_id, location_id, name, design) values ($1, null, 'Logo screen', $2) returning id",
      [orgId, JSON.stringify(design)]))!.id;
    await q("update organizations set logo_menu_id = $2 where id = $1", [orgId, menuId]);
  }
  await q("update organizations set own_logo = true where id = $1", [orgId]);
  const stores = await q<{ id: string; name: string }>(
    `update locations set default_menu_id = $2 where org_id = $1 and ${everyStore ? "true" : "default_menu_id is null"} returning id, name`,
    [orgId, menuId]);
  return { menuId, created: !old, stores, org: org.name };
}

/**
 * Which logo TVs without a menu show: Boardly's (the default) or the franchise's own logo screen, as it was left.
 * A store with a default menu of its own keeps it. Returns how many stores changed.
 */
export async function chooseLogo(orgId: string, own: boolean) {
  const org = await q1<{ logo_menu_id: string | null }>("select logo_menu_id from organizations where id = $1", [orgId]);
  if (!org) throw new HttpError(404, "Not found");
  if (own && !org.logo_menu_id) throw new HttpError(400, "Add your logo first");
  return tx(async (run) => {
    await run("update organizations set own_logo = $2 where id = $1", [orgId, own]);
    if (!org.logo_menu_id) return 0;
    return (await run(own ? "update locations set default_menu_id = $2 where org_id = $1 and default_menu_id is null returning id"
      : "update locations set default_menu_id = null where org_id = $1 and default_menu_id = $2 returning id", [orgId, org.logo_menu_id])).length;
  });
}
