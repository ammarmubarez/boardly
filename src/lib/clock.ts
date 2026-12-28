/**
 * One clock for every TV: the server's. Each TV measures how far its own clock is from the server's
 * (from the time in /api/device/config) and runs time-based effects such as shines on server time, so two
 * TVs whose clocks disagree by a second still shine together.
 */
let offset = 0;
let bestRtt = Infinity;
let lastRtt = 0;

/** How long check-ins take to come back, for the TV's readings (ms). */
export const roundTrips = () => ({ checkinMs: Math.round(lastRtt), checkinBestMs: Number.isFinite(bestRtt) ? Math.round(bestRtt) : 0 });

/** Milliseconds since 1970 on the server's clock (this device's clock until the first measurement). */
export const serverNow = () => Date.now() + offset;

/**
 * Record one measurement: the request left at `sent`, came back at `received` (both local), and the server
 * said `server`. Keeps the measurement with the shortest round trip, the most precise one. Returns true when
 * the offset moved by more than `threshold` ms (effects already running should restart).
 */
export function measure(sent: number, received: number, server: number, threshold = 60): boolean {
  const rtt = received - sent;
  lastRtt = rtt;
  if (!(server > 0) || rtt < 0 || rtt > 5000) return false;
  // a much better (shorter) round trip, or the old one is stale enough to trust a new one anyway
  if (rtt > bestRtt * 1.5 && Math.abs(server + rtt / 2 - received - offset) < 1000) return false;
  bestRtt = Math.min(bestRtt, rtt);
  const next = server + rtt / 2 - received;
  const moved = Math.abs(next - offset) > threshold;
  offset = next;
  return moved;
}
