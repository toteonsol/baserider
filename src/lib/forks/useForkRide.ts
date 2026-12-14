"use client";
/**
 * useForkRide · one fork ride, from the countdown to the finish.
 *
 * The drive is a game the rider plays on the canvas (ForkRoad); it reports
 * its score here. Real money moves only when the rider (or the default)
 * takes a branch at a fork: forks.ts decides when a fork comes and what each
 * sign says; this hook runs the chosen branch through a ModeDriver (live:
 * the ride account on Base; paper: the localhost QA ride).
 *
 * The end never sells by itself: the finish forks default to Collect fees
 * and Keep holding.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Stock } from "@/lib/base/config";
import { tickerOf } from "@/lib/usePools";
import { POOLS } from "@/lib/modes/config";
import type { ModeDriver } from "@/lib/modes/drivers";
import { readPool } from "@/lib/modes/lpChain";
import { feesPerHour, rangeAround, readout, stockShare, type Range, type Readout } from "@/lib/modes/range";
import {
  decisionBonus,
  dipFork,
  finishHoldFork,
  finishLaneFork,
  gameFallbackMs,
  gamePoints,
  gateFork,
  isQuiet,
  laneFork,
  money,
  nextForkKind,
  openingFork,
  profitFork,
  resolveFork,
  sigmaPerMin,
  sigmaPrior,
  usMarketOpen,
  RIDE_POINTS_CAP,
  type Fork,
  type SignCtx,
} from "./forks";

export interface ForkSettings {
  stock: Stock;
  budgetUsd: number;
  /** the opening fork's buy */
  buyUsd: number;
  /** a dip fork's buy */
  dipUsd: number;
  /** the opening fork's fee lane, or 0 for no fee lane branch */
  laneUsd: number;
  /** the fee lane's half-width (0.01 = 1%) */
  width: number;
  /** a gate set before the ride, or null */
  gate: { side: "buy" | "sell"; px: number; usd: number } | null;
  durationSec: number;
  autopilot: boolean;
  minIntervalSec: number;
}

export interface LogLine {
  at: number;
  tone: "good" | "info" | "warn" | "bad";
  text: string;
  tx?: string | null;
}

export interface LaneState {
  range: Range;
  L: number;
  in0: number;
  in1: number;
  entryUsd: number;
  costs: number;
  /** uncollected fees at the last read, and when it was read */
  fees: number;
  feesAt: number;
  feesCollected: number;
  openedAt: number;
  onMs: number;
  offSince: number;
  lastMoveAt: number;
  moves: number;
  open: boolean;
  ro: Readout | null;
}

export interface GameStats {
  score: number;
  coins: number;
  chain: number;
  bestChain: number;
  crashes: number;
  meters: number;
}

export interface ForkRideState {
  status: "idle" | "opening" | "countdown" | "riding" | "finishing" | "done";
  settings: ForkSettings;
  px: number;
  prevPx: number;
  series: number[];
  /** highest price since the last fork, for the dip */
  hi: number;
  sigmaMin: number;
  marketOpen: boolean;
  quiet: boolean;
  startedAt: number;
  endsAt: number;
  /** the fork on the road now */
  active: Fork | null;
  forks: Fork[];
  realForks: number;
  lastForkAt: number;
  /** a branch's money move in flight */
  busy: string | null;
  held: number;
  costBasis: number;
  spent: number;
  received: number;
  costs: number;
  cashLeft: number;
  lane: LaneState | null;
  gateDone: boolean;
  game: GameStats;
  smartSteers: number;
  log: LogLine[];
  txs: string[];
  swapTxs: string[];
  lpTxs: string[];
  points: number;
  endReason: string;
  final: { line: string; keptLane: boolean } | null;
}

const freshGame = (): GameStats => ({ score: 0, coins: 0, chain: 0, bestChain: 0, crashes: 0, meters: 0 });

const fresh = (s: ForkSettings): ForkRideState => ({
  status: "idle",
  settings: s,
  px: 0,
  prevPx: 0,
  series: [],
  hi: 0,
  sigmaMin: 0,
  marketOpen: true,
  quiet: false,
  startedAt: 0,
  endsAt: 0,
  active: null,
  forks: [],
  realForks: 0,
  lastForkAt: 0,
  busy: null,
  held: 0,
  costBasis: 0,
  spent: 0,
  received: 0,
  costs: 0,
  cashLeft: s.budgetUsd,
  lane: null,
  gateDone: false,
  game: freshGame(),
  smartSteers: 0,
  log: [],
  txs: [],
  swapTxs: [],
  lpTxs: [],
  points: 0,
  endReason: "",
  final: null,
});

