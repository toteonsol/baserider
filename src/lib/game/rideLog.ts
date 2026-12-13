/**
 * rideLog · per-ride stat records + the Hyperider points system (v1).
 *
 * Every ride saves a record pairing GAME stats with REAL trading stats, so
 * rides are comparable (to your own history now; to other riders once the
 * backend leaderboard lands) and the skill↔safety correlation is measurable.
 *
 * Points v2 (transparent, volume-first · the airdrop-farmer's currency):
 *   base   = 1 pt per $1 REAL volume  +  0.02 pt per $1 practice volume,
 *            where the practice half is CAPPED at PRACTICE_CAP per ride.
 *   skill  = ×(1 + dodges·1% + streak·2%, capped +50%) − crashes·5% (floor ×1)
 * Practice is a taste, not a farm: the cap means no amount of free-play can
 * rival one real session, so the points that matter (leaderboard, airdrop
 * narrative) reflect REAL trading. Practice still earns, the funnel needs a
 * hook, just never enough to top the board. Skill amplifies, never replaces.
 */
import { referredBy, REFERRED_BOOST } from "./referral";
import { VENUE_COUNT } from "./venues";

export interface RideRecord {
  id: string;
  ts: number; // ride end, ms
  mode: "bike" | "car" | "3d" | "surf" | "pulse" | "bonus";
  live: boolean;
  sim: { volume: number; coins: number; dodges: number; bestStreak: number; crashes: number };
  real: { fills: number; volume: number; fees: number; pnl: number };
  points: number;
  /** the venue this ride's REAL clips fired at. Optional because rides logged
   *  before venue-tagging shipped do not carry it; those roll up as "unknown"
   *  rather than being dropped from history. */
  venue?: string | null;
  /** the asset the REAL clips traded · older rides lack it and show mode */
  asset?: string | null;
  /** invite code of whoever referred this rider (credited when backend ships) */
  ref?: string | null;
  /** the wallet this ride traded with · the leaderboard's durable identity.
   *  Without it a rider is a random localStorage code: clearing the cache
   *  forks one person into many, and many wallets collapse into one. */
  address?: string | null;
}

/** On Arcus, Lighter and Phoenix a ride's P&L is the account's equity change
 *  since GO LIVE — the fees are already inside it. Elsewhere the P&L is the
 *  trades' price result and the fees come off it. Subtracting fees from an
 *  equity change counted them twice: a session showed twice its real cost and
 *  a loss limit tripped early. One rule, used everywhere a ride's net is said. */
export const feesInPnl = (venue?: string | null) => venue === "arcus" || venue === "lighter" || venue === "lightermain" || venue === "phoenix";
export const rideNet = (venue: string | null | undefined, real: { pnl: number; fees: number }) =>
  feesInPnl(venue) ? real.pnl : real.pnl - real.fees;

/** A convoy's money, as a record can honestly state it.
 *
 *  The wheel road's net is counted once (rideNet) and its price result is the
 *  net plus its fees. A SIDECAR road reports fills, volume and our builder fee
 *  — its engine never learns a price result (grid fills carry no prices) — so
 *  its "pnl − fees" was the builder fee dressed up as a net, and every sidecar
 *  read "+$0.00". No net is claimed for a sidecar; the session's net exists
 *  only when every road's does, and the Logbook checks the rest with each
 *  venue. The wheel's fees also came off an equity change on Arcus, Lighter
 *  and Phoenix — counted twice — before this went through rideNet. */
export function convoyNets(
  primary: { venue: string | null | undefined; pnl: number; fees: number },
  sidecars: { fees: number }[],
): { primaryNet: number; primaryPrice: number; netUsd: number | null; costUsd: number } {
  const primaryNet = rideNet(primary.venue, primary);
  return {
    primaryNet,
    primaryPrice: primaryNet + primary.fees,
    netUsd: sidecars.length === 0 ? primaryNet : null,
    costUsd: primary.fees + sidecars.reduce((a, s) => a + s.fees, 0),
  };
}

const KEY = "rtn-rides";
const MAX = 200;

/** Max points the PRACTICE (play-money) half of a ride can contribute, before
 *  the skill multiplier. Keeps free-play a taste, a real session scales past
 *  this immediately, so practice can never dominate the board. */
export const PRACTICE_CAP = 150;

export function computePoints(r: Omit<RideRecord, "id" | "ts" | "points" | "ref">): number {
  const realPts = r.real.volume * 1;
  const practicePts = Math.min(PRACTICE_CAP, r.sim.volume * 0.02);
  const base = realPts + practicePts;
  const mult = Math.max(
    1,
    1 +
      Math.min(0.5, r.sim.dodges * 0.01 + r.sim.bestStreak * 0.02) -
      r.sim.crashes * 0.05);
  const refBoost = referredBy() ? REFERRED_BOOST : 1;
  return Math.round(base * mult * refBoost);
}

