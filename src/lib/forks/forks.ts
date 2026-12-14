/**
 * FORKS · the pure rules of a fork ride, tested in verify:forks.
 *
 * The drive is the game: the road's slope follows the live price and the
 * rider dodges, collects and chains speed for a score. Real money moves ONLY
 * at a fork: a visible split in the road with a sign on each branch. The
 * rider steers into a branch to choose. Ignoring a fork, or riding on
 * autopilot, takes the branch marked "default", which is always the one
 * where no money moves, except two forks the rider already asked for: a
 * gate they set before the ride, and a fee lane that left its range (both of
 * its branches move money, so the default is the one Smart Drive marks).
 *
 *   opening  every ride: Buy $X / Open a fee lane with $Y / Just drive
 *   dip      the price fell from its recent high by the dip threshold:
 *            Buy $1 more / Keep driving                     (was Miles)
 *   profit   what the ride holds is worth more than it cost, after the
 *            costs of selling: Take profit / Let it ride
 *   gate     the price reached a price the rider set before the ride:
 *            Buy (or Sell) at the gate / Skip it            (was Gates)
 *   lane     the fee lane's price left its range: Move my lane (cost) /
 *            Exit with fees. Smart Drive marks the branch that earns more
 *            than it costs (range.ts smartDrive and recenterCost).
 *                                                          (was Range Rider)
 *   finish   at the end: Collect fees / Keep lane open, then Keep holding /
 *            Sell. The default never sells.
 *
 * Frequency: a dip or profit fork needs a move of about one minute's worth
 * of the stock's own measured volatility, at least FORK_GAP_SEC after the
 * last fork, never in the last FINAL_QUIET_SEC, and at most MAX_REAL_FORKS
 * a ride. Tuned in verify:forks so a 3 minute ride at US market hours
 * volatility usually meets one or two real forks beyond the opening one.
 */
import { COSTS, gasUsd } from "@/lib/modes/config";
import { recenterCost, smartDrive } from "@/lib/modes/range";

export type ForkKind = "opening" | "dip" | "profit" | "gate" | "lane" | "finish-lane" | "finish-hold";

export type ForkAction =
  | { k: "buy"; usd: number }
  | { k: "sell" }
  | { k: "openLane"; usd: number }
  | { k: "moveLane" }
  | { k: "exitLane" }
  | { k: "keepLane" }
  | { k: "none" };

export interface Branch {
  /** big words on the sign */
  label: string;
  /** the stakes in plain words, with real numbers */
  stakes: string;
  action: ForkAction;
  /** taken when the rider ignores the fork or rides on autopilot */
  safe: boolean;
  /** Smart Drive glows here */
  smart: boolean;
}

export interface Fork {
  id: string;
  kind: ForkKind;
  /** the cue over the road */
  title: string;
  /** left to right: two or three branches */
  branches: Branch[];
  /** Smart Drive's reason, one plain sentence */
  why: string;
  createdAt: number;
  /** what the rider chose (branch index), and how */
  chosen?: number;
  how?: "steered" | "default" | "autopilot";
  result?: string;
}

/* ── tuning ── */
/** seconds between one fork's choice and the next fork's cue */
export const FORK_GAP_SEC = 30;
/** no new real fork this close to the end of the ride */
export const FINAL_QUIET_SEC = 25;
/** real forks a ride, beyond the opening one (gate and lane forks always come; they count too) */
export const MAX_REAL_FORKS = 4;
/** the dip threshold is this many minutes of the stock's measured volatility */
export const DIP_SIGMA_MINUTES = 1.0;
/** dip threshold floor and ceiling, as a fraction of the price */
export const DIP_MIN = 0.0008;
export const DIP_MAX = 0.01;
/** a fork the car never reached (hidden tab) takes its default after this long, ms */
export const gameFallbackMs = 40_000;
/** a fee lane off its range this long becomes a fork, seconds */
export const LANE_OFF_SEC = 6;
/** profit fork: the gain after selling costs must reach this, dollars, and this share of what it cost */
export const PROFIT_MIN_USD = 0.01;
export const PROFIT_MIN_SHARE = 0.001;
/** measured volatility under this, per minute, with the US market closed or not, reads as a quiet market */
export const QUIET_SIGMA_MIN = 0.00015;