const errText = (e: unknown) => ((e as { shortMessage?: string })?.shortMessage || (e instanceof Error ? e.message : String(e))).split("\n")[0].slice(0, 300);

/** QA paper price path (?qaforks=1): waves that walk through a dip, a rise and back, so every fork type shows in one ride. */
const qaWave = (sec: number) => 0.0062 * Math.sin((2 * Math.PI * (sec - 8)) / 64) + 0.0012 * Math.sin((2 * Math.PI * sec) / 11);

const COUNTDOWN_MS = 3000;
const STEP_SEC = 3;

export function useForkRide() {
  const [st, setSt] = useState<ForkRideState | null>(null);
  const S = useRef<ForkRideState | null>(null);
  const driver = useRef<ModeDriver | null>(null);
  const busy = useRef(false);
  const drift = useRef(0);
  const wave = useRef(false);
  const freeMoves = useRef(false);
  const prior = useRef(0.0006);
  const gasRef = useRef({ gwei: 0.006, ethUsd: 1470 });
  const game = useRef<GameStats>(freshGame());

  const commit = useCallback((f: (s: ForkRideState) => ForkRideState) => {
    if (!S.current) return;
    S.current = f(S.current);
    setSt(S.current);
  }, []);
  const say = useCallback((tone: LogLine["tone"], text: string, tx?: string | null) => commit((s) => ({ ...s, log: [...s.log.slice(-30), { at: Date.now(), tone, text, tx }] })), [commit]);

  const signCtx = useCallback((): SignCtx => {
    const s = S.current!;
    return { ticker: tickerOf(s.settings.stock), px: s.px, held: s.held, costBasis: s.costBasis, gwei: gasRef.current.gwei, ethUsd: gasRef.current.ethUsd, marketQuiet: s.quiet };
  }, []);

  /** The signs for a fork of this kind, from the ride as it is now. */
  const buildFork = useCallback(
    (kind: Fork["kind"], now: number): Fork | null => {
      const s = S.current;
      if (!s) return null;
      const ctx = signCtx();
      if (kind === "opening") {
        const lr = s.settings.laneUsd > 0 ? rangeAround(s.px, s.settings.width) : null;
        return openingFork({ ...ctx, buyUsd: Math.min(s.settings.buyUsd, s.cashLeft), laneUsd: s.settings.laneUsd > 0 ? Math.min(s.settings.laneUsd, s.cashLeft) : null, laneRange: lr }, now);
      }
      if (kind === "dip") return dipFork({ ...ctx, dipUsd: Math.min(s.settings.dipUsd, s.cashLeft), hi: s.hi, avgPx: s.held > 0 ? s.costBasis / s.held : 0 }, now);
      if (kind === "profit") return s.held > 0 ? profitFork(ctx, now) : null;
      if (kind === "gate") return s.settings.gate ? gateFork({ ...ctx, gate: s.settings.gate }, now) : null;
      if (kind === "finish-hold") return s.held > 0 ? finishHoldFork(ctx, now) : null;
      if (kind === "finish-lane") {
        if (!s.lane?.open) return null;
        const ro = s.lane.ro;
        return finishLaneFork({ ...ctx, value: ro?.value ?? s.lane.entryUsd, fees: s.lane.fees, onRoad: !!ro?.onRoad }, now);
      }
      if (kind === "lane" && s.lane?.open && s.lane.ro) {
        const l = s.lane;
        const ro = l.ro!;
        const share = stockShare(rangeAround(s.px, s.settings.width), s.px);
        const swapUsd = Math.abs(share - (ro.stock * s.px) / Math.max(0.01, ro.value)) * ro.value;
        const hoursLeft = Math.max(0, (s.endsAt - now) / 3_600_000);
        return laneFork({
          ...ctx,
          value: ro.value,
          swapUsd,
          estFees: feesPerHour(l.L, POOLS[s.settings.stock].feePerLDay) * hoursLeft,
          fees: l.fees,
          lastMoveAt: l.lastMoveAt,
          minIntervalSec: s.settings.minIntervalSec,
          now,
          free: freeMoves.current,
        });
      }
      return null;
    },
    [signCtx],
  );

  /* ── start ── */
  const start = useCallback(
    async (settings: ForkSettings, d: ModeDriver, opts: { drift?: number; wave?: boolean; gwei?: number; ethUsd?: number; freeMoves?: boolean; move1h?: number; move24?: number } = {}) => {
      driver.current = d;
      drift.current = opts.drift ?? 0;
      wave.current = !!opts.wave;
      freeMoves.current = !!opts.freeMoves;
      prior.current = sigmaPrior(opts.move1h ?? 0, opts.move24 ?? 0);
      if (opts.gwei) gasRef.current.gwei = opts.gwei;
      if (opts.ethUsd) gasRef.current.ethUsd = opts.ethUsd;
      game.current = freshGame();
      busy.current = false;
      S.current = { ...fresh(settings), status: "opening" };
      setSt(S.current);
      let px = 0;
      try {
        px = (await readPool(settings.stock)).px;
      } catch {
        say("bad", "Could not read the pool price. Nothing was sent.");
        commit((s) => ({ ...s, status: "done", endReason: "No price.", final: { line: "The ride did not start: no price. Nothing was sent.", keptLane: false } }));
        return;
      }
      const marketOpen = usMarketOpen(new Date());
      const now = Date.now();
      commit((s) => ({
        ...s,
        status: "countdown",
        px,
        prevPx: px,
        hi: px,
        series: [px],
        sigmaMin: prior.current,
        marketOpen,
        quiet: isQuiet(marketOpen, prior.current, 0) && !wave.current,
        startedAt: now + COUNTDOWN_MS,
        endsAt: now + COUNTDOWN_MS + settings.durationSec * 1000,
        lastForkAt: now + COUNTDOWN_MS,
      }));
      say("info", marketOpen || wave.current ? `The road follows ${tickerOf(settings.stock)} live. Forks are real trades.` : "Market quiet: game ride. The US market is closed, so the price barely moves and forks are rare.");
      setTimeout(() => {
        if (!S.current || S.current.status !== "countdown") return;
        const f = buildFork("opening", Date.now());
        commit((x) => ({ ...x, status: "riding", active: f, lastForkAt: Date.now() }));
      }, COUNTDOWN_MS);
    },
    [buildFork, commit, say],
  );

  /* ── branch moves ── */
  const closeLane = useCallback(
    async (why: string): Promise<boolean> => {
      const d = driver.current;
      const s = S.current;
      if (!d || !s?.lane?.open) return false;
      try {
        const c = await d.closeRoad(s.px);
        commit((x) => ({
          ...x,
          costs: x.costs + c.cost,
          // the stock a closed lane returns is held from here, valued at today's price
          held: x.held + c.got1,
          costBasis: x.costBasis + c.got1 * x.px,
          cashLeft: x.cashLeft + c.got0,
          txs: c.tx ? [...x.txs, c.tx] : x.txs,
          lpTxs: c.tx ? [...x.lpTxs, c.tx] : x.lpTxs,
          lane: x.lane ? { ...x.lane, open: false, feesCollected: x.lane.feesCollected + c.fees, fees: 0, costs: x.lane.costs + c.cost } : x.lane,
        }));
        say("good", `${why} Collected ${c.got0.toFixed(2)} USDC and ${c.got1.toPrecision(3)} ${tickerOf(s.settings.stock)}, with ${money(c.fees)} in fees.`, c.tx);
        return true;
      } catch (e) {
        say("bad", `The fee lane did not close: ${errText(e)}`);
        return false;
      }
    },
    [commit, say],
  );

  const openLane = useCallback(
    async (usd: number, useHeld: boolean) => {
      const d = driver.current!;
      const px = S.current!.px;
      const range = rangeAround(px, S.current!.settings.width);
      const o = await d.openRoad(range, usd, px, useHeld);
      commit((x) => ({
        ...x,
        costs: x.costs + o.cost,
        cashLeft: useHeld ? x.cashLeft : Math.max(0, x.cashLeft - o.pulledUsd),
        txs: o.tx ? [...x.txs, o.tx] : x.txs,
        lane: {
          range,
          L: o.L,
          in0: o.in0,
          in1: o.in1,
          entryUsd: x.lane && useHeld ? x.lane.entryUsd : o.in0 + o.in1 * px,
          costs: (x.lane && useHeld ? x.lane.costs : 0) + o.cost,
          fees: 0,
          feesAt: Date.now(),
          feesCollected: x.lane && useHeld ? x.lane.feesCollected : 0,
          openedAt: x.lane && useHeld ? x.lane.openedAt : Date.now(),
          onMs: x.lane && useHeld ? x.lane.onMs : 0,
          offSince: 0,
          lastMoveAt: useHeld ? Date.now() : 0,
          moves: (x.lane?.moves ?? 0) + (useHeld ? 1 : 0),
          open: true,
          ro: null,
        },
        // a moved lane takes in the stock the closed one returned
        ...(useHeld ? { held: 0, costBasis: 0 } : {}),
      }));
      say("good", `Fee lane open from $${range.lo.toFixed(2)} to $${range.hi.toFixed(2)}: ${o.in0.toFixed(2)} USDC and ${o.in1.toPrecision(3)} ${tickerOf(S.current!.settings.stock)}. Cost about ${money(o.cost)}.`, o.tx);
    },
    [commit, say],
  );

  const run = useCallback(
    async (f: Fork, i: number) => {
      const d = driver.current;
      const b = f.branches[i];
      const a = b.action;
      if (!d || a.k === "none" || a.k === "keepLane") return b.label;
      busy.current = true;
      commit((x) => ({ ...x, busy: b.label }));
      const t = tickerOf(S.current!.settings.stock);
      try {
        if (a.k === "buy") {
          const fl = await d.buy(a.usd, S.current!.px);
          commit((x) => ({
            ...x,
            held: x.held + fl.stock,
            costBasis: x.costBasis + fl.usd,
            spent: x.spent + fl.usd,
            cashLeft: Math.max(0, x.cashLeft - fl.usd),
            costs: x.costs + fl.cost,
            txs: fl.tx ? [...x.txs, fl.tx] : x.txs,
            swapTxs: fl.tx ? [...x.swapTxs, fl.tx] : x.swapTxs,
          }));
          say("good", `Bought ${fl.stock.toPrecision(3)} ${t} for ${money(fl.usd)} at $${fl.px.toFixed(2)}.`, fl.tx);
          return `Bought ${money(fl.usd)} at $${fl.px.toFixed(2)}`;
        }
        if (a.k === "sell") {
          const basis = S.current!.costBasis;
          const fl = await d.sell(null, S.current!.px);
          commit((x) => ({
            ...x,
            held: 0,
            costBasis: 0,
            received: x.received + fl.usd,
            cashLeft: x.cashLeft + fl.usd,
            costs: x.costs + fl.cost,
            txs: fl.tx ? [...x.txs, fl.tx] : x.txs,
            swapTxs: fl.tx ? [...x.swapTxs, fl.tx] : x.swapTxs,
          }));
          const net = fl.usd - basis;
          say("good", `Sold ${fl.stock.toPrecision(3)} ${t} for ${money(fl.usd)} at $${fl.px.toFixed(2)}.`, fl.tx);
          return `Sold for ${money(fl.usd)} (${money(net, true)} against what you paid)`;
        }
        if (a.k === "openLane") {
          await openLane(a.usd, false);
          return "Fee lane open";
        }
        if (a.k === "exitLane") {
          await closeLane("Fee lane closed.");
          return "Fee lane closed";
        }
        if (a.k === "moveLane") {
          if (!(await closeLane("Moving the fee lane."))) return "The lane did not move";
          await openLane(0, true);
          return "Fee lane moved";
        }
      } catch (e) {
        say("bad", `${b.label} did not go through: ${errText(e)} Nothing else changed.`);
        return `Did not go through: ${errText(e)}`;
      } finally {
        busy.current = false;
        commit((x) => ({ ...x, busy: null }));
        const h = await d.held().catch(() => null);
        if (h != null && S.current && !S.current.lane?.open) commit((x) => ({ ...x, held: h, costBasis: h > 0 ? x.costBasis : 0 }));
      }
      return b.label;
    },
    [closeLane, commit, openLane, say],
  );

  /** The car reached the split: `steer` is the branch it is in, or null between branches. */
  const choose = useCallback(
    async (forkId: string, steer: number | null) => {
      const s = S.current;
      if (!s?.active || s.active.id !== forkId) return;
      const f = s.active;
      const r = resolveFork(f, steer, s.settings.autopilot);
      const b = f.branches[r.index];
      const smartSteer = r.how === "steered" && b.smart;
      commit((x) => ({
        ...x,
        active: null,
        lastForkAt: Date.now(),
        hi: x.px,
        realForks: x.realForks + (f.kind === "opening" || f.kind.startsWith("finish") ? 0 : 1),
        gateDone: x.gateDone || f.kind === "gate",
        smartSteers: x.smartSteers + (smartSteer ? 1 : 0),
        forks: [...x.forks, { ...f, chosen: r.index, how: r.how }],
      }));
      say(b.action.k === "none" || b.action.k === "keepLane" ? "info" : "good", `${r.how === "steered" ? "You took" : r.how === "autopilot" ? "Autopilot took" : "No choice, so the default:"} ${b.label}.`);
      const result = await run(f, r.index);
      commit((x) => ({ ...x, forks: x.forks.map((y) => (y.id === f.id ? { ...y, result } : y)) }));
    },
    [commit, run, say],
  );

  /** The game's running stats, from the canvas, many times a second. */
  const reportGame = useCallback((g: GameStats) => {
    game.current = g;
  }, []);

  const setAutopilot = useCallback((v: boolean) => commit((x) => ({ ...x, settings: { ...x.settings, autopilot: v } })), [commit]);

  /** End now: straight to the finish forks. */
  const endNow = useCallback(
    (why = "You ended the ride.") => {
      const s = S.current;
      if (!s || s.status === "done" || s.status === "finishing") return;
      commit((x) => ({ ...x, status: "finishing", endReason: why, endsAt: Math.min(x.endsAt, Date.now()), active: x.active?.kind === "opening" ? x.active : null }));
    },
    [commit],
  );

  const finalize = useCallback(() => {
    const s = S.current!;
    const g = game.current;
    const fees = s.lane?.feesCollected ?? 0;
    const pts = Math.min(RIDE_POINTS_CAP, gamePoints(g.score) + decisionBonus(s.smartSteers));
    const keptLane = !!s.lane?.open;
    const t = tickerOf(s.settings.stock);
    const line = keptLane
      ? `Your fee lane stays open and earns while ${t} is in range. Find it on You and Money, with Withdraw.`
      : s.held > 0
        ? `You kept ${s.held.toPrecision(3)} ${t}. It goes home to your Base Account.`
        : s.spent > 0 || fees > 0 || s.lane
          ? "Everything is in USDC and goes home to your Base Account."
          : "No real trade this ride: a game ride.";
    commit((x) => ({ ...x, status: "done", game: g, points: pts, final: { line, keptLane }, active: null }));
  }, [commit]);

  const reset = useCallback(() => {
    S.current = null;
    driver.current = null;
    setSt(null);
  }, []);

  /* ── the price: the pool every 3 s ── */
  useEffect(() => {
    if (!st || st.status === "done" || st.status === "idle" || st.status === "opening") return;
    let dead = false;
    const stock = st.settings.stock;
    const t0 = Date.now();
    const read = async () => {
      try {
        const p = await readPool(stock);
        if (dead || !S.current) return;
        const sec = (Date.now() - t0) / 1000;
        const k = drift.current ? sec / 3 : 0;
        const px = p.px * (1 + drift.current * k * 0.002 + (wave.current ? qaWave(sec) : 0));
        commit((x) => {
          const series = [...x.series, px].slice(-200);
          const sigmaMin = sigmaPerMin(series, STEP_SEC, prior.current);
          return { ...x, prevPx: x.px, px, series, hi: Math.max(x.hi, px), sigmaMin, quiet: wave.current ? false : isQuiet(x.marketOpen, sigmaMin, series.length) };
        });
      } catch {}
    };
    const id = setInterval(read, STEP_SEC * 1000);
    return () => {
      dead = true;
      clearInterval(id);
    };
    // one poller per ride
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st?.startedAt, st?.status === "done"]);

  /* ── the rules, every second ── */
  useEffect(() => {
    if (!st || (st.status !== "riding" && st.status !== "finishing")) return;
    let last = Date.now();
    let feeAt = 0;
    const id = setInterval(async () => {
      const s = S.current;
      if (!s || (s.status !== "riding" && s.status !== "finishing")) return;
      const now = Date.now();
      const dt = now - last;
      last = now;
      commit((x) => ({ ...x, game: game.current }));

      // the fee lane: on or off its range, the fee counter, the readout
      if (s.lane?.open) {
        const l = s.lane;
        const on = s.px > l.range.lo && s.px < l.range.hi;
        if (now - feeAt > 10_000 && driver.current) {
          feeAt = now;
          const f = await driver.current.roadFees(s.px).catch(() => null);
          if (f != null) commit((x) => (x.lane ? { ...x, lane: { ...x.lane, fees: f, feesAt: Date.now() } } : x));
        }
        const ro = readout({ L: l.L, range: l.range, px: s.px, in0: l.in0, in1: l.in1, entryUsd: l.entryUsd, fees: l.fees + l.feesCollected, costs: l.costs });
        commit((x) => (x.lane ? { ...x, lane: { ...x.lane, ro, onMs: x.lane.onMs + (on ? dt : 0), offSince: on ? 0 : x.lane.offSince || now } } : x));
      }

      // a fork nobody reached (the tab was hidden, the canvas stalled): the default, after a while
      if (s.active && now - s.active.createdAt > gameFallbackMs) {
        void choose(s.active.id, null);
        return;
      }
      // the signs on the road ahead keep their numbers live: same fork, today's price
      if (s.active) {
        const live = buildFork(s.active.kind, s.active.createdAt);
        const id = s.active.id;
        if (live) commit((x) => (x.active?.id === id ? { ...x, active: { ...live, id, createdAt: x.active.createdAt } } : x));
        return;
      }
      if (busy.current) return;

      if (s.status === "riding" && now >= s.endsAt) {
        commit((x) => ({ ...x, status: "finishing", endReason: "The ride's time is up." }));
        return;
      }

      if (s.status === "finishing") {
        if (s.lane?.open && !s.forks.some((f) => f.kind === "finish-lane")) {
          const f = buildFork("finish-lane", now);
          if (f) return commit((x) => ({ ...x, active: f }));
        }
        if (!s.lane?.open && s.held > 0 && !s.forks.some((f) => f.kind === "finish-hold")) {
          const f = buildFork("finish-hold", now);
          if (f) return commit((x) => ({ ...x, active: f }));
        }
        finalize();
        return;
      }

      // a real fork?
      const laneOpen = !!s.lane?.open;
      const kind = nextForkKind({
        now,
        startedAt: s.startedAt,
        endsAt: s.endsAt,
        px: s.px,
        hi: s.hi,
        sigmaMin: s.sigmaMin,
        lastForkAt: s.lastForkAt,
        forks: s.realForks,
        open: !!s.active,
        // a fee lane rides on its own: no buys or sells beside it
        held: laneOpen ? 0 : s.held,
        costBasis: laneOpen ? 0 : s.costBasis,
        cashLeft: laneOpen ? 0 : s.cashLeft,
        dipUsd: s.settings.dipUsd,
        gwei: gasRef.current.gwei,
        ethUsd: gasRef.current.ethUsd,
        lane: s.lane ? { open: s.lane.open, onRoad: s.px > s.lane.range.lo && s.px < s.lane.range.hi, offSince: s.lane.offSince } : null,
        gate: s.settings.gate && !laneOpen ? { side: s.settings.gate.side, px: s.settings.gate.px, done: s.gateDone } : null,
        prevPx: s.prevPx,
      });
      if (!kind) return;
      const f = buildFork(kind, now);
      if (f) commit((x) => ({ ...x, active: f, lastForkAt: now }));
    }, 1000);
    return () => clearInterval(id);
  }, [st?.status, st?.startedAt, buildFork, choose, commit, finalize]);

  return { state: st, start, choose, reportGame, setAutopilot, endNow, reset };
}

export type ForkRide = ReturnType<typeof useForkRide>;
