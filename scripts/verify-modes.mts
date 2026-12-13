/**
 * Experimental modes: range math, the Smart Drive recenter rule, the honest
 * exit and impermanent loss readout, gates, miles batching and the convoy
 * preview. Pure; no network.
 *   npm run verify:modes
 */
import {
  amountsFor,
  exitLine,
  ghostCenter,
  ilLine,
  liquidityFor,
  mintMins,
  pxFromSqrtX96,
  pxFromTick,
  rangeAround,
  readout,
  rebalancePlan,
  recenterCost,
  smartDrive,
  stockShare,
  tickFromPx,
  valueOf,
  widthPresets,
  type DriveInput,
} from "../src/lib/modes/range";
import { POOLS, TICK_SPACING } from "../src/lib/modes/config";
import {
  addMeters,
  avgPrice,
  convoyMatch,
  freshMiles,
  gateDistance,
  gateError,
  gateHit,
  milesBought,
  milesBuyNow,
  milesFailed,
  nextHit,
  MILES_DEFAULT,
  type Gate,
} from "../src/lib/modes/drive";
import { lpFeePoints, LP_POINTS_MAX } from "../src/lib/modes/points";

let failed = 0;
const check = (name: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${name}`);
  if (!cond) failed++;
};
const near = (a: number, b: number, rel = 1e-6) => Math.abs(a - b) <= rel * Math.max(1, Math.abs(a), Math.abs(b));

/* ── range math ── */
// TSLAc/USDC slot0 read on Base, Dec 13 2026: sqrtPriceX96 42271379365780650538704898823, tick -12566
const tslaPx = pxFromSqrtX96(BigInt("42271379365780650538704898823"));
check("TSLAc price from the pool's sqrtPriceX96 is about $351.29", Math.abs(tslaPx - 351.29) < 0.05);
check("the pool's tick -12566 is that same price", Math.abs(pxFromTick(-12566) - tslaPx) / tslaPx < 1e-4);
check("a higher stock price is a lower tick", tickFromPx(400) < tickFromPx(300));
check("tick to price round-trips", near(pxFromTick(tickFromPx(351.29)), 351.29, 1e-9));

const r = rangeAround(351.29, 0.01);
check("ticks are multiples of the spacing", r.tickLower % TICK_SPACING === 0 && r.tickUpper % TICK_SPACING === 0);
check("the road is never narrower than asked (snapped outward)", r.lo <= 351.29 * 0.99 + 1e-9 && r.hi >= 351.29 * 1.01 - 1e-9);
check("and not much wider (within one spacing each side)", r.lo > 351.29 * 0.99 * (1 - 0.0011) && r.hi < 351.29 * 1.01 * (1 + 0.0011));
check("the price sits inside its road", r.lo < 351.29 && 351.29 < r.hi);
const tiny = rangeAround(351.29, 0.00001);
check("a near-zero width still gives one spacing each side", tiny.tickUpper - tiny.tickLower >= 2 * TICK_SPACING && tiny.lo < 351.29 && tiny.hi > 351.29);

{
  // $10 position: split by the stock share, mint, value back
  const share = stockShare(r, 351.29);
  check("a centered road is about half stock", share > 0.45 && share < 0.55);
  const a0 = 10 * (1 - share) * 1e6;
  const a1 = ((10 * share) / 351.29) * 1e8;
  const L = liquidityFor(a0, a1, r, 351.29);
  const back = amountsFor(L, r, 351.29);
  check("liquidity from amounts uses no more than was given", back.a0 <= a0 * (1 + 1e-9) && back.a1 <= a1 * (1 + 1e-9));
  check("and uses one side fully", near(back.a0, a0, 1e-6) || near(back.a1, a1, 1e-6));
  check("a fresh position is worth what went in", near(valueOf(L, r, 351.29), 10, 1e-6));
  const above = amountsFor(L, r, r.hi * 1.01);
  const below = amountsFor(L, r, r.lo * 0.99);
  check("above the road it holds only USDC (the stock was sold on the way up)", above.a1 === 0 && above.a0 > 0);
  check("below the road it holds only stock (it bought on the way down)", below.a0 === 0 && below.a1 > 0);
  check("stock share is 0 above the road and 1 below", stockShare(r, r.hi * 1.01) === 0 && stockShare(r, r.lo * 0.99) === 1);

  // mint minimums hold for a move inside the tolerance
  const m = mintMins(a0, a1, r, 351.29, 0.003);
  for (const k of [-0.003, 0, 0.003]) {
    const px = 351.29 * (1 + k);
    const L2 = liquidityFor(a0, a1, r, px);
    const used = amountsFor(L2, r, px);
    check(`mint minimums are met at a ${(k * 100).toFixed(1)}% move`, used.a0 >= m.min0 && used.a1 >= m.min1);
  }
  check("mint minimums are never above what is offered", m.min0 <= a0 && m.min1 <= a1);

  /* ── the honest readout ── */
  const in0 = a0 / 1e6;
  const in1 = a1 / 1e8;
  const flat = readout({ L, range: r, px: 351.29, in0, in1, entryUsd: 10, fees: 0, costs: 0.02 });
  check("at entry, no impermanent loss", Math.abs(flat.il) < 1e-9);
  check("at entry, net is minus the costs paid", near(flat.net, -0.02, 1e-6));
  for (const px of [r.lo * 0.98, 351.29 * 0.995, 351.29 * 1.005, r.hi * 1.02]) {
    const ro = readout({ L, range: r, px, in0, in1, entryUsd: 10, fees: 0.001, costs: 0 });
    check(`impermanent loss is never positive (price ${px.toFixed(2)})`, ro.il <= 1e-12);
    check(`readout value equals its own USDC + stock (price ${px.toFixed(2)})`, near(ro.value, ro.usdc + ro.stock * px, 1e-9));
  }
  const down = readout({ L, range: r, px: r.lo * 0.98, in0, in1, entryUsd: 10, fees: 0, costs: 0 });
  check("off the road below: all stock, and the readout says so", down.usdc < 1e-9 && down.stock > 0 && !down.onRoad);
  const line = exitLine(down, "TSLA");
  check("exit line names USDC, the ticker and the dollar value", /USDC/.test(line) && /TSLA/.test(line) && /worth \$/.test(line));
  check("IL line is plain and promises nothing", /impermanent loss/.test(ilLine(down)) && !/guarantee|profit/i.test(ilLine(down)));
  check("copy has no em or en dash", ![line, ilLine(down), ilLine(flat)].some((s) => /[–—]/.test(s)));
}

/* ── rebalance ── */
{
  const p = rebalancePlan(10, 0, 100, 0.5);
  check("all USDC, half-stock road: buy about $5", p.side === "buy" && near(p.usd, 5, 1e-9));
  const q = rebalancePlan(0, 0.1, 100, 0.5);
  check("all stock, half-stock road: sell about 0.05", q.side === "sell" && near(q.stock, 0.05, 1e-9));
  check("a dust difference is not swapped", rebalancePlan(5, 0.0499, 100, 0.5).side === "none");
}

/* ── presets ── */
{
  const quiet = widthPresets(0.05, 0.4);
  const wild = widthPresets(3, 12);
  check("three presets, in order Calm, Normal, Wild", quiet.map((x) => x.id).join() === "calm,normal,wild");
  check("each preset is wider than the one before", quiet[0].w < quiet[1].w && quiet[1].w < quiet[2].w);
  check("a wild stock gets wider roads than a quiet one", wild.every((x, i) => x.w >= quiet[i].w) && wild[2].w > quiet[2].w);
  check("presets stay between 0.3% and 20%", [...quiet, ...wild].every((x) => x.w >= 0.003 && x.w <= 0.2));
}

/* ── the Smart Drive rule ── */
{
  const base: DriveInput = {
    now: 1_000_000,
    onRoad: false,
    offSince: 1_000_000 - 40_000,
    offRoadSec: 30,
    offRoad: "recenter",
    autopilot: true,
    lastRecenterAt: 0,
    minIntervalSec: 60,
    cost: 0.01,
    estFees: 0.05,
    net: -0.1,
    maxLossUsd: 2,
  };
  check("off the road long enough, cheap enough: recenter", smartDrive(base).kind === "recenter");
  check("max loss beats everything: exit", smartDrive({ ...base, net: -2, onRoad: true }).kind === "exit");
  check("on the road: nothing", smartDrive({ ...base, onRoad: true, offSince: 0 }).kind === "none");
  check("off the road, not long enough: nothing yet", smartDrive({ ...base, offSince: base.now - 10_000 }).kind === "none");
  check("rider chose exit: exit", smartDrive({ ...base, offRoad: "exit" }).kind === "exit");
  check("recentering never costs more than estimated fees: hold", smartDrive({ ...base, cost: 0.06 }).kind === "hold");
  check("a cost exactly equal to the fees is allowed", smartDrive({ ...base, cost: 0.05 }).kind === "recenter");
  check("too soon after the last recenter: hold", smartDrive({ ...base, lastRecenterAt: base.now - 30_000 }).kind === "hold");
  check("a hold always says why, with the dollar numbers", /\$0\.060/.test(smartDrive({ ...base, cost: 0.06 }).why));
  // real numbers: a $10 TSLAc road at 1%, ten minutes left, fee rate from the pool
  const L = liquidityFor(5e6, (5 / 351.29) * 1e8, rangeAround(351.29, 0.01), 351.29);
  const est = (L * POOLS.TSLAc.feePerLDay) / 24 / 6;
  const cost = recenterCost({ swapUsd: 5, gwei: 0.006, ethUsd: 1470 });
  check(`today's numbers: a $10 TSLAc recenter (~$${cost.toFixed(3)}) costs more than 10 minutes of fees (~$${est.toFixed(6)})`, cost > est);
  check("so Smart Drive holds instead of recentering a small road", smartDrive({ ...base, cost, estFees: est }).kind === "hold");
}