/** The dip threshold from the stock's volatility per minute (a fraction, 0.001 = 0.1%). */
export const dipThreshold = (sigmaMin: number) => Math.min(DIP_MAX, Math.max(DIP_MIN, DIP_SIGMA_MINUTES * sigmaMin));

/**
 * Volatility per minute from the ride's price samples (taken every `stepSec`
 * seconds), or the prior when there are too few samples. The prior comes
 * from the pool's 1 hour move.
 */
export function sigmaPerMin(series: number[], stepSec: number, prior: number): number {
  const r: number[] = [];
  for (let i = 1; i < series.length; i++) if (series[i - 1] > 0 && series[i] > 0) r.push(Math.log(series[i] / series[i - 1]));
  if (r.length < 10) return prior;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  const v = r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1);
  const measured = Math.sqrt(v) * Math.sqrt(60 / stepSec);
  // lean on the prior until the ride has a minute and a half of its own samples
  const w = Math.min(1, r.length / 30);
  return w * measured + (1 - w) * prior;
}

/** A prior from the pool's 1 hour and 24 hour moves, in percent. */
export function sigmaPrior(move1hPct: number, move24Pct: number): number {
  const fromHour = Math.abs(move1hPct) / 100 / Math.sqrt(60);
  const fromDay = Math.abs(move24Pct) / 100 / Math.sqrt(24 * 60);
  return Math.max(fromHour, fromDay, 0.0003);
}

/** US stock market hours, 9:30 to 16:00 New York time, Monday to Friday (holidays not counted). */
export function usMarketOpen(d: Date): boolean {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd = get("weekday");
  if (wd === "Sat" || wd === "Sun") return false;
  const mins = Number(get("hour")) * 60 + Number(get("minute"));
  return mins >= 9 * 60 + 30 && mins < 16 * 60;
}

/** Quiet: the US market is closed, or the ride measured almost no movement. */
export const isQuiet = (marketOpen: boolean, sigmaMin: number, samples: number) => !marketOpen || (samples >= 20 && sigmaMin < QUIET_SIGMA_MIN);

/* ── money words ── */
/** "$0.38", "$0.004", "-$0.01": two decimals, three under ten cents */
export function money(n: number, sign = false): string {
  const a = Math.abs(n);
  if (a > 0 && a < 0.0005) return `${n < 0 ? "-" : sign ? "+" : ""}under $0.001`;
  // whole dollars read as "$2"; cents as "$0.38"; under ten cents to a tenth of a cent
  const s = a >= 1 && Math.abs(a - Math.round(a)) < 0.005 ? String(Math.round(a)) : a >= 0.1 || a === 0 ? a.toFixed(2) : a.toFixed(3);
  return `${n < 0 ? "-" : sign ? "+" : ""}$${s}`;
}

/** What one swap costs: LI.FI's fee on its size plus the network fee. */
export const swapCost = (usd: number, gwei: number, ethUsd: number) => usd * COSTS.lifiFee + gasUsd(COSTS.swapGas + COSTS.opGas, gwei, ethUsd);

/** What selling everything held would bring, net of the sale's costs, against what it cost. */
export function sellNet(p: { held: number; px: number; costBasis: number; gwei: number; ethUsd: number }): number {
  const gross = p.held * p.px;
  return gross - swapCost(gross, p.gwei, p.ethUsd) - p.costBasis;
}

/* ── the trigger ── */
export interface ForkCtx {
  now: number;
  startedAt: number;
  endsAt: number;
  px: number;
  /** highest price since the last fork (the dip is measured from here) */
  hi: number;
  sigmaMin: number;
  /** when the last fork was chosen (or cued, while one is open), ms */
  lastForkAt: number;
  /** real forks so far, beyond the opening one */
  forks: number;
  /** a fork is on the road now */
  open: boolean;
  /** stock this ride holds, whole tokens, and what it cost */
  held: number;
  costBasis: number;
  /** dollars the ride may still spend on buys */
  cashLeft: number;
  dipUsd: number;
  gwei: number;
  ethUsd: number;
  lane: { open: boolean; onRoad: boolean; offSince: number } | null;
  gate: { side: "buy" | "sell"; px: number; done: boolean } | null;
  /** the previous price sample, to see a gate crossed between two samples */
  prevPx: number;
}