/** One plain-words tip per ride · the rule-based co-driver, the fallback when
 *  the AI one is quiet. Speaks the app's own words (go live, Passenger, the
 *  middle = flat) and never the desk's. Works for every game: a hit is a
 *  crash, a wipeout or a strike; the red is whatever pushes against you. */
export function coachTip(r: RideRecord): string {
  const hits = r.sim.crashes;
  if (hits >= 3) return "You got caught a lot. When the red is coming, move early: a few seconds in the middle costs nothing.";
  if (hits > r.sim.dodges) return "More hits than dodges. Sit in the middle (flat) while it looks red, and step back in when it clears.";
  if (r.live) return "Every live round trip pays pool fees, slippage and gas. Fewer swaps and longer holds cost less.";
  return "Clean riding. Practice as long as you like; no money moves.";
}

/* ── ONE SESSION, COUNTED ONCE ─────────────────────────────────────────────
   A game run hands over the cockpit's real numbers as they stand — and those
   are the SESSION's, cumulative since GO LIVE. Two runs in one armed session
   submitted the same trades twice to the board (volume, fees, P&L, and the
   points volume earns). The cockpit names the session at GO LIVE; each save
   records only what is new since that session's previous save. */
let liveSession: number | null = null;
const CUM_KEY = "rtn-ride-cum";
export function setLiveSession(armedAt: number) {
  if (armedAt > 0) liveSession = armedAt;
}
function sinceLastSave(cum: RideRecord["real"]): RideRecord["real"] {
  if (liveSession == null) return cum;
  try {
    const prev = JSON.parse(localStorage.getItem(CUM_KEY) ?? "null") as ({ session: number } & RideRecord["real"]) | null;
    localStorage.setItem(CUM_KEY, JSON.stringify({ session: liveSession, ...cum }));
    if (!prev || prev.session !== liveSession) return cum;
    return {
      fills: Math.max(0, cum.fills - prev.fills),
      volume: Math.max(0, cum.volume - prev.volume),
      fees: Math.max(0, cum.fees - prev.fees),
      pnl: cum.pnl - prev.pnl,
    };
  } catch {
    return cum;
  }
}

export function saveRide(input: Omit<RideRecord, "id" | "ts" | "points" | "ref">): RideRecord {
  const real = input.real.volume > 0 || input.real.fills > 0 ? sinceLastSave(input.real) : input.real;
  const r = { ...input, real, live: input.live && (real.fills > 0 || real.volume > 0) };
  // tag the road at save time from the cockpit's mirrored selection, so every
  // call site records it without each game having to thread a venue prop
  let venue: string | null = r.venue ?? null;
  // the ASSET rides the same rail — "what did this ride trade" was
  // unanswerable in the logbook because nobody wrote it down
  let asset: string | null = r.asset ?? null;
  if (!venue && r.live) {
    try {
      venue = localStorage.getItem("rtn-venue");
    } catch {
      venue = null;
    }
  }
  if (!asset && r.live) {
    try {
      asset = localStorage.getItem("rtn-asset");
    } catch {
      asset = null;
    }
  }
  const rec: RideRecord = {
    ...r,
    venue,
    asset,
    id: Math.random().toString(36).slice(2, 10),
    ts: Date.now(),
    points: computePoints(r),
    ref: referredBy(),
  };
  /* ── THE DURABLE RECEIPT MOVED TO THE SESSION ──────────────────────────
     A live ride used to write its durable record HERE, once per game run —
     stamped with one time for open and close (so no venue could ever check
     it), and carrying the session's money-so-far, which is cumulative since
     GO LIVE: two runs in one session counted the same trades twice. The ride
     hook now writes ONE receipt per armed session at STOP (useLiveTrading
     disarm · kind "ride", the real open time, the account, the mode, why it
     ended), which the Logbook checks against the venue. This local record
     stays for the game: points, the race card, the run's picture. */
  try {
    const all = listRides();
    all.push(rec);
    localStorage.setItem(KEY, JSON.stringify(all.slice(-MAX)));
  } catch {
    /* storage full/blocked · the ride still happened */
  }
  // the Cup board, the rail's counter and You re-read on this
  if (typeof window !== "undefined") window.dispatchEvent(new Event("rtn-ride-saved"));
  return rec;
}

/** A points AWARD outside a ride (e.g. completing the Daily Set): recorded as
 *  its own honest entry, visible in history, counted by career(), submitted
 *  to the board like any ride. Never used to fake trading stats: sim/real all
 *  zero, only `points` carries value. */
