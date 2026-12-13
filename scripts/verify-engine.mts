/**
 * Safety-rail checks for the ride engine, on scripted price paths.
 *   npm run verify:engine
 */
import { RideEngine, PaperExecutor, DEFAULT_RAILS, RAIL_LIMITS, clampRails, freshState } from "../src/lib/ride/engine";
import { whyNot } from "../src/lib/ride/why";
import { positionView, rideEvents, tradeLine, rideMood, coachNext, freshCoach, timeline, endLine, money } from "../src/lib/ride/feedback";

let failed = 0;
const check = (name: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${name}`);
  if (!cond) failed++;
};
const rails = { ...DEFAULT_RAILS, throttleMs: 0 };

async function run(path: number[], targets: Record<number, -1 | 0 | 1>, r = rails) {
  const e = new RideEngine(new PaperExecutor(0), r);
  e.start();
  for (let i = 0; i < path.length; i++) {
    if (targets[i] !== undefined) e.setTarget(targets[i]);
    await e.tick(path[i]);
    // throttle is wall-clock; step past it
    (e as unknown as { lastOrderAt: number }).lastOrderAt = 0;
  }
  return e;
}

{
  const e = await run([100, 100, 101, 102], { 0: 1 });
  check("long opens on target and tracks P&L", e.state.band === 1 && e.state.size > 0);
  await e.end(102);
  check("the timer or Exit never sells by itself: the ride ends holding, and asks", e.state.size > 0 && e.state.heldAtEnd && e.state.status === "ended" && e.state.fills.length === 1);
  check("sell after the ride flattens and books the gain", (await e.sellHeld(102)) && e.state.size === 0 && e.state.realized > 0 && !e.state.heldAtEnd);
  check("a second sell after the ride does nothing", !(await e.sellHeld(102)) && e.state.fills.length === 2);
}
{
  const e = await run([100, 100, 101], { 0: 1 });
  await e.end(101, "rider");
  e.keepHeld();
  check("keep holding after the ride: still holds, no sell, no question left", e.state.size > 0 && !e.state.heldAtEnd && e.state.fills.length === 1);
}
{
  const e = await run([100, 100, 100], {});
  await e.end(100);
  check("a ride in cash ends with nothing to choose", !e.state.heldAtEnd && e.state.size === 0);
}
{
  const e = await run([100, 100, 97], { 0: 1 });
  check("stop: a 3% fall sells to flat", e.state.wipeouts === 1 && e.state.band === 0 && e.state.size === 0);
}
{
  const big = { ...rails, clipUsd: 50, lossLimitUsd: 1, stopPct: 10 };
  const e = await run([100, 100, 99, 97], { 0: 1 }, big);
  check("max loss ends the ride and sells", e.state.status === "ended" && e.state.endReason === "loss-limit" && e.state.size === 0);
}
{
  const e = await run([100, 100, 100, 100], { 0: 1, 2: -1 });
  check("left lane sells and never shorts", e.state.band === 0 && e.state.size === 0 && e.state.fills.map((f) => f.action).join() === "open-long,close");
}
{
  const e = await run([100, 100, 106], { 0: 1 }, { ...rails, takePct: 5 });
  check("take-profit sells at the target", e.state.takes === 1 && e.state.band === 0 && e.state.realized > 0);
}
{
  // a declined sell must not keep prompting
  let asks = 0;
  const paper = new PaperExecutor(0);
  const e = new RideEngine(
    { kind: "paper", open: (s, u, m) => paper.open(s, u, m), close: async () => (asks++, { ok: false, error: "declined" }) },
    rails,
  );
  e.start();
  e.setTarget(1);
  for (const px of [100, 90, 89, 88, 87]) {
    await e.tick(px);
    (e as unknown as { lastOrderAt: number }).lastOrderAt = 0;
  }
  check("a declined sell is asked once", asks === 1 && e.state.band === 1);
  await Promise.all([e.end(87), e.end(87)]);
  check("ending does not sell by itself, and ends once", asks === 1 && e.state.status === "ended" && e.state.heldAtEnd);
  await e.sellHeld(87);
  check("the rider's Sell after the ride asks once more, and a refusal keeps holding", asks === 2 && e.state.size > 0 && e.state.heldAtEnd);
}
{
  const c = clampRails({ clipUsd: 10_000, stopPct: 50, takePct: 0, lossLimitUsd: 999, durationSec: 99_999, throttleMs: 0 });
  check("rails clamp to hard ceilings", c.clipUsd === RAIL_LIMITS.clipUsdMax && c.lossLimitUsd === RAIL_LIMITS.lossLimitMax && c.durationSec === RAIL_LIMITS.durationMax && c.throttleMs >= 800);
}

/* ── two meanings only: HOLD and CASH ── */
{
  const e = await run([100, 100, 100, 100, 100, 100], { 0: 1 });
  check("staying in HOLD keeps holding: one buy per entry", e.state.fills.length === 1 && e.state.band === 1);
}
{
  // -1 (the far left) and 0 (the middle of the cash side) both mean CASH
  const a = await run([100, 100, 100], { 0: 1, 1: -1 });
  const b = await run([100, 100, 100], { 0: 1, 1: 0 });
  check("both cash lanes sell the same way", a.state.size === 0 && b.state.size === 0 && a.state.fills.length === 2 && b.state.fills.length === 2);
  check("a lane choice sell is the rider's", a.state.fills[1].reason === "player");
}

/* ── crashes never trade ── */
{
  const e = new RideEngine(new PaperExecutor(0), rails);
  e.start();
  e.setTarget(1);
  await e.tick(100);
  const before = { size: e.state.size, fills: e.state.fills.length, target: e.state.target, band: e.state.band };
  e.crash();
  e.crash();
  e.crash();
  (e as unknown as { lastOrderAt: number }).lastOrderAt = 0;
  await e.tick(100);
  check("a crash counts but never sells", e.state.crashes === 3 && e.state.size === before.size && e.state.fills.length === before.fills && e.state.target === 1 && e.state.band === 1);
  check("three crashes do not end the ride", e.state.status === "riding");
}
{
  const e = new RideEngine(new PaperExecutor(0), rails);
  e.start();
  e.crash();
  await e.tick(100);
  check("a crash in cash never buys", e.state.fills.length === 0 && e.state.size === 0);
}

/* ── pending, cost, and honest failures ── */
{
  let release: (r: { ok: boolean; px?: number; size?: number; usd?: number; error?: string }) => void = () => {};
  const e = new RideEngine({ kind: "paper", open: () => new Promise((r) => (release = r)), close: async () => ({ ok: true, px: 100, size: 0.02 }) }, rails);
  e.start();
  e.setTarget(1);
  const t = e.tick(100);
  check("a buy in flight shows as pending", e.state.pending === "buy" && e.state.busy);
  release({ ok: true, px: 100, size: 0.02, usd: 2 });
  await t;
  check("a landed buy records its cost and entry", e.state.pending === null && e.state.cost === 2 && e.state.entryPx === 100 && e.state.entryAt > 0);
}
{
  const e = new RideEngine({ kind: "paper", open: async () => ({ ok: false, error: "Buy did not go through: Quote refused: 3.4% worse than the pool price. Nothing was sent." }), close: async () => ({ ok: true }) }, rails);
  e.start();
  e.setTarget(1);
  await e.tick(100);
  check("a failed buy leaves the ride in cash", e.state.band === 0 && e.state.size === 0 && e.state.target === 0);
  check("and says why in plain words", e.state.lastBlock?.code === "price" && e.state.lastBlock.side === "buy" && /Price moved/.test(e.state.lastBlock.title));
  e.setTarget(1);
  check("a new choice clears the old reason", e.state.lastBlock === null);
}
{
  const paper = new PaperExecutor(0);
  const e = new RideEngine({ kind: "paper", open: (s, u, m) => paper.open(s, u, m), close: async () => ({ ok: false, error: "Sell did not go through: No quote right now." }) }, rails);
  e.start();
  e.setTarget(1);
  await e.tick(100);
  (e as unknown as { lastOrderAt: number }).lastOrderAt = 0;
  e.setTarget(0);
  await e.tick(100);
  check("a failed sell keeps holding and says so", e.state.band === 1 && e.state.size > 0 && e.state.lastBlock?.code === "quote" && e.state.lastBlock.side === "sell");
}

/* ── the paper budget keeps live books ── */
{
  const e = new RideEngine(new PaperExecutor(0, 3), { ...rails, clipUsd: 2 });
  e.start();
  check("cash left starts at the budget", e.state.cashLeft === 3);
  e.setTarget(1);
  await e.tick(100);
  check("a buy spends from the budget", e.state.cashLeft === 1);
  (e as unknown as { lastOrderAt: number }).lastOrderAt = 0;
  e.setTarget(0);
  await e.tick(110);
  check("a sell puts its USDC back", Math.abs((e.state.cashLeft ?? 0) - 3.2) < 1e-9);
}
{
  const e = new RideEngine(new PaperExecutor(0, 1.5), { ...rails, clipUsd: 2 });
  e.start();
  e.setTarget(1);
  await e.tick(100);
  check("the last buy of a budget is what is left", Math.abs(e.state.cost - 1.5) < 1e-9);
  (e as unknown as { lastOrderAt: number }).lastOrderAt = 0;
  e.setTarget(0);
  await e.tick(50);
  (e as unknown as { lastOrderAt: number }).lastOrderAt = 0;
  e.setTarget(1);
  await e.tick(50);
  check("an empty budget refuses the buy as budget used up", e.state.lastBlock?.code === "budget" && e.state.size === 0);
}

/* ── why a trade did not happen ── */
{
  const cases: [string, string][] = [
    ["Buy did not go through: Ride budget used up: $0.40 left, under the $1 floor.", "budget"],
    ["Buy did not go through: Not enough ETH for network fees in your ride account. Nothing was sent.", "eth"],
    ["Buy did not go through: Quote refused: 3.4% worse than the pool price. Nothing was sent.", "price"],
    ["Buy did not go through: No route right now: 404", "quote"],
    ["Buy did not go through: This swap would fail on chain right now (budget, price move, or a token restriction). Nothing was sent.", "would-fail"],
    ["Live riding isn't available in your region.", "region"],
    ["The ride's spend permission has ended. Nothing was sent.", "approval-ended"],
    ["The swap reverted on chain. Only gas was spent.", "reverted"],
    ["Buy did not go through: something odd", "other"],
  ];
  check("every failure sorts into a plain reason", cases.every(([e, c]) => whyNot(e).code === c));
  check("an unknown failure keeps its own words", whyNot("Buy did not go through: something odd").line === "something odd");
  check("reasons have no dashes", cases.every(([e]) => !/[–—]/.test(whyNot(e).title + whyNot(e).line)));
}

/* ── the position card ── */
{
  const s = { ...freshState(), status: "riding" as const, size: 2 / 350.1, entryPx: 350.1, cost: 2, band: 1 as const, target: 1 as const, entryAt: 1 };
  const v = positionView(s, 350.8, { ticker: "TSLA", clipUsd: 2, cashLeft: 8 });
  check("holding: amount, ticker and buy price", v.kind === "holding" && v.head === "Holding $2.00 TSLA since $350.10");
  check("holding: price now and open P/L", v.sub === "now $350.80 · +$0.004 (+0.20%)");
  const c = positionView({ ...freshState(), status: "riding" }, 350, { ticker: "TSLA", clipUsd: 2, cashLeft: 8 });
  check("cash: budget left", c.kind === "cash" && c.head === "In cash" && c.sub === "$8.00 budget left");
  const b = positionView({ ...freshState(), status: "riding", pending: "buy", busy: true }, 350, { ticker: "TSLA", clipUsd: 2, cashLeft: 8 });
  check("buying shows while the swap is out", b.kind === "buying" && b.head === "Buying $2.00 TSLA...");
  const w = positionView({ ...freshState(), status: "riding", target: 1, nextOrderAt: 10_000 }, 350, { ticker: "TSLA", clipUsd: 2, cashLeft: 8, now: 7_500 });
  check("a buy waiting for its turn counts down", w.kind === "will-buy" && w.sub?.startsWith("Buying in 3s") === true);
  const f = positionView({ ...freshState(), status: "riding", target: 0, lastBlock: { code: "price", title: "x", line: "y", side: "buy", at: 1 } }, 350, { ticker: "TSLA", clipUsd: 2, cashLeft: 8 });
  check("after a failed buy the card says in cash", f.kind === "cash" && f.head === "In cash");
}

/* ── toasts from state changes ── */
{
  const a = { ...freshState(), status: "riding" as const };
  const b = { ...a, pending: "buy" as const, busy: true };
  const fill = { at: 2, action: "open-long" as const, px: 350, size: 0.005714, notional: 2, fee: 0, reason: "player" as const, txid: "0xabc" };
  const c = { ...a, fills: [fill], size: 0.005714, entryPx: 350, cost: 2, band: 1 as const };
  const ev1 = rideEvents(a, b);
  const ev2 = rideEvents(b, c);
  check("a swap going out is one pending event", ev1.length === 1 && ev1[0].kind === "pending");
  check("a landed buy is one bought event with its tx", ev2.length === 1 && ev2[0].kind === "bought" && ev2[0].tx === "0xabc");
  check("bought toast", tradeLine(ev2[0], "TSLA") === "Bought $2.00 TSLA");
  const sold = { kind: "sold" as const, usd: 2.01, pnl: 0.01, reason: "take" as const };
  check("take profit toast", tradeLine(sold, "TSLA") === "Take profit: sold for $2.01 (+$0.010)");
  const blk = { ...a, lastBlock: { code: "budget" as const, title: "Budget used up", line: "l", side: "buy" as const, at: 5 } };
  const ev3 = rideEvents(a, blk);
  check("a refusal is one blocked event", ev3.length === 1 && ev3[0].kind === "blocked" && !ev3[0].holding);
  check("the same refusal is not repeated", rideEvents(blk, { ...blk }).length === 0);
}

/* ── the road's mood ── */
{
  const s = { ...freshState(), status: "riding" as const, size: 1, entryPx: 100 };
  check("up: glow grows toward take profit", rideMood(s, 101, 2, 1.5).tone === "up" && Math.abs(rideMood(s, 101, 2, 1.5).strength - 0.5) < 1e-9);
  check("down: tension grows toward the stop", rideMood(s, 99.25, 2, 1.5).tone === "down" && Math.abs(rideMood(s, 99.25, 2, 1.5).stopNear - 0.5) < 1e-9);
  check("in cash the road is calm", rideMood({ ...s, size: 0 }, 101, 2, 1.5).tone === "flat");
}

/* ── the first ride's coach ── */
{
  let m = freshCoach();
  const riding = { ...freshState(), status: "riding" as const };
  let r = coachNext(m, riding, 0, "TSLA");
  check("tip 1 at the start: move right to buy", r.tip?.text === "Move right to buy TSLA" && r.tip.dir === "right");
  m = r.mem;
  r = coachNext(m, { ...riding, target: 1 }, 100, "TSLA");
  check("tip 1 clears when the rider moves right", r.tip === null && r.mem.step === 1);
  m = r.mem;
  const held = { ...riding, target: 1 as const, band: 1 as const, size: 1, entryPx: 100 };
  r = coachNext(m, held, 1000, "TSLA");
  check("tip 2 once the buy lands: stay right", r.tip?.text === "Stay right to keep holding");
  m = r.mem;
  r = coachNext(m, held, 7000, "TSLA");
  check("tip 3 after a few seconds holding: move left to sell", r.tip?.text === "Move left to sell" && r.tip.dir === "left");
  m = r.mem;
  r = coachNext(m, { ...held, target: 0 }, 8000, "TSLA");
  check("the coach is done once the rider moves left", r.tip === null && r.mem.step === 3);
}

/* ── the result's timeline ── */
{
  const fills = [
    { at: 12_000, action: "open-long" as const, px: 350.1, size: 0.0057, notional: 2, fee: 0, reason: "player" as const, txid: "0x1" },
    { at: 50_000, action: "close" as const, px: 357.1, size: 0.0057, notional: 2.04, fee: 0, pnl: 0.04, reason: "take" as const, txid: "0x2" },
  ];
  const t = timeline(fills, 0, "TSLA");
  check("timeline in order with times", t[0].at === "0:12" && t[1].at === "0:50");
  check("timeline words", t[0].text === "Bought $2.00 TSLA at $350.10" && t[1].text === "Sold TSLA for $2.04 at $357.10" && t[1].why === "Take profit");
  check("end reasons in words", endLine("loss-limit") === "Max loss reached, so the ride ended" && endLine("end") === "The ride timer ran out");
  check("small P/L shows three decimals", money(0.004, true) === "+$0.004" && money(-0.25, true) === "-$0.25" && money(0) === "$0.00");
}

/* ── a sell says its P/L after both swaps' costs, and "even" at zero ── */
{
  const fills = [
    { at: 1, action: "open-long" as const, px: 350, size: 0.0057, notional: 2, fee: 0.006, reason: "player" as const },
    { at: 2, action: "close" as const, px: 350, size: 0.0057, notional: 1.988, fee: 0.006, pnl: 0, reason: "player" as const },
  ];
  const t = timeline(fills, 0, "TSLA");
  check("a sell row nets the buy and sell costs", Math.abs((t[1].pnl ?? 0) + 0.012) < 1e-9);
  const ev = rideEvents({ ...freshState(), fills: [fills[0]] }, { ...freshState(), fills });
  check("the sell toast nets costs too", ev[0].kind === "sold" && Math.abs(ev[0].pnl + 0.012) < 1e-9);
  check("a sell at zero says even", tradeLine({ kind: "sold", usd: 2, pnl: 0.0001 }, "TSLA") === "Sold for $2.00 (even)");
}
{
  const paper = new PaperExecutor(30, 10);
  await paper.open(1, 2, 100);
  await paper.close(100);
  check("paper fees come out of the budget, as a real swap", Math.abs((paper.cash() ?? 0) - (10 - 0.006 - 1.994 * 0.003)) < 1e-9);
}
process.exit(failed ? 1 : 0);
