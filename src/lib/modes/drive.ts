/**
 * MILES, GATES, CONVOY · the pure rules, tested in verify:modes.
 *
 *   Miles   while riding, every `metersPerStep` of road owes `usdPerStep` of
 *           stock. Owed cents are batched: one real buy goes only when the
 *           owed amount reaches the smallest buy that is worth its costs, and
 *           never sooner than `minGapSec` after the last one.
 *   Gates   a buy gate below the price, a sell gate above it. A gate fills
 *           when the price touches it while the ride is open.
 *   Convoy  riders who want opposite sides in the same few seconds could
 *           trade with each other instead of the pool. Preview only: see
 *           convoyMatch for what it would net, and why it is not live.
 */

/* ── Miles ── */
export interface MilesRule {
  metersPerStep: number;
  usdPerStep: number;
  /** smallest real buy, dollars (cost check: LI.FI's 0.25% plus about a third of a cent of gas) */
  minBuyUsd: number;
  minGapSec: number;
  /** the most the miles may spend this ride */
  capUsd: number;
}

export const MILES_DEFAULT: MilesRule = { metersPerStep: 100, usdPerStep: 0.1, minBuyUsd: 1, minGapSec: 10, capUsd: 10 };

/** Road speed from the rider's throttle (0..1): 10 to 40 m/s. */
export const milesSpeed = (throttle: number) => 10 + 30 * Math.min(1, Math.max(0, throttle));

export interface MilesState {
  meters: number;
  /** dollars owed by distance and not yet bought */
  owed: number;
  /** dollars spent on real buys */
  spent: number;
  /** stock bought, whole tokens */
  bought: number;
  buys: number;
  lastBuyAt: number;
}

export const freshMiles = (): MilesState => ({ meters: 0, owed: 0, spent: 0, bought: 0, buys: 0, lastBuyAt: 0 });

/** Add distance. Owes by whole steps only, and never past the cap. */
export function addMeters(s: MilesState, meters: number, r: MilesRule): MilesState {
  const before = Math.floor(s.meters / r.metersPerStep);
  const m = s.meters + Math.max(0, meters);
  const after = Math.floor(m / r.metersPerStep);
  const room = Math.max(0, r.capUsd - s.spent - s.owed);
  const add = Math.min(room, (after - before) * r.usdPerStep);
  return { ...s, meters: m, owed: round6(s.owed + add) };
}

/** The buy to send now, dollars, or 0: owed reached the minimum, the gap passed, and the cap allows it. */
export function milesBuyNow(s: MilesState, now: number, r: MilesRule): number {
  if (s.owed + 1e-9 < r.minBuyUsd) return 0;
  if (s.lastBuyAt && now - s.lastBuyAt < r.minGapSec * 1000) return 0;
  const left = r.capUsd - s.spent;
  if (left + 1e-9 < r.minBuyUsd) return 0;
  return round6(Math.min(s.owed, left));
}

/** Book a buy that landed. */
export function milesBought(s: MilesState, usd: number, stock: number, now: number): MilesState {
  return { ...s, owed: round6(Math.max(0, s.owed - usd)), spent: round6(s.spent + usd), bought: s.bought + stock, buys: s.buys + 1, lastBuyAt: now };
}

/** A buy that failed: what was owed stays owed, and the gap restarts so it is not hammered. */
export const milesFailed = (s: MilesState, now: number): MilesState => ({ ...s, lastBuyAt: now });

export const avgPrice = (s: Pick<MilesState, "spent" | "bought">) => (s.bought > 0 ? s.spent / s.bought : 0);

/* ── Gates ── */
export interface Gate {
  id: string;
  side: "buy" | "sell";
  px: number;
  usd: number;
  status: "open" | "filling" | "filled" | "failed" | "cancelled";
  placedAt: number;
  /** price when placed, to know which way it is crossed */
  fromPx: number;
  filledPx?: number;
  tx?: string;
  error?: string;
}

/** A gate must sit on the right side of the price: buy below, sell above, at least this far away. */
export const GATE_MIN_GAP = 0.001;
export const GATE_MAX_GAP = 0.1;

