import { logTv } from "@/lib/diagnostics";
import { route, json } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser } from "@/lib/auth";
import { dashboardScreen, designAsShown } from "@/lib/snapshots";

/**
 * "See the screen" in the screen's ··· menu.
 * POST asks the TV for a picture of what it shows; it answers at its next check-in (within 10 seconds).
 * GET is what came back: a real picture (TV app 0.7+), or which slide of which menu it was showing (older apps), with
 * that menu's design so the dashboard can draw it.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const u = await apiUser();
  const s = await dashboardScreen(u, (await params).id);
  const r = await q1<{ at: string }>("update screens set snapshot_requested_at = now() where id = $1 returning snapshot_requested_at as at", [s.id]);
  await logTv(s.id, "requested", `See the screen, by ${u.name || u.email}`);
  return json({ requestedAt: new Date(r!.at).toISOString() });
});

export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const s = await dashboardScreen(await apiUser(), (await params).id);
  const snap = await q1<{ taken_at: string; has_image: boolean; menu_id: string | null; slide: number; slides: number; state: string }>(
    "select taken_at, image is not null as has_image, menu_id, slide, slides, state from screen_snapshots where screen_id = $1", [s.id]);
  if (!snap) return json({ snapshot: null });
  const shown = !snap.has_image && snap.menu_id ? await designAsShown(snap.menu_id, s.location_id) : null;
  return json({
    snapshot: {
      takenAt: new Date(snap.taken_at).toISOString(), image: snap.has_image ? `/api/screens/${s.id}/snapshot/image?t=${new Date(snap.taken_at).getTime()}` : null,
      slide: snap.slide, slides: snap.slides, state: snap.state, menuName: shown?.name ?? null,
      // drawn from the design when the TV couldn't send a picture
      design: shown?.design ?? null,
    },
  });
});