/** The fork to cue now, or null. The order: gate, lane, profit, dip. */
export function nextForkKind(c: ForkCtx): Exclude<ForkKind, "opening" | "finish-lane" | "finish-hold"> | null {
  if (c.open || !(c.px > 0)) return null;
  const left = (c.endsAt - c.now) / 1000;
  if (left < FINAL_QUIET_SEC) return null;
  const since = (c.now - c.lastForkAt) / 1000;
  // the rider's own gate and a lane off its range come whenever the gap allows, even past the cap
  if (c.gate && !c.gate.done && since >= 8) {
    const g = c.gate;
    const crossed = g.side === "buy" ? c.px <= g.px || (c.prevPx > g.px && c.px <= g.px) : c.px >= g.px || (c.prevPx < g.px && c.px >= g.px);
    const canAct = g.side === "buy" ? c.cashLeft >= c.dipUsd : c.held > 0;
    if (crossed && canAct) return "gate";
  }
  if (c.lane?.open && !c.lane.onRoad && c.lane.offSince && (c.now - c.lane.offSince) / 1000 >= LANE_OFF_SEC && since >= 8) return "lane";
  if (since < FORK_GAP_SEC || c.forks >= MAX_REAL_FORKS) return null;
  if (c.held > 0 && c.costBasis > 0) {
    const net = sellNet({ held: c.held, px: c.px, costBasis: c.costBasis, gwei: c.gwei, ethUsd: c.ethUsd });
    if (net >= Math.max(PROFIT_MIN_USD, PROFIT_MIN_SHARE * c.costBasis)) return "profit";
  }
  if (c.hi > 0 && c.cashLeft >= c.dipUsd && (c.hi - c.px) / c.hi >= dipThreshold(c.sigmaMin)) return "dip";
  return null;
}

/* ── building the signs ── */
export interface SignCtx {
  ticker: string;
  px: number;
  held: number;
  costBasis: number;
  gwei: number;
  ethUsd: number;
  marketQuiet: boolean;
}