export function gateError(side: "buy" | "sell", px: number, mid: number): string | null {
  if (!(px > 0) || !(mid > 0)) return "No price yet.";
  const gap = (px - mid) / mid;
  if (side === "buy" && gap > -GATE_MIN_GAP) return "A buy gate goes below the price.";
  if (side === "sell" && gap < GATE_MIN_GAP) return "A sell gate goes above the price.";
  if (Math.abs(gap) > GATE_MAX_GAP) return "That gate is more than 10% away: it would almost never fill in a ride.";
  return null;
}

/** Has the price reached the gate since it was placed? `prev` and `mid` are the last two prices. */
export function gateHit(g: Gate, prev: number, mid: number): boolean {
  if (g.status !== "open") return false;
  if (g.side === "buy") return mid <= g.px || (prev > g.px && mid <= g.px);
  return mid >= g.px || (prev < g.px && mid >= g.px);
}

/** The road's scale: the visible road is `roadMeters` wide and spans `windowPct` of price either side of the car. */
export const ROAD = { roadMeters: 12, windowPct: 0.02 };

/** Distance to a gate, in price and in road meters. */
export function gateDistance(gpx: number, mid: number): { usd: number; pct: number; meters: number } {
  const usd = gpx - mid;
  const pct = mid > 0 ? usd / mid : 0;
  const meters = (Math.abs(pct) / ROAD.windowPct) * (ROAD.roadMeters / 2);
  return { usd, pct, meters };
}

/** The first open gate the price reached, the buy gates checked first when both are crossed. */
export function nextHit(gates: Gate[], prev: number, mid: number): Gate | null {
  const hit = gates.filter((g) => gateHit(g, prev, mid));
  if (!hit.length) return null;
  return hit.sort((a, b) => (a.side === b.side ? a.placedAt - b.placedAt : a.side === "buy" ? -1 : 1))[0];
}

/* ── Convoy (preview) ── */
export interface ConvoyOrder {
  rider: string;
  side: "buy" | "sell";
  usd: number;
  at: number;
}

/**
 * One batch window: pair opposite orders that arrived within `windowMs` of
 * the first, largest first. Returns what would trade rider to rider, and
 * what would still go to the pool. Pure arithmetic; nothing settles.
 */
export function convoyMatch(orders: ConvoyOrder[], windowMs = 8000): { netted: number; toPool: number; pairs: { buy: string; sell: string; usd: number }[] } {
  if (!orders.length) return { netted: 0, toPool: 0, pairs: [] };
  const t0 = Math.min(...orders.map((o) => o.at));
  const inWin = orders.filter((o) => o.at - t0 <= windowMs);
  const buys = inWin.filter((o) => o.side === "buy").map((o) => ({ ...o })).sort((a, b) => b.usd - a.usd);
  const sells = inWin.filter((o) => o.side === "sell").map((o) => ({ ...o })).sort((a, b) => b.usd - a.usd);
  const pairs: { buy: string; sell: string; usd: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < buys.length && j < sells.length) {
    const q = Math.min(buys[i].usd, sells[j].usd);
    if (q > 0) pairs.push({ buy: buys[i].rider, sell: sells[j].rider, usd: round6(q) });
    buys[i].usd -= q;
    sells[j].usd -= q;
    if (buys[i].usd <= 1e-9) i++;
    if (sells[j].usd <= 1e-9) j++;
  }
  const netted = round6(pairs.reduce((a, p) => a + p.usd, 0));
  const total = inWin.reduce((a, o) => a + o.usd, 0);
  return { netted, toPool: round6(total - 2 * netted), pairs };
}

/** What a matched dollar would save each side: LI.FI's fee and the pool's fee, not the network fee (each rider still sends one transaction). */
export const convoySaving = (usd: number, poolFee = 0.00016, routerFee = 0.0025) => usd * (poolFee + routerFee);

function round6(n: number) {
  return Math.round(n * 1e6) / 1e6;
}
