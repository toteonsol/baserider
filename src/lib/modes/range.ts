/**
 * RANGE RIDER MATH · pure, tested in verify:modes.
 *
 * The road is a Slipstream liquidity position: its edges are the position's
 * price range, the car is the pool price. While the car is on the road the
 * position earns swap fees; off the road it earns nothing and holds only one
 * of the two tokens.
 *
 * Pool conventions on Base (all four stock pools): token0 = USDC (6
 * decimals), token1 = the stock (8 decimals). The pool's raw price P is
 * token1 units per token0 unit, so the dollar price of one stock is
 * px = 10^(8-6) / P = 100 / P. A HIGHER stock price is a LOWER tick.
 */
import { COSTS, TICK_SPACING, gasUsd } from "./config";

export const DEC0 = 6; // USDC
export const DEC1 = 8; // stock
const SCALE = 10 ** (DEC1 - DEC0); // 100

/* ── price, ticks ── */
export const rawFromPx = (px: number) => SCALE / px;
export const pxFromRaw = (P: number) => SCALE / P;
export const tickFromPx = (px: number) => Math.log(rawFromPx(px)) / Math.log(1.0001);
export const pxFromTick = (t: number) => pxFromRaw(Math.pow(1.0001, t));
export const pxFromSqrtX96 = (sqrtX96: bigint) => {
  const s = Number(sqrtX96) / 2 ** 96;
  return pxFromRaw(s * s);
};

export interface Range {
  /** lower and upper tick (tickLower < tickUpper), multiples of the spacing */
  tickLower: number;
  tickUpper: number;
  /** dollar prices of the road's edges (lo < hi) */
  lo: number;
  hi: number;
}

/**
 * A road of half-width `w` (0.01 = 1%) around `px`, snapped OUTWARD to the
 * pool's tick spacing so it is never narrower than asked, and at least one
 * spacing wide on each side.
 */
export function rangeAround(px: number, w: number, spacing = TICK_SPACING): Range {
  const tHiPx = tickFromPx(px * (1 + w)); // the higher price is the lower tick
  const tLoPx = tickFromPx(px * (1 - w));
  const t = tickFromPx(px);
  let tickLower = Math.floor(tHiPx / spacing) * spacing;
  let tickUpper = Math.ceil(tLoPx / spacing) * spacing;
  const at = Math.round(t / spacing) * spacing;
  if (tickLower >= at) tickLower = at - spacing;
  if (tickUpper <= at) tickUpper = at + spacing;
  if (tickUpper - tickLower < 2 * spacing) tickUpper = tickLower + 2 * spacing;
  return { tickLower, tickUpper, lo: pxFromTick(tickUpper), hi: pxFromTick(tickLower) };
}

/* ── liquidity and amounts (raw token units, floats) ── */
const sq = (t: number) => Math.sqrt(Math.pow(1.0001, t));

/** Raw token amounts a position of liquidity L holds at dollar price px. */
export function amountsFor(L: number, r: Pick<Range, "tickLower" | "tickUpper">, px: number): { a0: number; a1: number } {
  const sa = sq(r.tickLower);
  const sb = sq(r.tickUpper);
  const s = Math.sqrt(rawFromPx(px));
  if (s <= sa) return { a0: (L * (sb - sa)) / (sa * sb), a1: 0 };
  if (s >= sb) return { a0: 0, a1: L * (sb - sa) };
  return { a0: (L * (sb - s)) / (s * sb), a1: L * (s - sa) };
}

/** The most liquidity raw amounts a0, a1 can make at price px (the pool takes the smaller side). */
export function liquidityFor(a0: number, a1: number, r: Pick<Range, "tickLower" | "tickUpper">, px: number): number {
  const sa = sq(r.tickLower);
  const sb = sq(r.tickUpper);
  const s = Math.sqrt(rawFromPx(px));
  if (s <= sa) return (a0 * sa * sb) / (sb - sa);
  if (s >= sb) return a1 / (sb - sa);
  return Math.min((a0 * s * sb) / (sb - s), a1 / (s - sa));
}

/** Dollars a position of liquidity L is worth at price px. */
export function valueOf(L: number, r: Pick<Range, "tickLower" | "tickUpper">, px: number): number {
  const { a0, a1 } = amountsFor(L, r, px);
  return a0 / 10 ** DEC0 + (a1 / 10 ** DEC1) * px;
}

/** The share of a fresh position's value that must be stock, at price px (0 above the road, 1 below it). */
export function stockShare(r: Pick<Range, "tickLower" | "tickUpper">, px: number): number {
  const { a0, a1 } = amountsFor(1e12, r, px);
  const usd0 = a0 / 10 ** DEC0;
  const usd1 = (a1 / 10 ** DEC1) * px;
  return usd0 + usd1 > 0 ? usd1 / (usd0 + usd1) : 0;
}