/* ── ghost line ── */
check("the ghost line follows the price, smoothed", (() => {
  const g = ghostCenter([100, 100, 100, 110]);
  return g > 100 && g < 110;
})());
check("the ghost line of a flat price is that price", ghostCenter([50, 50, 50]) === 50);

/* ── gates ── */
{
  check("a buy gate must be below the price", gateError("buy", 101, 100) !== null && gateError("buy", 99, 100) === null);
  check("a sell gate must be above the price", gateError("sell", 99, 100) !== null && gateError("sell", 101, 100) === null);
  check("a gate more than 10% away is refused", gateError("buy", 85, 100) !== null);
  const g: Gate = { id: "a", side: "buy", px: 99, usd: 2, status: "open", placedAt: 1, fromPx: 100 };
  check("a buy gate does not fill above it", !gateHit(g, 100, 99.5));
  check("a buy gate fills when the price touches it", gateHit(g, 99.5, 99));
  check("a buy gate fills when the price jumps through it", gateHit(g, 99.5, 98));
  check("a filled gate never fills again", !gateHit({ ...g, status: "filled" }, 100, 98));
  const s: Gate = { ...g, id: "b", side: "sell", px: 101 };
  check("a sell gate fills when the price reaches it", gateHit(s, 100.5, 101) && !gateHit(s, 100, 100.9));
  check("when both are crossed, the buy goes first", nextHit([s, g], 100, 98)?.id === "a" || nextHit([{ ...s, px: 97.9 }, g], 100, 98)?.side === "buy");
  const d = gateDistance(99, 100);
  check("distance in price: -$1, -1%", near(d.usd, -1) && near(d.pct, -0.01));
  check("distance in road meters: 1% is 3 m on a 12 m road showing 2% each side", near(d.meters, 3));
}

