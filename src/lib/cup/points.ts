/**
 * CUP POINTS · what counts on the Weekly Stock Cup.
 *
 * Only live rides score: a ride counts once at least one real swap from the
 * rider's own wallet confirmed on Base. The base is the game's existing ride
 * formula (rideLog.computePoints: 1 point per $1 traded, plus the ride score
 * from coins and riding with the flow, capped at PRACTICE_CAP, times the skill
 * multiplier). On top of it:
 *
 *   cup = round(base × LIVE_MULTIPLIER) + min(trades, TRADE_BONUS_MAX) × TRADE_BONUS
 *
 * A ride with no confirmed trade scores 0, whatever the game score. Pure.
 */

/** Live rides count double on the Cup. */
export const LIVE_MULTIPLIER = 2;
/** Bonus per confirmed live trade (each buy or sell that landed on Base). */
export const TRADE_BONUS = 10;
/** Trades per ride that earn the trade bonus. More trades still count for volume. */
export const TRADE_BONUS_MAX = 20;
/** Winning a dare on the same stock with a live ride, once per dare. */
export const DARE_WIN_BONUS = 50;
/** The ride score part of the base, from rideLog (kept in sync by verify:cup). */
export const RIDE_SCORE_CAP = 150;

export interface CupRideInput {
  /** a live ride: at least one confirmed swap */
  live: boolean;
  /** rideLog.computePoints for the ride */
  points: number;
  /** confirmed swaps this ride */
  fills: number;
}

export function cupPointsFor(r: CupRideInput): number {
  if (!r.live || !(r.fills > 0)) return 0;
  const base = Math.max(0, Math.round(r.points)) * LIVE_MULTIPLIER;
  const trades = Math.min(TRADE_BONUS_MAX, Math.max(0, Math.floor(r.fills))) * TRADE_BONUS;
  return Math.round(base + trades);
}

/** The rules as the app says them, in one place (Points sheet, Learn, result). */
export const POINTS_RULES: { k: string; v: string }[] = [
  { k: "Only live rides score", v: "A ride counts for the Cup once at least one real swap from your own wallet confirms on Base. No trade, no Cup points." },
  { k: "1 point per $1 traded", v: "Every dollar your swaps move counts, buys and sells." },
  { k: `Ride score, up to ${RIDE_SCORE_CAP}`, v: "Coins, distance while you hold a lane, and riding with the pool's flow add up to " + RIDE_SCORE_CAP + " points a ride. Clean driving lifts it by up to half again." },
  { k: `Live bonus x${LIVE_MULTIPLIER}`, v: `The ride's points count ${LIVE_MULTIPLIER === 2 ? "double" : `x${LIVE_MULTIPLIER}`} on the Cup.` },
  { k: `+${TRADE_BONUS} per trade`, v: `Each confirmed buy or sell adds ${TRADE_BONUS}, for up to ${TRADE_BONUS_MAX} trades a ride. Every trade has costs, so trade because you mean it.` },
  { k: `+${DARE_WIN_BONUS} for a dare win`, v: "Beat a friend's dare on the same stock with a live ride. Once per dare." },
  { k: "Crew points", v: "Your crew's score is the sum of its members' Cup points this week." },
];