/**
 * What to swap so the ride account's holdings fit a new road.
 *   usdc   dollars of USDC held for the position
 *   stock  stock held for it (whole tokens)
 * Returns a buy (USDC in) or sell (stock in) and its size, or none when the
 * move is under `dustUsd` (the pool takes what fits; the rest waits in the
 * ride account).
 */
export function rebalancePlan(usdc: number, stock: number, px: number, share: number, dustUsd = 0.1): { side: "buy" | "sell" | "none"; usd: number; stock: number } {
  const total = usdc + stock * px;
  const wantStockUsd = total * share;
  const haveStockUsd = stock * px;
  const d = wantStockUsd - haveStockUsd;
  if (Math.abs(d) < dustUsd) return { side: "none", usd: 0, stock: 0 };
  if (d > 0) return { side: "buy", usd: Math.min(d, usdc), stock: 0 };
  return { side: "sell", usd: Math.min(-d, haveStockUsd), stock: Math.min(-d / px, stock) };
}

/**
 * Minimums for the mint: the amounts the pool may take if the price moves by
 * up to `slip` either way between the quote and the block, less 1%. A move
 * beyond that refuses the mint on chain ('PS'), and the batch reverts whole.
 */
export function mintMins(a0: number, a1: number, r: Pick<Range, "tickLower" | "tickUpper">, px: number, slip = 0.003): { min0: number; min1: number } {
  // what the pool would take at each price: the most liquidity the offer makes there, and its amounts
  const at = (p: number) => amountsFor(liquidityFor(a0, a1, r, p), r, p);
  const pts = [px * (1 - slip), px * (1 - slip / 2), px, px * (1 + slip / 2), px * (1 + slip)].map(at);
  const m0 = Math.min(a0, ...pts.map((x) => x.a0));
  const m1 = Math.min(a1, ...pts.map((x) => x.a1));
  return { min0: Math.max(0, Math.floor(m0 * 0.99)), min1: Math.max(0, Math.floor(m1 * 0.99)) };
}

/* ── the honest readout ── */
export interface Readout {
  /** what the position holds now, whole tokens */
  usdc: number;
  stock: number;
  /** those two at today's price */
  value: number;
  /** if the rider had kept the tokens put in instead (the hold value) */
  holdValue: number;
  /** impermanent loss: value - holdValue (zero or negative) */
  il: number;
  /** fees earned and not yet collected, dollars */
  fees: number;
  /** what exit gives against the USDC put in: value + fees - entry - costs paid */
  net: number;
  onRoad: boolean;
}

export function readout(p: {
  L: number;
  range: Pick<Range, "tickLower" | "tickUpper" | "lo" | "hi">;
  px: number;
  /** what went in, whole tokens */
  in0: number;
  in1: number;
  /** USDC the ride spent to open it (the budget used) */
  entryUsd: number;
  fees: number;
  costs: number;
}): Readout {
  const { a0, a1 } = amountsFor(p.L, p.range, p.px);
  const usdc = a0 / 10 ** DEC0;
  const stock = a1 / 10 ** DEC1;
  const value = usdc + stock * p.px;
  const holdValue = p.in0 + p.in1 * p.px;
  return {
    usdc,
    stock,
    value,
    holdValue,
    il: Math.min(0, value - holdValue),
    fees: p.fees,
    net: value + p.fees - p.entryUsd - p.costs,
    onRoad: p.px > p.range.lo && p.px < p.range.hi,
  };
}

/** "If you exit now you get 4.92 USDC + 0.0142 TSLA (worth $9.91)" */
export function exitLine(r: Readout, ticker: string): string {
  const s = r.stock >= 1 ? r.stock.toFixed(4) : r.stock.toPrecision(3);
  return `If you exit now you get ${(r.usdc + 0).toFixed(2)} USDC + ${r.stock > 0 ? s : "0"} ${ticker}, worth $${r.value.toFixed(2)}, plus $${r.fees.toFixed(4)} in fees.`;
}

/** "Price moves cost you $0.03 against just holding what you put in" */
export function ilLine(r: Readout): string {
  if (r.il > -0.005) return "Against just holding what you put in: about even so far.";
  return `Against just holding what you put in, price moves cost $${(-r.il).toFixed(2)} so far (impermanent loss). It shrinks if the price comes back.`;
}

/* ── Smart Drive ── */
export interface WidthPreset {
  id: "calm" | "normal" | "wild";
  label: string;
  /** half-width, 0.01 = 1% */
  w: number;
  line: string;
}

