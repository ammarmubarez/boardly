import { route, json, body } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import type { ScreenCalibration } from "@/lib/design";

type Ctx = { params: Promise<{ id: string }> };

const clamp = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

/** PUT /api/screens/[id]/calibration — Save per-screen overscan safe-margin (0..8%), brightness (0.5..1.5), contrast (0.5..1.5). */
export const PUT = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const { id } = await params;
  const screen = await q1<{ id: string; location_id: string }>("select id, location_id from screens where id = $1", [id]);
  if (!screen) throw new HttpError(404, "Screen not found");
  await getLocationFor(u, screen.location_id);
  const b = await body(req);
  const calibration: ScreenCalibration = {
    overscan: Math.round(clamp(b.overscan, 0, 8, 0) * 10) / 10,
    brightness: Math.round(clamp(b.brightness, 0.5, 1.5, 1) * 100) / 100,
    contrast: Math.round(clamp(b.contrast, 0.5, 1.5, 1) * 100) / 100,
  };
  await q("update screens set calibration = $2 where id = $1", [screen.id, JSON.stringify(calibration)]);
  return json({ ok: true, calibration });
});
