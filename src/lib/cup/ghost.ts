/**
 * RACE THE MARKET · a ghost car that follows the ridden stock's real price
 * path during your ride.
 *
 * The ghost drives at a steady reference pace, sped up while the stock is
 * above its price at the start of your ride and slowed while it is below.
 * Its lane follows the last real move: right after a rise, left after a fall,
 * centre while the price holds. You stay ahead of it by driving fast and
 * clean. Units match ThreeRide: speed in world units, distance in km at the
 * displayed speed (speed × 3 km/h). Pure functions only.
 */

/** The ghost's pace while the stock is flat · a car with the throttle held about half way. */
export const GHOST_BASE_SPEED = 66;
/** How hard the price path pushes the pace: 0.2% move = +30% pace. */
export const GHOST_AMP = 150;
/** The most the price path can add or take off the pace. */
export const GHOST_MAX_LEAN = 0.35;

export interface GhostState {
  km: number;
  startMid: number;
  lastMid: number;
  /** 0 left, 1 centre, 2 right */
  lane: number;
}

export const freshGhost = (): GhostState => ({ km: 0, startMid: 0, lastMid: 0, lane: 1 });

/** The ghost's pace for a return since the ride started (fraction, 0.002 = +0.2%). */
export function ghostSpeed(ret: number): number {
  const lean = Math.max(-GHOST_MAX_LEAN, Math.min(GHOST_MAX_LEAN, (Number.isFinite(ret) ? ret : 0) * GHOST_AMP));
  return GHOST_BASE_SPEED * (1 + lean);
}

/** Advance the ghost by dt seconds with the latest real price (0 = no read yet). */
export function advanceGhost(g: GhostState, dt: number, mid: number): GhostState {
  const startMid = g.startMid > 0 ? g.startMid : mid > 0 ? mid : 0;
  const ret = startMid > 0 && mid > 0 ? mid / startMid - 1 : 0;
  let lane = g.lane;
  if (mid > 0 && g.lastMid > 0 && mid !== g.lastMid) lane = mid > g.lastMid ? 2 : 0;
  const km = g.km + (ghostSpeed(ret) * 3 * Math.max(0, dt)) / 3600;
  return { km, startMid, lastMid: mid > 0 ? mid : g.lastMid, lane };
}

/** Metres between you and the ghost · positive = you lead. */
export const leadMetres = (myKm: number, ghostKm: number): number => Math.round((myKm - ghostKm) * 1000);

export interface GhostVerdict {
  won: boolean;
  metres: number;
  /** the stock's move during the ride, %, or null without two prices */
  movePct: number | null;
  line: string;
}

export function ghostVerdict(myKm: number, g: GhostState, ticker: string): GhostVerdict {
  const lead = leadMetres(myKm, g.km);
  const movePct = g.startMid > 0 && g.lastMid > 0 ? (g.lastMid / g.startMid - 1) * 100 : null;
  const won = lead >= 0;
  const m = Math.abs(lead).toLocaleString("en-US");
  return {
    won,
    metres: lead,
    movePct,
    line: won ? `You beat the ${ticker} market car by ${m} m` : `The ${ticker} market car beat you by ${m} m`,
  };
}