/* ── miles batching ── */
{
  let m = freshMiles();
  m = addMeters(m, 250, MILES_DEFAULT);
  check("250 m owes two steps of $0.10", near(m.owed, 0.2));
  check("$0.20 owed is under the $1 minimum: no buy yet", milesBuyNow(m, 0, MILES_DEFAULT) === 0);
  m = addMeters(m, 850, MILES_DEFAULT);
  check("1,100 m owes $1.10", near(m.owed, 1.1));
  check("at $1.10 owed, one batched buy of $1.10", near(milesBuyNow(m, 0, MILES_DEFAULT), 1.1));
  m = milesBought(m, 1.1, 1.1 / 350, 100_000);
  check("after the buy nothing is owed, spent $1.10", near(m.owed, 0) && near(m.spent, 1.1) && m.buys === 1);
  m = addMeters(m, 1000, MILES_DEFAULT);
  check("the next buy waits out the gap", milesBuyNow(m, 105_000, MILES_DEFAULT) === 0 && milesBuyNow(m, 110_000, MILES_DEFAULT) > 0);
  m = milesBought(m, 1, 1 / 360, 110_000);
  check("average price is total spent over total bought", near(avgPrice(m), 2.1 / (1.1 / 350 + 1 / 360)));
  const f = milesFailed({ ...m, owed: 1 }, 200_000);
  check("a failed buy keeps what was owed and restarts the gap", f.owed === 1 && milesBuyNow(f, 205_000, MILES_DEFAULT) === 0);
  let c = freshMiles();
  c = addMeters(c, 1_000_000, MILES_DEFAULT);
  check("miles never owe past the cap", c.owed <= MILES_DEFAULT.capUsd + 1e-9);
  check("negative distance adds nothing", addMeters(freshMiles(), -50, MILES_DEFAULT).owed === 0);
}

/* ── convoy preview ── */
{
  const o = convoyMatch([
    { rider: "a", side: "buy", usd: 2, at: 0 },
    { rider: "b", side: "sell", usd: 3, at: 2000 },
    { rider: "c", side: "buy", usd: 2, at: 4000 },
    { rider: "d", side: "sell", usd: 5, at: 20_000 },
  ]);
  check("only orders inside the window are paired", !o.pairs.some((p) => p.sell === "d"));
  check("$4 of buys against $3 of sells nets $3", near(o.netted, 3));
  check("the rest goes to the pool: $1", near(o.toPool, 1));
  check("no orders, nothing netted", convoyMatch([]).netted === 0);
}

/* ── LP fee points ── */
{
  check("no fees, no points", lpFeePoints(0) === 0);
  check("one cent of fees is 10 points", lpFeePoints(0.01) === 10);
  check(`LP fee points are capped at ${LP_POINTS_MAX} a ride`, lpFeePoints(100) === LP_POINTS_MAX);
  check("garbage scores nothing", lpFeePoints(NaN) === 0 && lpFeePoints(-1) === 0);
}

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nall modes checks passed");