export function saveBonus(points: number): RideRecord {
  const rec: RideRecord = {
    id: Math.random().toString(36).slice(2, 10),
    ts: Date.now(),
    mode: "bonus",
    live: false,
    sim: { volume: 0, coins: 0, dodges: 0, bestStreak: 0, crashes: 0 },
    real: { fills: 0, volume: 0, fees: 0, pnl: 0 },
    points: Math.max(0, Math.round(points)),
    ref: referredBy(),
  };
  try {
    const all = listRides();
    all.push(rec);
    localStorage.setItem(KEY, JSON.stringify(all.slice(-MAX)));
  } catch {
    /* storage full/blocked */
  }
  return rec;
}

export function listRides(): RideRecord[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as RideRecord[];
  } catch {
    return [];
  }
}

export interface Career {
  rides: number;
  points: number;
  realVolume: number;
  realFees: number;
  realPnl: number;
  bestRidePoints: number;
}

export function career(): Career {
  const all = listRides();
  return {
    rides: all.length,
    points: all.reduce((a, r) => a + r.points, 0),
    realVolume: all.reduce((a, r) => a + r.real.volume, 0),
    realFees: all.reduce((a, r) => a + r.real.fees, 0),
    realPnl: all.reduce((a, r) => a + r.real.pnl, 0),
    bestRidePoints: all.reduce((a, r) => Math.max(a, r.points), 0),
  };
}


/* ═══════════════════════════════════════════════════════════════════════════
   THE RACE CARD's numbers.

   A profile that shows one lifetime total answers "how much" and nothing else.
   These helpers answer the questions a farmer actually has: how am I doing
   LATELY, which road is carrying me, what is each road COSTING me, and what
   should I do next. Everything derives from the same ride log, so no number
   here can disagree with history.
   ═══════════════════════════════════════════════════════════════════════════ */

export type WindowKey = "today" | "7d" | "30d" | "all";

export const WINDOW_LABEL: Record<WindowKey, string> = {
  today: "Today",
  "7d": "7 days",
  "30d": "30 days",
  all: "All time",
};

const WINDOW_MS: Record<WindowKey, number> = {
  today: 0, // handled as "since local midnight"
  "7d": 7 * 864e5,
  "30d": 30 * 864e5,
  all: Number.POSITIVE_INFINITY,
};

export function ridesInWindow(w: WindowKey, all = listRides()): RideRecord[] {
  if (w === "all") return all;
  if (w === "today") {
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    return all.filter((r) => r.ts >= midnight.getTime());
  }
  const cutoff = Date.now() - WINDOW_MS[w];
  return all.filter((r) => r.ts >= cutoff);
}

export interface Totals {
  rides: number;
  liveRides: number;
  points: number;
  realVolume: number;
  realFees: number;
  realPnl: number;
  /** what the rides really made or lost, fees included once · see rideNet */
  realNet: number;
  fills: number;
  practiceVolume: number;
}

export function totals(rides: RideRecord[]): Totals {
  return rides.reduce<Totals>(
    (a, r) => ({
      rides: a.rides + 1,
      liveRides: a.liveRides + (r.live ? 1 : 0),
      points: a.points + r.points,
      realVolume: a.realVolume + r.real.volume,
      realFees: a.realFees + r.real.fees,
      realPnl: a.realPnl + r.real.pnl,
      realNet: a.realNet + rideNet(r.venue, r.real),
      fills: a.fills + r.real.fills,
      practiceVolume: a.practiceVolume + r.sim.volume,
    }),
    { rides: 0, liveRides: 0, points: 0, realVolume: 0, realFees: 0, realPnl: 0, realNet: 0, fills: 0, practiceVolume: 0 });
}

export interface VenueRow extends Totals {
  venue: string;
  /** all-in cost per $1M of real volume, the number that decides a road */
  costPerM: number | null;
}

/** Per-road rollup, richest road first. This is the breakdown that turns
 *  "I farmed some volume" into "THIS road is carrying me and THAT one is
 *  costing me". */
export function byVenue(rides: RideRecord[]): VenueRow[] {
  const map = new Map<string, RideRecord[]>();
  for (const r of rides) {
    if (!r.live) continue; // practice has no venue and no cost
    const key = r.venue || "unknown";
    const list = map.get(key);
    if (list) list.push(r);
    else map.set(key, [r]);
  }
  return [...map.entries()]
    .map(([venue, list]) => {
      const t = totals(list);
      // cost = fees paid MINUS pnl earned: a rebate road can come out negative,
      // which is the honest answer, not a floor at zero.
      const net = -t.realNet;
      return {
        venue,
        ...t,
        costPerM: t.realVolume > 0 ? (net / t.realVolume) * 1e6 : null,
      };
    })
    .sort((a, b) => b.realVolume - a.realVolume);
}
