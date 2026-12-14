/**
 * Weekly Stock Cup checks: the week window, Cup points and the live bonus,
 * crews, the market ghost, the rail gates and labels, the ride gate (Base
 * Account), the ride budget, boards.
 *   npm run verify:cup
 */
import { weekStart, weekEnd, weekId, msToReset, inWeek, fmtCountdown, WEEK_ID_RE } from "../src/lib/cup/week";
import { cupPointsFor, LIVE_MULTIPLIER, TRADE_BONUS, TRADE_BONUS_MAX, RIDE_SCORE_CAP, POINTS_RULES } from "../src/lib/cup/points";
import { PRACTICE_CAP, computePoints } from "../src/lib/game/rideLog";
import { makeCrewCode, validCrewCode, normCode, parseCrewCard, buildCrewCardUrl, crewSum, crewSumFor, type Member } from "../src/lib/cup/crew";
import { advanceGhost, freshGhost, ghostSpeed, ghostVerdict, leadMetres, GHOST_BASE_SPEED, GHOST_MAX_LEAN } from "../src/lib/cup/ghost";
import {
  railLevels,
  pctToTake,
  pctToStop,
  gateZ,
  GATE_NEAR,
  GATE_SPAN,
  takeLabel,
  stopLabel,
  setupLine,
  fmtPx,
  openPnl,
  nextLearnLine,
  freshLearn,
  closeReason,
  roundTrips,
  PAST_MOVE_NOTE,
  type LearnSnap,
} from "../src/lib/cup/rails";
import { rideGate, needsGasTopUp, NO_POPUPS_LINE, type GateInput } from "../src/lib/cup/gate";
import { budgetLine, clampBudget, clampClip, netMoved, nextBuyUnits, pullFor, rideWindowSec, CLOSE_GRACE_SEC, GAS_TOPUP_ETH, MIN_RIDE_GAS_ETH } from "../src/lib/ride/budget";
import { DEFAULT_BUDGET_USD, DEFAULT_CLIP_USD, MAX_BUDGET_USD, MAX_BUY_USD, MIN_BUDGET_USD, MIN_CLIP_USD } from "../src/lib/base/config";
import { DEFAULT_RAILS } from "../src/lib/ride/engine";
import { weekTotals, personalBests, rankRows, rankOf, rankWith, gapToNext } from "../src/lib/cup/board";
import { sharedRows, sharedGap, pendingThisWeek, SIGN_RIDE_LINE, type ServerBoard, type PendingRide } from "../src/lib/cup/shared";

