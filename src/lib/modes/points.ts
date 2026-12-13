/**
 * MODE POINTS · good decisions and real fees, not volume. Pure.
 *
 *   LP fees      Range Rider fees that were collected on chain score
 *                LP_POINTS_PER_CENT per cent, up to LP_POINTS_MAX a ride. The
 *                Cup server scores these itself from the collect transaction
 *                (pool Collect minus Burn in the same transaction), never from
 *                the client: relay cup.mjs verifyLp. Copied there;
 *                cup.test.mjs fails on drift.
 *   Decisions    a few points the ride itself can see: staying on the road,
 *                holding instead of a recenter that cost more than it earned,
 *                gates that filled, miles bought below the ride's average
 *                price. They travel as client points, which the server caps
 *                as it caps every ride (a ride with no verified swap scores
 *                its LP fees only).
 *
 * Fees are hard to fake: to earn a cent of fees someone must pay swap fees
 * to the same pool, shared with every other in-range position, and the
 * unstaked fee keeps 5% of what an unstaked position earns. Washing trades
 * to farm these points costs more than it scores, and a ride caps them.
 */
export const LP_POINTS_PER_CENT = 10;
export const LP_POINTS_MAX = 150;

export function lpFeePoints(feesUsd: number): number {
  if (!Number.isFinite(feesUsd) || feesUsd <= 0) return 0;
  return Math.min(LP_POINTS_MAX, Math.floor(feesUsd * 100 * LP_POINTS_PER_CENT + 1e-9));
}

export interface DecisionInput {
  mode: "range" | "miles" | "gates" | "convoy";
  /** range: share of the ride on the road, 0..1 */
  onRoadShare?: number;
  /** range: times Smart Drive held instead of a recenter that would cost more than it earns */
  wiseHolds?: number;
  /** gates: gates that filled */
  gatesFilled?: number;
  /** miles: average price paid and the ride's average price */
  milesAvg?: number;
  rideAvg?: number;
}

export function decisionPoints(d: DecisionInput): number {
  if (d.mode === "range") return Math.round(60 * Math.min(1, Math.max(0, d.onRoadShare ?? 0))) + Math.min(3, d.wiseHolds ?? 0) * 10;
  if (d.mode === "gates") return Math.min(3, d.gatesFilled ?? 0) * 15;
  if (d.mode === "miles") return d.milesAvg && d.rideAvg && d.milesAvg < d.rideAvg ? 20 : 0;
  return 0;
}
