/**
 * Forks: when a fork comes, what its signs say, which branch is the
 * default, and how often a ride meets one. Pure; no network.
 *   npm run verify:forks
 */
import {
  branchAt,
  decisionBonus,
  dipFork,
  dipThreshold,
  finishHoldFork,
  finishLaneFork,
  gamePoints,
  gateFork,
  isQuiet,
  laneFork,
  money,
  nextForkKind,
  openingFork,
  profitFork,
  resolveFork,
  sellNet,
  sigmaPerMin,
  usMarketOpen,
  DIP_MAX,
  DIP_MIN,
  FINAL_QUIET_SEC,
  FORK_GAP_SEC,
  LANE_OFF_SEC,
  MAX_REAL_FORKS,
  RIDE_POINTS_CAP,
  type Fork,
  type ForkCtx,
  type SignCtx,
} from "../src/lib/forks/forks";

let failed = 0;
const check = (name: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${name}`);
  if (!cond) failed++;
};

const T0 = 1_000_000;
const base: ForkCtx = {
  now: T0 + 60_000,
  startedAt: T0,
  endsAt: T0 + 180_000,
  px: 100,
  hi: 100,
  sigmaMin: 0.001,
  lastForkAt: T0,
  forks: 0,
  open: false,
  held: 0,
  costBasis: 0,
  cashLeft: 8,
  dipUsd: 1,
  gwei: 0.006,
  ethUsd: 1470,
  lane: null,
  gate: null,
  prevPx: 100,
};

/* ── the dip threshold ── */
check("the dip threshold follows the stock's own volatility", dipThreshold(0.002) > dipThreshold(0.001));
check("and has a floor and a ceiling", dipThreshold(0) === DIP_MIN && dipThreshold(1) === DIP_MAX);

/* ── when a fork comes ── */
const dipAt = 100 * (1 - dipThreshold(0.001)) - 0.001;
check("a calm price: no fork", nextForkKind(base) === null);
check("a drop of one minute's movement from the high: a dip fork", nextForkKind({ ...base, px: dipAt }) === "dip");
check("a smaller drop: no fork", nextForkKind({ ...base, px: 100 * (1 - dipThreshold(0.001) / 2) }) === null);
check("no dip fork without cash for the buy", nextForkKind({ ...base, px: dipAt, cashLeft: 0.5 }) === null);
check("never while a fork is on the road", nextForkKind({ ...base, px: dipAt, open: true }) === null);
check(`never within ${FORK_GAP_SEC}s of the last fork`, nextForkKind({ ...base, px: dipAt, lastForkAt: base.now - (FORK_GAP_SEC - 1) * 1000 }) === null);
check(`never in the last ${FINAL_QUIET_SEC}s of the ride`, nextForkKind({ ...base, px: dipAt, now: base.endsAt - (FINAL_QUIET_SEC - 1) * 1000 }) === null);
check(`at most ${MAX_REAL_FORKS} real forks a ride`, nextForkKind({ ...base, px: dipAt, forks: MAX_REAL_FORKS }) === null);
check("no price: no fork", nextForkKind({ ...base, px: 0 }) === null);

{
  // $5 of stock bought at $100, now $101: 1% up, worth more than the costs of selling
  const held = 0.05;
  const up = { ...base, held, costBasis: 5, px: 101, hi: 101 };
  check("a gain after selling costs: a profit fork", nextForkKind(up) === "profit");
  check("profit comes before a dip", nextForkKind({ ...up, hi: 110 }) === "profit");
  check("a gain smaller than the costs of selling: no profit fork", nextForkKind({ ...up, px: 100.2, hi: 100.2 }) === null);
  check("sellNet counts LI.FI's fee and the network fee", sellNet({ held, px: 100, costBasis: 5, gwei: 0.006, ethUsd: 1470 }) < 0);
}

{
  const g = { ...base, gate: { side: "buy" as const, px: 99, done: false } };
  check("the price reached a buy gate: a gate fork", nextForkKind({ ...g, px: 98.9, prevPx: 99.5 }) === "gate");
  check("a gate comes even past the cap", nextForkKind({ ...g, px: 98.9, forks: MAX_REAL_FORKS }) === "gate");
  check("a gate waits only 8s after the last fork", nextForkKind({ ...g, px: 98.9, lastForkAt: base.now - 9000 }) === "gate" && nextForkKind({ ...g, px: 98.9, lastForkAt: base.now - 5000 }) === null);
  check("a used gate does not come again", nextForkKind({ ...g, px: 98.9, gate: { ...g.gate, done: true } }) !== "gate");
  check("a gate not reached: no gate fork", nextForkKind({ ...g, px: 99.5, hi: 99.5 }) === null);
  const sg = { ...base, gate: { side: "sell" as const, px: 101, done: false } };
  check("a sell gate with nothing held: no fork", nextForkKind({ ...sg, px: 101.2 }) === null);
  check("a sell gate with stock held: a gate fork", nextForkKind({ ...sg, px: 101.2, held: 0.01, costBasis: 1.2 }) === "gate");
}

{
  const lane = (offFor: number) => ({ ...base, lane: { open: true, onRoad: false, offSince: base.now - offFor * 1000 } });
  check(`a fee lane out of range for ${LANE_OFF_SEC}s: a lane fork`, nextForkKind(lane(LANE_OFF_SEC)) === "lane");
  check("out of range for less: not yet", nextForkKind(lane(LANE_OFF_SEC - 2)) === null);
  check("in range: no lane fork", nextForkKind({ ...base, lane: { open: true, onRoad: true, offSince: 0 } }) === null);
}

/* ── signs and defaults ── */
const sc: SignCtx = { ticker: "TSLA", px: 351.29, held: 0, costBasis: 0, gwei: 0.006, ethUsd: 1470, marketQuiet: false };
const opening = openingFork({ ...sc, buyUsd: 2, laneUsd: 5, laneRange: { lo: 349.5, hi: 353.1 } });
const openingNoLane = openingFork({ ...sc, buyUsd: 2, laneUsd: null, laneRange: null });
const quietOpening = openingFork({ ...sc, marketQuiet: true, buyUsd: 2, laneUsd: 5, laneRange: { lo: 349.5, hi: 353.1 } });
const heldCtx = { ...sc, held: 0.01, costBasis: 3.6 };
const forks: Fork[] = [
  opening,
  openingNoLane,
  quietOpening,
  dipFork({ ...sc, dipUsd: 1, hi: 352, avgPx: 0 }),
  dipFork({ ...heldCtx, dipUsd: 1, hi: 352, avgPx: 355 }),
  profitFork({ ...heldCtx, px: 380 }),
  gateFork({ ...heldCtx, gate: { side: "sell", px: 351, usd: 1 } }),
  gateFork({ ...sc, gate: { side: "buy", px: 351.5, usd: 1 } }),
  laneFork({ ...sc, value: 5, swapUsd: 2.5, estFees: 0.0001, fees: 0.00002, lastMoveAt: 0, minIntervalSec: 60, now: T0 }),
  laneFork({ ...sc, value: 5, swapUsd: 2.5, estFees: 0.0001, fees: 0.00002, lastMoveAt: 0, minIntervalSec: 60, now: T0, free: true }),
  finishLaneFork({ ...sc, value: 5, fees: 0.0001, onRoad: true }),
  finishLaneFork({ ...sc, value: 5, fees: 0.0001, onRoad: false }),
  finishHoldFork({ ...heldCtx, px: 300 }),
  finishHoldFork({ ...heldCtx, px: 400 }),
];
check("every fork has exactly one default branch", forks.every((f) => f.branches.filter((b) => b.safe).length === 1));
check("every fork has exactly one Smart Drive branch", forks.every((f) => f.branches.filter((b) => b.smart).length === 1));
check("every fork has two or three branches", forks.every((f) => f.branches.length === 2 || f.branches.length === 3));
const noMove = (f: Fork) => f.branches.find((b) => b.safe)!.action.k;
for (const f of forks.filter((f) => ["opening", "dip", "profit", "finish-hold"].includes(f.kind)))
  check(`${f.kind}: the default moves no money`, noMove(f) === "none");
check("finish: the default never sells (Keep holding), even when selling would gain", noMove(forks[12]) === "none" && noMove(forks[13]) === "none");
check("finish: Smart Drive marks Sell only when it nets more than it cost", forks[13].branches[1].smart && !forks[12].branches[1].smart);
check("finish lane: the default collects (closes and sends home), never sells", noMove(forks[10]) === "exitLane" && noMove(forks[11]) === "exitLane");
check("the opening fork: buy left, just drive in the middle, fee lane right", opening.branches.map((b) => b.action.k).join() === "buy,none,openLane");
check("without a fee lane the opening fork has two branches", openingNoLane.branches.length === 2);
check("a quiet market: Smart Drive marks Just drive", quietOpening.branches[1].smart && !quietOpening.branches[0].smart);
check("dip: Smart Drive marks the buy only under the average price paid", !forks[3].branches[0].smart && forks[4].branches[0].smart);
check("a gate's default is the gate the rider set", noMove(forks[6]) === "sell" && noMove(forks[7]) === "buy");
check("a sell gate at a loss: Smart Drive marks Skip it, and says so", forks[6].branches[1].smart && /less than you paid/.test(forks[6].why));
check("lane: a move that costs more than it earns: Exit is Smart Drive's pick and the default", forks[8].branches[1].smart && forks[8].branches[1].safe);
check("lane: a move that pays for itself: Move is Smart Drive's pick and the default", forks[9].branches[0].smart && forks[9].branches[0].safe);
check("lane: the move's sign shows its cost", /\(\$0\.0\d\d\)/.test(forks[8].branches[0].label));
check("profit: the sign states the gain after costs", /Sell now: \+\$\d/.test(forks[5].branches[0].stakes));
check("the opening buy states its size, price and cost", /Buy \$2 of TSLA/.test(opening.branches[0].label) && /\$351\.29/.test(opening.branches[0].stakes) && /Costs about/.test(opening.branches[0].stakes));

const text = forks.flatMap((f) => [f.title, f.why, ...f.branches.flatMap((b) => [b.label, b.stakes])]).join("\n");
check("no em or en dashes in any sign", !/[–—]/.test(text));
check("no emoji in any sign", !/\p{Extended_Pictographic}/u.test(text));
check("no earnings promises in any sign", !/guarantee|risk-free|will earn|sure win/i.test(text));

/* ── choosing ── */
check("autopilot takes the default", resolveFork(forks[4], 0, true).index === 1 && resolveFork(forks[4], 0, true).how === "autopilot");
check("no steering takes the default", resolveFork(forks[4], null, false).index === 1 && resolveFork(forks[4], null, false).how === "default");
check("steering takes the branch steered into", resolveFork(forks[4], 0, false).index === 0 && resolveFork(forks[4], 0, false).how === "steered");
check("a branch that does not exist takes the default", resolveFork(forks[4], 5, false).index === 1);
check("a three-way fork: left, middle, right by position", branchAt(-1, 3) === 0 && branchAt(0, 3) === 1 && branchAt(1, 3) === 2);
check("a two-way fork: between the branches is no choice", branchAt(0, 2) === null && branchAt(-0.9, 2) === 0 && branchAt(0.9, 2) === 1);

/* ── money words ── */
check("money: whole dollars", money(2) === "$2" && money(10) === "$10");
check("money: cents", money(0.38, true) === "+$0.38" && money(-0.014) === "-$0.014");
check("money: less than a tenth of a cent says so", money(0.0001) === "under $0.001");

/* ── market ── */
check("US market open on a Monday at 10:00 New York", usMarketOpen(new Date("2026-12-14T15:00:00Z")));
check("closed on a Saturday", !usMarketOpen(new Date("2026-12-12T15:00:00Z")));
check("closed at 17:00 New York", !usMarketOpen(new Date("2026-12-14T22:00:00Z")));
check("a closed market reads as quiet", isQuiet(false, 0.01, 100));
check("an open market that barely moves reads as quiet", isQuiet(true, 0.00005, 30) && !isQuiet(true, 0.001, 30));
check("volatility leans on the prior until the ride has samples", sigmaPerMin([100, 100.1], 3, 0.0007) === 0.0007);

/* ── score ── */
check("the drive's score maps to ride points, capped like every ride", gamePoints(15000) === 100 && gamePoints(1e9) === RIDE_POINTS_CAP && gamePoints(-5) === 0);
check("decision points for steering into Smart Drive's branch, up to three forks", decisionBonus(1) === 10 && decisionBonus(9) === 30);

/* ── frequency: a 3 minute ride at US market hours ── */
{
  // TSLA-like daily volatility, 3% over a 6.5 hour session, a price every 3 s
  const runs = 3000;
  const counts = [0, 0, 0, 0];
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);
  const gauss = () => {
    let u = 0;
    for (let i = 0; i < 12; i++) u += rnd();
    return u - 6;
  };
  const step = 0.03 / Math.sqrt((6.5 * 3600) / 3);
  const prior = 0.03 / Math.sqrt(6.5 * 60);
  for (let r = 0; r < runs; r++) {
    let px = 350;
    let hi = px;
    let prev = px;
    const series = [px];
    let held = 2 / 350;
    let costBasis = 2;
    let cash = 8;
    let last = 10_000;
    let n = 0;
    for (let t = 3000; t <= 180_000; t += 3000) {
      prev = px;
      px *= Math.exp(step * gauss());
      series.push(px);
      hi = Math.max(hi, px);
      const k = nextForkKind({ ...base, now: t, startedAt: 0, endsAt: 180_000, px, hi, sigmaMin: sigmaPerMin(series, 3, prior), lastForkAt: last, forks: n, held, costBasis, cashLeft: cash, prevPx: prev });
      if (!k) continue;
      n++;
      // the car reaches the split about 7 s later
      last = t + 7000;
      hi = px;
      if (k === "dip" && rnd() < 0.5) {
        held += 1 / px;
        costBasis += 1;
        cash -= 1;
      }
      if (k === "profit" && rnd() < 0.5) {
        held = 0;
        costBasis = 0;
      }
    }
    counts[Math.min(3, n)]++;
  }
  const share = (k: number) => counts[k] / runs;
  const oneOrTwo = share(1) + share(2);
  console.log(`  real forks a ride: 0 ${(100 * share(0)).toFixed(0)}%, 1 ${(100 * share(1)).toFixed(0)}%, 2 ${(100 * share(2)).toFixed(0)}%, 3+ ${(100 * share(3)).toFixed(0)}%`);
  check("most 3 minute rides at market hours meet one or two real forks beyond the opening", oneOrTwo >= 0.7);
  check("few rides meet three or more", share(3) <= 0.15);
}

console.log(failed ? `\n${failed} check(s) failed` : "\nall fork checks pass");
process.exit(failed ? 1 : 0);