let failed = 0;
const check = (name: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${name}`);
  if (!cond) failed++;
};
const near = (a: number | null, b: number, eps = 1e-6) => a != null && Math.abs(a - b) < eps;

/* ── week window ── */
const sun = Date.UTC(2026, 11, 13, 15, 30); // Sunday 13 Dec 2026, 15:30 UTC
const mon = Date.UTC(2026, 11, 7); // Monday 7 Dec 2026 00:00 UTC
check("week starts Monday 00:00 UTC", weekStart(sun) === mon);
check("week ends next Monday 00:00 UTC", weekEnd(sun) === Date.UTC(2026, 11, 14));
check("Monday 00:00 starts a new week", weekStart(Date.UTC(2026, 11, 14)) === Date.UTC(2026, 11, 14));
check("a millisecond before Monday is still last week", weekStart(Date.UTC(2026, 11, 14) - 1) === mon);
check("countdown on Sunday 15:30 is 8.5h", msToReset(sun) === 8.5 * 3600_000);
check("inWeek includes Monday 00:00", inWeek(mon, sun));
check("inWeek excludes the next Monday", !inWeek(Date.UTC(2026, 11, 14), sun));
check("ISO week id 2026-W50", weekId(sun) === "2026-W50");
check("ISO week id at New Year (2027-01-01 is 2026-W53)", weekId(Date.UTC(2027, 0, 1)) === "2026-W53");
check("ISO week id 2027-01-04 is 2027-W01", weekId(Date.UTC(2027, 0, 4)) === "2027-W01");
check("week id regex", WEEK_ID_RE.test("2026-W50") && !WEEK_ID_RE.test("2026-W54") && !WEEK_ID_RE.test("2026-W00"));
check("countdown format with days", fmtCountdown(2 * 86_400_000 + 4 * 3600_000 + 12 * 60_000) === "2d 4h 12m");
check("countdown format under a day", fmtCountdown(8.5 * 3600_000) === "8h 30m 0s");
check("countdown never negative", fmtCountdown(-5) === "0m 0s");

/* ── Cup points and the live bonus ── */
check("live multiplier is 2", LIVE_MULTIPLIER === 2);
check("no trade, no Cup points", cupPointsFor({ live: true, points: 500, fills: 0 }) === 0);
check("not live, no Cup points", cupPointsFor({ live: false, points: 500, fills: 3 }) === 0);
check("live: base x2 + 10 per trade", cupPointsFor({ live: true, points: 100, fills: 3 }) === 100 * LIVE_MULTIPLIER + 3 * TRADE_BONUS);
check("trade bonus capped per ride", cupPointsFor({ live: true, points: 0, fills: 99 }) === TRADE_BONUS_MAX * TRADE_BONUS);
check("ride score cap matches the ride log", RIDE_SCORE_CAP === PRACTICE_CAP);
const base = computePoints({ mode: "3d", live: true, sim: { volume: 1e9, coins: 0, dodges: 0, bestStreak: 0, crashes: 0 }, real: { fills: 2, volume: 20, fees: 0.1, pnl: 0 } });
check("base formula kept: $20 traded + capped ride score", base === 20 + PRACTICE_CAP);
check("points rules say only live rides score", POINTS_RULES[0].k === "Only live rides score");

/* ── crews ── */
let seed = 0.123;
const rand = () => ((seed = (seed * 9301 + 0.49297) % 1), seed);
const code = makeCrewCode(rand);
check("crew code is valid", validCrewCode(code));
check("crew code rejects 0/O/1/I", !validCrewCode("ABCD0O") && !validCrewCode("ABCDI1"));
check("typed code normalises", normCode(" k7m-2qx ") === "K7M2QX");
const wk = "2026-W50";
const card = { code: "K7M2QX", name: "Night Owls", total: 900, member: { id: "hra5x9k", name: "Papaya Falcon", pts: 420, perStock: { TSLAc: 300, MSTRc: 120 }, wk, at: 1 } };
const url = buildCrewCardUrl("https://x.test/", card);
check("crew card url builds", !!url && url.startsWith("https://x.test/?crew=K7M2QX"));
const back = parseCrewCard(new URL(url!).search, 1);
check("crew card round-trips", !!back && back.code === "K7M2QX" && back.name === "Night Owls" && back.member.pts === 420 && back.member.perStock.TSLAc === 300 && back.member.perStock.MSTRc === 120 && back.total === 900);
for (const [label, q] of [
  ["bad code", url!.replace("crew=K7M2QX", "crew=K7M2Q0")],
  ["bad week", url!.replace("wk=2026-W50", "wk=2026-W99")],
  ["negative points", url!.replace("mp=420", "mp=-1")],
  ["html name", url!.replace("cn=Night+Owls", "cn=%3Cb%3E")],
  ["short per-stock", url!.replace(/sp=[^&]+/, "sp=1-2")],
  ["bad member id", url!.replace("mid=hra5x9k", "mid=0xabc")],
] as const)
  check(`crew card rejects ${label}`, parseCrewCard(new URL(q).search) === null);
const members: Member[] = [
  { id: "a", name: "A", pts: 100, perStock: { TSLAc: 100 }, wk, at: 1 },
  { id: "b", name: "B", pts: 50, perStock: { NFLXc: 50 }, wk, at: 1 },
  { id: "b", name: "B", pts: 80, perStock: { NFLXc: 80 }, wk, at: 2 }, // newer card wins
  { id: "c", name: "C", pts: 999, perStock: {}, wk: "2026-W49", at: 3 }, // last week: ignored
];
check("crew sum = members' points this week, newest card per member", crewSum(members, wk) === 180);
check("crew sum per stock", crewSumFor(members, wk, "NFLXc") === 80 && crewSumFor(members, wk, "TSLAc") === 100);
check("empty crew sums to 0", crewSum([], wk) === 0);

/* ── the market ghost ── */
check("flat price = base pace", ghostSpeed(0) === GHOST_BASE_SPEED);
check("rise speeds the ghost up", ghostSpeed(0.002) > GHOST_BASE_SPEED && near(ghostSpeed(0.002), GHOST_BASE_SPEED * 1.3));
check("fall slows the ghost down", ghostSpeed(-0.002) < GHOST_BASE_SPEED);
check("lean is capped", ghostSpeed(1) === GHOST_BASE_SPEED * (1 + GHOST_MAX_LEAN) && ghostSpeed(-1) === GHOST_BASE_SPEED * (1 - GHOST_MAX_LEAN));
let g = freshGhost();
g = advanceGhost(g, 1, 100);
check("ghost anchors to the first real price", g.startMid === 100 && g.lane === 1);
g = advanceGhost(g, 1, 100.2);
check("ghost moves right after a rise", g.lane === 2);
g = advanceGhost(g, 1, 100.1);
check("ghost moves left after a fall", g.lane === 0);
g = advanceGhost(g, 1, 100.1);
check("ghost holds its lane while the price holds", g.lane === 0);
const flat = [0, 1, 2, 3].reduce((s) => advanceGhost(s, 10, 50), freshGhost());
check("ghost distance = pace x time on a flat path", near(flat.km, (GHOST_BASE_SPEED * 3 * 40) / 3600));
const up = [50, 50.1, 50.2, 50.3].reduce((s, p) => advanceGhost(s, 10, p), freshGhost());
check("a rising path puts the ghost further ahead", up.km > flat.km);
check("no price read: ghost still drives at base pace", near(advanceGhost(freshGhost(), 10, 0).km, (GHOST_BASE_SPEED * 3 * 10) / 3600));
check("lead in metres", leadMetres(1.25, 1) === 250 && leadMetres(1, 1.1) === -100);
const v = ghostVerdict(1, { km: 0.8, startMid: 100, lastMid: 101, lane: 2 }, "TSLA");
check("ghost verdict: win line and the stock's move", v.won && v.metres === 200 && near(v.movePct, 1) && v.line === "You beat the TSLA market car by 200 m");
check("ghost verdict: loss line", ghostVerdict(0.5, { km: 0.9, startMid: 0, lastMid: 0, lane: 1 }, "NFLX").line === "The NFLX market car beat you by 400 m");

/* ── rail gates and labels ── */
const lv = railLevels(400, 2, 1.5)!;
check("take level = entry x (1 + take%)", near(lv.take, 408));
check("stop level = entry x (1 - stop%)", near(lv.stop, 394));
check("take off = no take level", railLevels(400, 0, 1.5)!.take === null);
check("no entry = no levels", railLevels(0, 2, 1.5) === null);
check("% to take at entry = take%", near(pctToTake(400, lv.take), 2));
check("% to stop at entry = stop% of mid", near(pctToStop(400, lv.stop), 1.5));
check("% to take never negative past the level", pctToTake(410, lv.take) === 0);
check("% to stop never negative past the level", pctToStop(390, lv.stop) === 0);
check("gate at the level sits at the car's nose", gateZ(0, 2, 1.5) === -GATE_NEAR);
check("wider rail at entry spans the full road", near(gateZ(2, 2, 1.5), -(GATE_NEAR + GATE_SPAN)));
check("the nearer level is the nearer gate", gateZ(1.5, 2, 1.5) > gateZ(2, 2, 1.5));
check("gate distance is capped", gateZ(100, 2, 1.5) === -(GATE_NEAR + 1.4 * GATE_SPAN));
check("price rising pulls the take gate closer", gateZ(pctToTake(404, lv.take)!, 2, 1.5) > gateZ(pctToTake(400, lv.take)!, 2, 1.5));
check("price format", fmtPx(408) === "$408.00" && fmtPx(1234.5) === "$1,234.50" && fmtPx(0.12345) === "$0.1235");
check("take label", takeLabel(408) === "Take profit $408.00");
check("stop label", stopLabel(394) === "Stop $394.00");
check("setup line", setupLine("TSLA", 2, 1.5) === "Sell automatically if TSLA rises 2% or falls 1.5% from your buy price.");
check("setup line with take profit off", setupLine("TSLA", 0, 1.5) === "Sell automatically if TSLA falls 1.5% from your buy price. Take profit is off.");
const pn = openPnl(400, 404, 0.0125);
check("open P/L in $ and %", near(pn!.usd, 0.05) && near(pn!.pct, 1));
check("flat = no open P/L", openPnl(0, 404, 0) === null);

/* ── learning lines ── */
const snap = (o: Partial<LearnSnap>): LearnSnap => ({ ticker: "TSLA", entry: 400, size: 0.01, mid: 400, takePct: 2, stopPct: 1.5, flow: 0, fills: 1, lastFill: null, ...o });
let mem = freshLearn();
let r = nextLearnLine(mem, snap({ fills: 1, lastFill: { action: "buy", px: 400 } }));
check("a buy says the entry and both levels", r.line === "You bought TSLA at $400.00. Take profit $408.00, stop $394.00.");
mem = r.mem;
r = nextLearnLine(mem, snap({ mid: 401 }));
check("a small move stays quiet", r.line === null);
mem = r.mem;
r = nextLearnLine(mem, snap({ mid: 404.8 }));
check("up 1.2% names the take profit", r.line === "You're up 1.2%. Your take profit is at 2%.");
mem = r.mem;
check("the same quarter is said once", nextLearnLine(mem, snap({ mid: 404.9 })).line === null);
r = nextLearnLine(mem, snap({ mid: 400.05 }));
check("back to entry is said", r.line === "Price came back to your entry.");
mem = r.mem;
r = nextLearnLine(mem, snap({ mid: 395.6, flow: -0.6 }));
check("near the stop names the pool and the distance", r.line === "TSLA sellers lead the pool. Your stop is 0.4% away.");
mem = r.mem;
r = nextLearnLine(mem, snap({ fills: 2, entry: 0, size: 0, lastFill: { action: "sell", px: 394, reason: "stop" } }));
check("a stop sell says the price and the past-move note", r.line === `Your stop sold at $394.00. ${PAST_MOVE_NOTE}`);
check("no line ever predicts", ![r.line].some((l) => l && /will|should|expect|likely/i.test(l)));
check("close reasons in plain words", closeReason("take") === "Take profit" && closeReason("stop") === "Stop" && closeReason("end", "end") === "Timer" && closeReason("end", "rider") === "You ended the ride" && closeReason("loss-limit") === "Max loss" && closeReason("player") === "You");
const trips = roundTrips(
  [
    { action: "open-long", px: 400, txid: "0xa" },
    { action: "close", px: 408, pnl: 0.1, reason: "take", txid: "0xb" },
    { action: "open-long", px: 405, txid: "0xc" },
  ],
  "rider",
);
check("round trips pair buys and sells", trips.length === 2 && trips[0].exit === 408 && trips[0].reason === "Take profit" && near(trips[0].pct, 2) && trips[0].sellTx === "0xb" && trips[1].exit === null && trips[1].reason === "Open");

/* ── the ride gate · riding needs Base Account ── */
const gi = (o: Partial<GateInput>): GateInput => ({
  kind: "base",
  owner: "0x0000000000000000000000000000000000000001",
  sub: "0x0000000000000000000000000000000000000002",
  connecting: false,
  region: { checked: true, blocked: false, country: "DE" },
  eth: 0.01,
  usdc: 20,
  rideEth: 0.001,
  paymaster: false,
  clipUsd: 2,
  budgetUsd: 10,
  minBuy: 1,
  ticker: "TSLA",
  priceReady: true,
  armed: false,
  ...o,
});
check("ready when everything is in: Approve and ride", rideGate(gi({})).kind === "ready" && rideGate(gi({})).action === "arm" && rideGate(gi({})).cta === "Approve and ride");
check("ready line says no popups and names the budget", /no popups/.test(rideGate(gi({})).line) && /\$10 USDC budget/.test(rideGate(gi({})).line));
check("blocked region wins over everything but live", rideGate(gi({ owner: null, kind: null, region: { checked: true, blocked: true, country: "US" } })).kind === "blocked");
check("blocked headline", rideGate(gi({ region: { checked: true, blocked: true, country: "US" } })).title === "Live riding isn't available in your region");
check("region unknown reads as blocked", rideGate(gi({ region: { checked: true, blocked: true, country: null } })).kind === "blocked");
check("nobody signed in: Sign in with Base", rideGate(gi({ owner: null, kind: null, sub: null })).action === "signin" && rideGate(gi({ owner: null, kind: null })).cta === "Sign in with Base");
check("another wallet only: riding needs Base Account", rideGate(gi({ kind: "injected", sub: null })).kind === "needs-base" && rideGate(gi({ kind: "injected" })).action === "signin");
check("Base Account without a ride account signs in again", rideGate(gi({ sub: null })).action === "signin");
check("low USDC asks for funds", rideGate(gi({ usdc: 1 })).kind === "funds");
check("USDC under the budget still rides, and says so", rideGate(gi({ usdc: 4 })).kind === "ready" && /holds 4\.000000 USDC, so the approval is that, not \$10/.test(rideGate(gi({ usdc: 4 })).line));
check(
  "the approval named before the popup is the exact balance when it caps the budget (the 4.999 case)",
  /a 4\.999000 USDC budget/.test(rideGate(gi({ usdc: 4.999, usdcUnits: BigInt(4_999_000) })).line),
);
check("a balance above the budget names the budget, whatever the buy size", /a \$10 USDC budget/.test(rideGate(gi({ usdc: 25, clipUsd: 1 })).line));
check("ride account without gas and a Base Account without ETH asks for funds", rideGate(gi({ rideEth: 0, eth: 0 })).kind === "funds");
check("ride account without gas: the ready line mentions the one-time top-up", /ETH for gas sent once/.test(rideGate(gi({ rideEth: 0 })).line));
check("a paymaster skips the gas top-up", rideGate(gi({ rideEth: 0, eth: 0, paymaster: true })).kind === "ready" && !/ETH for gas/.test(rideGate(gi({ rideEth: 0, paymaster: true })).line));
check("a buy bigger than the budget stops in setup", rideGate(gi({ clipUsd: 12, budgetUsd: 10 })).kind === "size");
check("a size under the stock's smallest fair buy stops in setup", rideGate(gi({ clipUsd: 1, minBuy: 5 })).kind === "size" && /TSLA needs at least \$5/.test(rideGate(gi({ clipUsd: 1, minBuy: 5 })).title));
check("unknown smallest buy does not block", rideGate(gi({ clipUsd: 1, minBuy: null })).kind === "ready");
check("armed is live", rideGate(gi({ armed: true })).kind === "live");
const noDash = (x: string) => !/[\u2013\u2014]/.test(x);
check("gate copy has no em or en dashes", [gi({}), gi({ kind: "injected" }), gi({ owner: null, kind: null }), gi({ usdc: 1 }), gi({ rideEth: 0, eth: 0 }), gi({ clipUsd: 1, minBuy: 5 })].every((x) => noDash(rideGate(x).title + rideGate(x).line)));
check("the no-popups line", NO_POPUPS_LINE === "Sign in once, set a budget, then ride with no popups. Every fork trades within that budget.");

/* ── the ride budget ── */
check("defaults: buy $2, budget $10", DEFAULT_CLIP_USD === 2 && DEFAULT_BUDGET_USD === 10 && DEFAULT_RAILS.clipUsd === 2);
check("budget floor $2, cap is the size cap", MIN_BUDGET_USD === 2 && MAX_BUDGET_USD === MAX_BUY_USD && clampBudget(1) === 2 && clampBudget(99) === MAX_BUY_USD);
check("buy floor $1", MIN_CLIP_USD === 1 && clampClip(0) === 1 && clampClip(80) === MAX_BUY_USD);
check("$10 budget = about 5 buys of $2", budgetLine(10, 2) === "$10 budget = about 5 buys of $2");
check("budget line, one buy", budgetLine(3, 2) === "$3 budget = about 1 buy of $2");
check("budget under one buy says so", /less than one \$5 buy/.test(budgetLine(2, 5)));
const u = (d: number) => BigInt(Math.round(d * 1e6));
check("a buy pulls only what the ride account lacks", pullFor(u(2), u(0.5)) === u(1.5) && pullFor(u(2), u(3)) === BigInt(0));
check("next buy: full size when the budget allows", nextBuyUnits(u(2), u(0), u(10), u(1)) === u(2));
check("next buy: the last of the budget", nextBuyUnits(u(2), u(0.2), u(1.3), u(1)) === u(1.5));
check("next buy: none under the floor", nextBuyUnits(u(2), u(0.2), u(0.3), u(1)) === null);
check("the permission window is the ride plus the closing grace", rideWindowSec(180) === 180 + CLOSE_GRACE_SEC);
const A = "0x" + "a".repeat(40), S = "0x" + "5".repeat(40), X = "0x" + "e".repeat(40), USD = "0x" + "c".repeat(40), STK = "0x" + "d".repeat(40);
const tx = [
  { token: USD, from: A, to: S, value: u(2) }, // the pull: the rider's own money
  { token: USD, from: S, to: X, value: u(2) }, // the swap pays
  { token: STK, from: X, to: S, value: BigInt(569_000) }, // the stock arrives
];
check("netMoved: the pull nets out, the swap counts", netMoved(tx, USD, [S, A]) === -u(2) && netMoved(tx, STK, [S, A]) === BigInt(569_000));
check("netMoved: from the ride account alone the pull would hide the buy", netMoved(tx, USD, [S]) === BigInt(0));
check("netMoved: case does not matter", netMoved(tx, USD.toUpperCase().replace("0X", "0x"), [S.toUpperCase().replace("0X", "0x"), A]) === -u(2));
const gasGate = { paymaster: false, rideEth: MIN_RIDE_GAS_ETH / 2 };
check("gas top-up only below the floor and without a paymaster", needsGasTopUp(gasGate) && !needsGasTopUp({ ...gasGate, paymaster: true }) && !needsGasTopUp({ paymaster: false, rideEth: GAS_TOPUP_ETH }));

/* ── boards ── */
const now = sun;
const rides = [
  { ts: now - 1000, live: true, points: 100, asset: "TSLAc", real: { fills: 2 } },
  { ts: now - 2000, live: true, points: 50, asset: "NFLXc", real: { fills: 1 } },
  { ts: now - 3000, live: false, points: 900, asset: "TSLAc", real: { fills: 0 } }, // no trade: 0
  { ts: mon - 1, live: true, points: 500, asset: "TSLAc", real: { fills: 5 } }, // last week
];
const wt = weekTotals(rides, [{ ts: now, stock: "TSLAc", pts: 50 }], now);
check("week total counts live rides this week + bonuses", wt.total === 220 + 110 + 50 && wt.rides === 2);
check("week per stock", wt.perStock.TSLAc === 270 && wt.perStock.NFLXc === 110);
check("best ride per stock this week", wt.best.TSLAc === 220);
check("personal best per stock over all time", personalBests(rides).TSLAc === 1050);
const ranked = rankRows([
  { id: "me", name: "Me", pts: 300, you: true, source: "you" },
  { id: "a", name: "A", pts: 500, source: "card" },
  { id: "b", name: "B", pts: 300, source: "card" },
]);
check("ranked highest first, you after ties", ranked.map((x) => x.id).join() === "a,b,me");
check("rank of you", rankOf(ranked, "me") === 3);
check("rank if you finish now", rankWith(ranked, "me", 501) === 1);
check("gap to the rider ahead", gapToNext(ranked, "me")?.pts === 1 && gapToNext(ranked, "a") === null);

/* ── relay parity · the game server (relay/cup.mjs) computes Cup points with a copy of
   cupPointsFor; the same table sits in its cup.test.mjs, so both sides pin the formula ── */
const PARITY: [Parameters<typeof cupPointsFor>[0], number][] = [
  [{ live: true, points: 0, fills: 1 }, 10],
  [{ live: true, points: 100, fills: 2 }, 220],
  [{ live: true, points: 500, fills: 0 }, 0],
  [{ live: false, points: 500, fills: 4 }, 0],
  [{ live: true, points: 37.6, fills: 3 }, 106],
  [{ live: true, points: 1000, fills: 25 }, 2200],
  [{ live: true, points: -5, fills: 1 }, 10],
  [{ live: true, points: 250, fills: 2.9 }, 520],
];
for (const [inp, want] of PARITY) check(`relay parity ${JSON.stringify(inp)} = ${want}`, cupPointsFor(inp) === want);

/* ── the shared board ── */
const W = "0x" + "a".repeat(40);
const sb = (riders: [string, number, number][], me?: { points: number; rank: number | null }): ServerBoard => ({
  week: { id: "2026-W50", start: mon, end: mon + 7 * 86_400_000 },
  stock: "ALL",
  riders: riders.map(([wallet, points, rank]) => ({ rank, name: `R${rank}`, wallet, short: wallet.slice(0, 6), points, trades: 2, rides: 1 })),
  crews: [],
  field: { riders: riders.length, trades: riders.length * 2 },
  me: me ? { wallet: W, name: "Me", points: me.points, total: me.points, perStock: {}, trades: 1, rides: 1, rank: me.rank, crew: null, crewLock: null } : undefined,
});
const rowsIn = sharedRows(sb([["0x" + "1".repeat(40), 500, 1], [W, 300, 2]], { points: 300, rank: 2 }), W.toUpperCase().replace("0X", "0x"));
check("shared rows: you are marked by wallet, case aside", rowsIn[1].you === true && rowsIn[0].you !== true && rowsIn.length === 2);
check("shared rows carry the wallet for BaseScan", rowsIn.every((r) => r.wallet && r.source === "board"));
check("shared gap to the rider directly ahead", sharedGap(rowsIn)?.pts === 201);
const rowsOut = sharedRows(sb([["0x" + "1".repeat(40), 500, 1]], { points: 40, rank: 7 }), W);
check("shared rows: you are added when off the list", rowsOut.length === 2 && rowsOut[1].you === true && rowsOut[1].rank === 7);
check("shared gap only when ranks touch", sharedGap(rowsOut) === null);
check("shared rows without a wallet: nobody is you", sharedRows(sb([[W, 10, 1]]), null).every((r) => !r.you));
const pend = (wk: string): PendingRide => ({ id: wk, wk, owner: W, sub: "0x" + "5".repeat(40), stock: "TSLAc", txHashes: ["0x" + "b".repeat(64)], clientPoints: 10, at: 0 });
check("pending rides: only this Cup week can still post", pendingThisWeek([pend("2026-W49"), pend("2026-W50")], sun).map((p) => p.wk).join() === "2026-W50");
check("the signature line says no gas, no money moves", SIGN_RIDE_LINE === "Sign to put this ride on the Cup board. No gas, no money moves.");

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nall cup checks passed");