let seq = 0;
const fid = (k: string) => `${k}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

/** Exactly one safe branch and one Smart Drive branch on every fork. */
function seal(f: Omit<Fork, "id" | "createdAt">, now: number): Fork {
  return { ...f, id: fid(f.kind), createdAt: now };
}

export function openingFork(c: SignCtx & { buyUsd: number; laneUsd: number | null; laneRange: { lo: number; hi: number } | null }, now = Date.now()): Fork {
  const buyCost = swapCost(c.buyUsd, c.gwei, c.ethUsd);
  const branches: Branch[] = [
    {
      label: `Buy ${money(c.buyUsd)} of ${c.ticker}`,
      stakes: `About ${(c.buyUsd / c.px).toPrecision(2)} ${c.ticker} at $${c.px.toFixed(2)}. Costs about ${money(buyCost)}.`,
      action: { k: "buy", usd: c.buyUsd },
      safe: false,
      smart: false,
    },
    { label: "Just drive", stakes: "No trade. Play for score only.", action: { k: "none" }, safe: true, smart: false },
  ];
  if (c.laneUsd && c.laneRange)
    branches.push({
      label: `Open a fee lane with ${money(c.laneUsd)}`,
      stakes: `Earns pool fees while ${c.ticker} stays $${c.laneRange.lo.toFixed(2)} to $${c.laneRange.hi.toFixed(2)}. Experimental.`,
      action: { k: "openLane", usd: c.laneUsd },
      safe: false,
      smart: false,
    });
  // Smart Drive: in a quiet market a trade pays its costs and has little to follow, so it marks Just drive; otherwise the buy
  const smartIdx = c.marketQuiet ? 1 : 0;
  branches[smartIdx].smart = true;
  const why = c.marketQuiet
    ? "The market is quiet: a trade pays its costs while the price barely moves. Smart Drive marks Just drive."
    : `${c.ticker} is moving. A small buy gives the forks ahead something to work with. Smart Drive marks the buy.`;
  // left to right: buy, just drive, fee lane
  return seal({ kind: "opening", title: "How do you ride?", branches, why }, now);
}

export function dipFork(c: SignCtx & { dipUsd: number; hi: number; avgPx: number }, now = Date.now()): Fork {
  const drop = (c.hi - c.px) / c.hi;
  const below = c.avgPx > 0 && c.px < c.avgPx;
  return seal(
    {
      kind: "dip",
      title: `${c.ticker} dipped ${(drop * 100).toFixed(2)}%`,
      branches: [
        {
          label: `Buy ${money(c.dipUsd)}${c.held > 0 ? " more" : ""}`,
          stakes: `At $${c.px.toFixed(2)}, ${money(c.hi - c.px)} under its recent high. Costs about ${money(swapCost(c.dipUsd, c.gwei, c.ethUsd))}.`,
          action: { k: "buy", usd: c.dipUsd },
          safe: false,
          smart: below,
        },
        { label: "Keep driving", stakes: "No trade.", action: { k: "none" }, safe: true, smart: !below },
      ],
      why: below
        ? `This price is under what you paid on average ($${c.avgPx.toFixed(2)}). Smart Drive marks the buy.`
        : c.avgPx > 0
          ? `This price is still above what you paid on average ($${c.avgPx.toFixed(2)}). Smart Drive marks Keep driving.`
          : "You hold none yet, and one dip says little on its own. Smart Drive marks Keep driving.",
    },
    now,
  );
}

export function profitFork(c: SignCtx, now = Date.now()): Fork {
  const net = sellNet(c);
  return seal(
    {
      kind: "profit",
      title: net > 0 ? `You are up ${money(net)} after costs` : `Your gain slipped to ${money(net, true)} after costs`,
      branches: [
        {
          label: "Take profit",
          stakes: `Sell now: ${money(net, true)} after costs.`,
          action: { k: "sell" },
          safe: false,
          smart: true,
        },
        { label: "Let it ride", stakes: `Keep ${c.held.toPrecision(3)} ${c.ticker}. It can rise or fall.`, action: { k: "none" }, safe: true, smart: false },
      ],
      why: "The gain is bigger than the cost of selling. Smart Drive marks Take profit.",
    },
    now,
  );
}

export function gateFork(c: SignCtx & { gate: { side: "buy" | "sell"; px: number; usd: number } }, now = Date.now()): Fork {
  const g = c.gate;
  const sell = g.side === "sell";
  const net = sell ? sellNet(c) : 0;
  return seal(
    {
      kind: "gate",
      title: `${c.ticker} reached your ${sell ? "sell" : "buy"} gate at $${g.px.toFixed(2)}`,
      branches: [
        sell
          ? { label: `Sell at $${c.px.toFixed(2)}`, stakes: `Your gate. Sell now: ${money(net, true)} after costs.`, action: { k: "sell" }, safe: true, smart: net > 0 }
          : { label: `Buy ${money(g.usd)} at $${c.px.toFixed(2)}`, stakes: `Your gate. Costs about ${money(swapCost(g.usd, c.gwei, c.ethUsd))}.`, action: { k: "buy", usd: g.usd }, safe: true, smart: true },
        { label: "Skip it", stakes: "No trade. The gate closes.", action: { k: "none" }, safe: false, smart: sell && net <= 0 },
      ],
      why:
        sell && net <= 0
          ? "Selling here would get back less than you paid, after costs. Smart Drive marks Skip it. You set this gate before the ride, so it is still the default."
          : "You set this gate before the ride, so it is the default here. Steer right to skip it.",
    },
    now,
  );
}

export interface LaneForkCtx extends SignCtx {
  /** the lane's value now and the swap a move needs, dollars */
  value: number;
  swapUsd: number;
  /** fees the moved lane is likely to earn before the ride ends, and fees it holds now */
  estFees: number;
  fees: number;
  lastMoveAt: number;
  minIntervalSec: number;
  now: number;
  free?: boolean;
}

/** The fee lane left its range. Both branches move money; the default is the one Smart Drive marks. */
export function laneFork(c: LaneForkCtx): Fork {
  const cost = c.free ? 0 : recenterCost({ swapUsd: c.swapUsd, gwei: c.gwei, ethUsd: c.ethUsd });
  const act = smartDrive({
    now: c.now,
    onRoad: false,
    offSince: c.now - 3_600_000,
    offRoadSec: 0,
    offRoad: "recenter",
    autopilot: true,
    lastRecenterAt: c.lastMoveAt,
    minIntervalSec: c.minIntervalSec,
    cost,
    estFees: c.estFees,
    net: 0,
    maxLossUsd: Number.POSITIVE_INFINITY,
  });
  const move = act.kind === "recenter";
  return seal(
    {
      kind: "lane",
      title: `${c.ticker} left your fee lane`,
      branches: [
        {
          label: `Move my lane (${money(cost)})`,
          stakes: `Recenter on $${c.px.toFixed(2)}. Likely fees before the ride ends: ${money(c.estFees)}.`,
          action: { k: "moveLane" },
          safe: move,
          smart: move,
        },
        {
          label: "Exit with fees",
          stakes: `Close it: about ${money(c.value)} back, plus ${money(c.fees)} in fees.`,
          action: { k: "exitLane" },
          safe: !move,
          smart: !move,
        },
      ],
      why: move
        ? `Moving costs about ${money(cost)} and likely earns ${money(c.estFees)} before the ride ends, so Smart Drive marks Move.`
        : cost > c.estFees
          ? `Moving costs about ${money(cost)}, more than the ${money(c.estFees)} it would likely earn, so Smart Drive marks Exit with fees.`
          : act.why.replace("Recentering", "Moving the lane").replace("Smart Drive holds.", "Smart Drive marks Exit with fees."),
    },
    c.now,
  );
}

export function finishLaneFork(c: SignCtx & { value: number; fees: number; onRoad: boolean }, now = Date.now()): Fork {
  return seal(
    {
      kind: "finish-lane",
      title: "Your fee lane",
      branches: [
        { label: "Collect fees", stakes: `Close it: about ${money(c.value)} back plus ${money(c.fees)} in fees, sent home.`, action: { k: "exitLane" }, safe: true, smart: !c.onRoad },
        {
          label: "Keep lane open",
          stakes: `It stays in your ride account and earns while ${c.ticker} is in range. Withdraw any time.`,
          action: { k: "keepLane" },
          safe: false,
          smart: c.onRoad,
        },
      ],
      why: c.onRoad ? "The price is in your lane, so it can keep earning. Smart Drive marks Keep lane open." : "The price is outside your lane, so it earns nothing now. Smart Drive marks Collect fees.",
    },
    now,
  );
}

export function finishHoldFork(c: SignCtx, now = Date.now()): Fork {
  const net = sellNet(c);
  return seal(
    {
      kind: "finish-hold",
      title: `Your ${c.ticker}`,
      branches: [
        { label: "Keep holding", stakes: `${c.held.toPrecision(3)} ${c.ticker}, worth about ${money(c.held * c.px)}, goes home. No sale.`, action: { k: "none" }, safe: true, smart: net <= 0 },
        { label: "Sell", stakes: `Sell now: ${money(net, true)} after costs.`, action: { k: "sell" }, safe: false, smart: net > 0 },
      ],
      why: net > 0 ? "Selling now nets more than it cost. Smart Drive marks Sell. The default keeps holding." : "Selling now would lock in less than it cost. Smart Drive marks Keep holding.",
    },
    now,
  );
}

/**
 * The branch a fork takes. `steer` is the branch the rider steered into, or
 * null when they did not (stayed between the branches, or the fork timed
 * out). Autopilot and an ignored fork take the safe branch.
 */
export function resolveFork(f: Fork, steer: number | null, autopilot: boolean): { index: number; how: "steered" | "default" | "autopilot" } {
  const safe = Math.max(0, f.branches.findIndex((b) => b.safe));
  if (autopilot) return { index: safe, how: "autopilot" };
  if (steer == null || steer < 0 || steer >= f.branches.length) return { index: safe, how: "default" };
  return { index: steer, how: "steered" };
}

/** Which branch a car at lateral position x (road units: the main road is -1..1) is in at the split. */
export function branchAt(x: number, n: number): number | null {
  if (n === 3) return x < -0.55 ? 0 : x > 0.55 ? 2 : 1;
  if (x < -0.35) return 0;
  if (x > 0.35) return 1;
  return null;
}

/* ── the game's score ── */
/** The game score to Cup ride points: the Cup's ride score part, capped at 150 like every ride. */
export const RIDE_POINTS_CAP = 150;
export const gamePoints = (score: number) => Math.max(0, Math.min(RIDE_POINTS_CAP, Math.floor(score / 150)));
/** Decision points: a few for every fork taken on Smart Drive's branch by steering, up to three forks. */
export const decisionBonus = (smartSteers: number) => Math.min(3, Math.max(0, smartSteers)) * 10;