/**
 * Road widths from the stock's recent moves (DexScreener's 1h and 24h change,
 * in %). A quiet stock gets a narrow road; a wild one a wide road.
 */
export function widthPresets(move1hPct: number, move24Pct: number): WidthPreset[] {
  const base = Math.max(Math.abs(move1hPct), Math.abs(move24Pct) / Math.sqrt(24), 0.3) / 100;
  const clamp = (v: number) => Math.min(0.2, Math.max(0.003, v));
  return [
    { id: "calm", label: "Calm", w: clamp(Math.max(0.005, base)), line: "Narrow road. More fees while on it, leaves it sooner." },
    { id: "normal", label: "Normal", w: clamp(Math.max(0.01, base * 2)), line: "The middle way." },
    { id: "wild", label: "Wild", w: clamp(Math.max(0.025, base * 4)), line: "Wide road. Stays on longer, fewer fees per dollar." },
  ];
}

/** Fee rate of a position, dollars per hour while on the road, from the pool's fee per unit of liquidity. */
export const feesPerHour = (L: number, feePerLDay: number) => (L * feePerLDay) / 24;

/** What one recenter costs: closing, a rebalance swap (LI.FI's fee), reopening; network fees at the given gas price. */
export function recenterCost(p: { swapUsd: number; gwei: number; ethUsd: number }): number {
  const gas = COSTS.closeGas + COSTS.opGas + (p.swapUsd > 0 ? COSTS.swapGas : 0) + COSTS.mintGas + COSTS.opGas;
  return gasUsd(gas, p.gwei, p.ethUsd) + p.swapUsd * COSTS.lifiFee;
}

export type OffRoad = "recenter" | "exit";

export interface DriveInput {
  now: number;
  onRoad: boolean;
  /** when the car left the road (ms), or 0 while on it */
  offSince: number;
  /** seconds off the road before the rider's off-road choice acts */
  offRoadSec: number;
  offRoad: OffRoad;
  autopilot: boolean;
  lastRecenterAt: number;
  minIntervalSec: number;
  /** what a recenter would cost, dollars */
  cost: number;
  /** fees the recentered position is estimated to earn until the ride ends, dollars */
  estFees: number;
  /** net now (value + fees - entry - costs) and the rider's max loss */
  net: number;
  maxLossUsd: number;
}

export type DriveAction = { kind: "none" | "exit" | "recenter" | "hold"; why: string };

/**
 * THE SMART DRIVE RULE, in order:
 *   1  max loss reached: exit to USDC, always
 *   2  on the road: nothing to do
 *   3  off the road for less than the rider's wait: nothing yet
 *   4  rider chose exit: exit to USDC
 *   5  recenter (rider's choice, or autopilot) only when the last recenter is
 *      at least the minimum interval ago AND it costs no more than the fees
 *      it is estimated to earn. Otherwise hold, and say why.
 */
export function smartDrive(d: DriveInput): DriveAction {
  if (d.net <= -d.maxLossUsd) return { kind: "exit", why: `Max loss of $${d.maxLossUsd.toFixed(2)} reached. Exiting to USDC.` };
  if (d.onRoad) return { kind: "none", why: "On the road and earning fees." };
  const off = d.offSince ? (d.now - d.offSince) / 1000 : 0;
  if (off < d.offRoadSec) return { kind: "none", why: `Off the road for ${Math.floor(off)}s. Waiting ${d.offRoadSec}s before acting.` };
  if (d.offRoad === "exit") return { kind: "exit", why: `Off the road for ${d.offRoadSec}s. You chose exit to USDC.` };
  const since = (d.now - d.lastRecenterAt) / 1000;
  if (d.lastRecenterAt && since < d.minIntervalSec) return { kind: "hold", why: `Last recenter was ${Math.floor(since)}s ago. The minimum gap is ${d.minIntervalSec}s.` };
  if (d.cost > d.estFees)
    return { kind: "hold", why: `Recentering costs about $${d.cost.toFixed(3)}, more than the $${d.estFees.toFixed(4)} in fees it would likely earn. Smart Drive holds.` };
  return { kind: "recenter", why: `Recentering for about $${d.cost.toFixed(3)} against about $${d.estFees.toFixed(4)} in likely fees.` };
}

/** The ghost line: where Smart Drive would center the road, a smoothed price (EMA over the recent samples). */
export function ghostCenter(series: number[], alpha = 0.08): number {
  if (!series.length) return 0;
  let e = series[0];
  for (let i = 1; i < series.length; i++) e = e + alpha * (series[i] - e);
  return e;
}
