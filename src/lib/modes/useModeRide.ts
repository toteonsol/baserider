"use client";
/**
 * useModeRide · one experimental mode ride, from Start to the end choice.
 *
 *   range   open a road (a Slipstream position) around the price; every tick
 *           reads the pool, the live fees and the readout, and runs the
 *           Smart Drive rule (range.ts smartDrive): max loss exits, off the
 *           road waits, then exits or recenters only when the recenter costs
 *           no more than the fees it is likely to earn
 *   miles   distance owes cents of stock; batched buys go at the minimum
 *           size, spaced out, within the cap (drive.ts)
 *   gates   buy and sell gates on the road ahead fill when the price
 *           touches them
 *
 * The end of a ride never sells by itself: the rider chooses Keep or Sell
 * (and for a road, Keep it earning or Close). The ride's money moves through
 * a ModeDriver: live (the ride account on Base) or paper (localhost QA).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Stock } from "@/lib/base/config";
import { POOLS, type ModeId } from "./config";
import type { ModeDriver } from "./drivers";
import { readPool } from "./lpChain";
import {
  feesPerHour,
  ghostCenter,
  rangeAround,
  readout,
  recenterCost,
  smartDrive,
  stockShare,
  type OffRoad,
  type Range,
  type Readout,
} from "./range";
import {
  addMeters,
  avgPrice,
  freshMiles,
  gateError,
  milesBought,
  milesBuyNow,
  milesFailed,
  milesSpeed,
  nextHit,
  MILES_DEFAULT,
  type Gate,
  type MilesRule,
  type MilesState,
} from "./drive";
import { decisionPoints } from "./points";

export interface ModeSettings {
  mode: Exclude<ModeId, "convoy">;
  stock: Stock;
  budgetUsd: number;
  durationSec: number;
  /** range: half-width of the road */
  width: number;
  autopilot: boolean;
  offRoad: OffRoad;
  offRoadSec: number;
  minIntervalSec: number;
  maxLossUsd: number;
  /** gates: dollars per buy gate */
  gateUsd: number;
}

export interface LogLine {
  at: number;
  tone: "good" | "info" | "warn" | "bad";
  text: string;
  tx?: string | null;
}

export interface RoadState {
  range: Range;
  L: number;
  in0: number;
  in1: number;
  entryUsd: number;
  costs: number;
  fees: number;
  feesCollected: number;
  openedAt: number;
  onMs: number;
  offSince: number;
  lastRecenterAt: number;
  recenters: number;
  wiseHolds: number;
  ro: Readout | null;
  /** the Smart Drive's last word */
  drive: string;
  /** Smart Drive off: the off-road choice is ready and waits for the rider's tap */
  ask: "exit" | "recenter" | null;
  open: boolean;
}

export interface ModeRideState {
  status: "idle" | "opening" | "riding" | "busy" | "ending" | "choose" | "done";
  settings: ModeSettings;
  px: number;
  series: number[];
  ghost: number;
  startedAt: number;
  endsAt: number;
  log: LogLine[];
  road: RoadState | null;
  miles: MilesState;
  throttle: number;
  smartMiles: boolean;
  gates: Gate[];
  /** stock this ride bought through miles and gates, whole tokens */
  held: number;
  spent: number;
  received: number;
  costs: number;
  /** average price over the ride, for the miles decision points */
  rideAvg: number;
  endReason: string;
  /** when the ride stopped riding (the end choice opened) */
  endedAt: number;
  points: number;
  txs: string[];
  /** LI.FI swaps (miles, gates, sells): the Cup checks these as trades */
  swapTxs: string[];
  /** collect transactions (Range Rider fees, scored by the Cup server) */
  lpTxs: string[];
  final: { kept: boolean; sold: boolean; line: string; onRoadShare: number } | null;
}

const fresh = (s: ModeSettings): ModeRideState => ({
  status: "idle",
  settings: s,
  px: 0,
  series: [],
  ghost: 0,
  startedAt: 0,
  endsAt: 0,
  log: [],
  road: null,
  miles: freshMiles(),
  throttle: 0.4,
  smartMiles: true,
  gates: [],
  held: 0,
  spent: 0,
  received: 0,
  costs: 0,
  rideAvg: 0,
  endReason: "",
  endedAt: 0,
  points: 0,
  txs: [],
  swapTxs: [],
  lpTxs: [],
  final: null,
});

const errText = (e: unknown) => ((e as { shortMessage?: string })?.shortMessage || (e instanceof Error ? e.message : String(e))).split("\n")[0].slice(0, 300);

export function useModeRide() {
  const [st, setSt] = useState<ModeRideState | null>(null);
  const S = useRef<ModeRideState | null>(null);
  const driver = useRef<ModeDriver | null>(null);
  const busy = useRef(false);
  const drift = useRef(0);
  const pxSum = useRef({ n: 0, sum: 0 });
  const prevPx = useRef(0);
  const milesRule = useRef<MilesRule>(MILES_DEFAULT);
  const gasRef = useRef({ gwei: 0.006, ethUsd: 1470 });
  /** QA only (?qacheap=1): moves cost nothing, so a recenter can be watched */
  const freeMoves = useRef(false);

  const commit = useCallback((f: (s: ModeRideState) => ModeRideState) => {
    if (!S.current) return;
    S.current = f(S.current);
    setSt(S.current);
  }, []);
  const say = useCallback((tone: LogLine["tone"], text: string, tx?: string | null) => commit((s) => ({ ...s, log: [...s.log.slice(-30), { at: Date.now(), tone, text, tx }] })), [commit]);

  /* ── start ── */
  const start = useCallback(
    async (settings: ModeSettings, d: ModeDriver, opts: { drift?: number; gwei?: number; ethUsd?: number; freeMoves?: boolean } = {}) => {
      driver.current = d;
      drift.current = opts.drift ?? 0;
      freeMoves.current = !!opts.freeMoves;
      if (opts.gwei) gasRef.current.gwei = opts.gwei;
      if (opts.ethUsd) gasRef.current.ethUsd = opts.ethUsd;
      milesRule.current = { ...MILES_DEFAULT, capUsd: settings.budgetUsd };
      pxSum.current = { n: 0, sum: 0 };
      const now = Date.now();
      S.current = { ...fresh(settings), status: "opening", startedAt: now, endsAt: now + settings.durationSec * 1000 };
      setSt(S.current);
      let px = 0;
      try {
        px = (await readPool(settings.stock)).px;
      } catch {
        say("bad", "Could not read the pool price. Nothing was sent.");
        commit((s) => ({ ...s, status: "done", endReason: "no price" }));
        return;
      }
      prevPx.current = px;
      commit((s) => ({ ...s, px, series: [px], ghost: px }));
      if (settings.mode === "range") {
        const range = rangeAround(px, settings.width);
        say("info", `Opening a road from $${range.lo.toFixed(2)} to $${range.hi.toFixed(2)} with up to $${settings.budgetUsd.toFixed(2)}.`);
        try {
          const o = await d.openRoad(range, settings.budgetUsd, px, false);
          // what went in, at the price it went in; costs are counted once, in costs
          const entryUsd = o.in0 + o.in1 * px;
          commit((s) => ({
            ...s,
            status: "riding",
            startedAt: Date.now(),
            endsAt: Date.now() + settings.durationSec * 1000,
            costs: s.costs + o.cost,
            txs: o.tx ? [...s.txs, o.tx] : s.txs,
            road: {
              range,
              L: o.L,
              in0: o.in0,
              in1: o.in1,
              entryUsd,
              costs: o.cost,
              fees: 0,
              feesCollected: 0,
              openedAt: Date.now(),
              onMs: 0,
              offSince: 0,
              lastRecenterAt: 0,
              recenters: 0,
              wiseHolds: 0,
              ro: null,
              drive: "On the road and earning fees.",
              ask: null,
              open: true,
            },
          }));
          say("good", `On the road: ${o.in0.toFixed(2)} USDC and ${o.in1.toPrecision(3)} stock in the pool. Opening cost about $${o.cost.toFixed(3)}.`, o.tx);
        } catch (e) {
          say("bad", `The road did not open: ${errText(e)}`);
          commit((s) => ({ ...s, status: "done", endReason: "open failed" }));
        }
        return;
      }
      commit((s) => ({ ...s, status: "riding", startedAt: Date.now(), endsAt: Date.now() + settings.durationSec * 1000 }));
      say("info", settings.mode === "miles" ? "Drive. Every 100 m owes 10 cents of stock; buys go in batches of $1." : "Drop a buy gate below the price or a sell gate above it.");
    },
    [commit, say],
  );

  /* ── range: open, close, recenter ── */
  const closeRange = useCallback(
    async (why: string): Promise<boolean> => {
      const d = driver.current;
      const s = S.current;
      if (!d || !s?.road?.open) return false;
      try {
        const c = await d.closeRoad(s.px);
        commit((x) => ({
          ...x,
          costs: x.costs + c.cost,
          txs: c.tx ? [...x.txs, c.tx] : x.txs,
          lpTxs: c.tx ? [...x.lpTxs, c.tx] : x.lpTxs,
          road: x.road ? { ...x.road, open: false, feesCollected: x.road.feesCollected + c.fees, fees: 0, costs: x.road.costs + c.cost } : x.road,
        }));
        say("info", `${why} Collected ${c.got0.toFixed(2)} USDC and ${c.got1.toPrecision(3)} stock, of which $${c.fees.toFixed(5)} was fees.`, c.tx);
        // what the ride holds now, so the end choice never says "all USDC" while stock is left
        const held = await d.held().catch(() => null);
        if (held != null) commit((x) => ({ ...x, held }));
        return true;
      } catch (e) {
        say("bad", `The road did not close: ${errText(e)}`);
        return false;
      }
    },
    [commit, say],
  );

  const recenter = useCallback(
    async (center?: number) => {
      const d = driver.current;
      const s = S.current;
      if (!d || !s?.road || busy.current) return;
      busy.current = true;
      commit((x) => ({ ...x, status: "busy" }));
      try {
        if (s.road.open && !(await closeRange("Recentering."))) return;
        const px = S.current!.px;
        const range = rangeAround(center && center > 0 ? center : px, s.settings.width);
        if (!(px > range.lo && px < range.hi)) {
          say("warn", "That center leaves the price off the new road. Recentering on the price instead.");
        }
        const r2 = px > range.lo && px < range.hi ? range : rangeAround(px, s.settings.width);
        const o = await d.openRoad(r2, s.settings.budgetUsd, px, true);
        commit((x) => ({
          ...x,
          costs: x.costs + o.cost,
          txs: o.tx ? [...x.txs, o.tx] : x.txs,
          road: x.road
            ? { ...x.road, range: r2, L: o.L, in0: o.in0, in1: o.in1, costs: x.road.costs + o.cost, open: true, ask: null, offSince: 0, lastRecenterAt: Date.now(), recenters: x.road.recenters + 1, fees: 0 }
            : x.road,
        }));
        say("good", `New road from $${r2.lo.toFixed(2)} to $${r2.hi.toFixed(2)}.`, o.tx);
        const held = await d.held().catch(() => null);
        if (held != null) commit((x) => ({ ...x, held }));
      } catch (e) {
        say("bad", `Recenter did not go through: ${errText(e)}`);
      } finally {
        busy.current = false;
        commit((x) => ({ ...x, status: x.status === "busy" ? "riding" : x.status }));
      }
    },
    [closeRange, commit, say],
  );

  /** Exit to USDC: close the road and sell the stock it returned. Used by max loss and the off-road "exit" choice. */
  const exitToUsdc = useCallback(
    async (why: string) => {
      const d = driver.current;
      if (!d || busy.current) return;
      busy.current = true;
      commit((x) => ({ ...x, status: "busy" }));
      try {
        if (S.current?.road?.open) await closeRange(why);
        const held = await d.held();
        commit((x) => ({ ...x, held }));
        if (held > 0) {
          const f = await d.sell(held, S.current!.px);
          commit((x) => ({ ...x, held: 0, received: x.received + f.usd, costs: x.costs + f.cost, txs: f.tx ? [...x.txs, f.tx] : x.txs, swapTxs: f.tx ? [...x.swapTxs, f.tx] : x.swapTxs }));
          say("info", `Sold ${f.stock.toPrecision(3)} stock for $${f.usd.toFixed(2)}.`, f.tx);
        }
      } catch (e) {
        say("bad", `Exit did not finish: ${errText(e)}`);
      } finally {
        busy.current = false;
        commit((x) => ({ ...x, status: "choose", endReason: why, endedAt: x.endedAt || Date.now() }));
      }
    },
    [closeRange, commit, say],
  );

  /* ── gates ── */
  const placeGate = useCallback(
    (side: "buy" | "sell", px: number): string | null => {
      const s = S.current;
      if (!s || s.status === "done") return "The ride is over.";
      const err = gateError(side, px, s.px);
      if (err) return err;
      if (s.gates.filter((g) => g.status === "open").length >= 4) return "Four gates at a time.";
      const g: Gate = { id: Math.random().toString(36).slice(2, 8), side, px, usd: s.settings.gateUsd, status: "open", placedAt: Date.now(), fromPx: s.px };
      commit((x) => ({ ...x, gates: [...x.gates, g] }));
      return null;
    },
    [commit],
  );
  const cancelGate = useCallback((id: string) => commit((x) => ({ ...x, gates: x.gates.map((g) => (g.id === id && g.status === "open" ? { ...g, status: "cancelled" } : g)) })), [commit]);

  const fillGate = useCallback(
    async (g: Gate) => {
      const d = driver.current;
      if (!d || busy.current) return;
      busy.current = true;
      commit((x) => ({ ...x, gates: x.gates.map((y) => (y.id === g.id ? { ...y, status: "filling" } : y)) }));
      try {
        const s = S.current!;
        if (g.side === "sell" && s.held <= 0) throw new Error("Nothing to sell yet: a sell gate sells what this ride bought.");
        const f = g.side === "buy" ? await d.buy(g.usd, s.px) : await d.sell(s.held, s.px);
        commit((x) => ({
          ...x,
          held: g.side === "buy" ? x.held + f.stock : Math.max(0, x.held - f.stock),
          spent: g.side === "buy" ? x.spent + f.usd : x.spent,
          received: g.side === "sell" ? x.received + f.usd : x.received,
          costs: x.costs + f.cost,
          txs: f.tx ? [...x.txs, f.tx] : x.txs, swapTxs: f.tx ? [...x.swapTxs, f.tx] : x.swapTxs,
          gates: x.gates.map((y) => (y.id === g.id ? { ...y, status: "filled", filledPx: f.px, tx: f.tx ?? undefined } : y)),
        }));
        say("good", `${g.side === "buy" ? "Buy" : "Sell"} gate filled at $${f.px.toFixed(2)}: ${f.stock.toPrecision(3)} stock for $${f.usd.toFixed(2)}.`, f.tx);
      } catch (e) {
        commit((x) => ({ ...x, gates: x.gates.map((y) => (y.id === g.id ? { ...y, status: "failed", error: errText(e) } : y)) }));
        say("bad", `Gate did not fill: ${errText(e)}`);
      } finally {
        busy.current = false;
      }
    },
    [commit, say],
  );

  /* ── miles ── */
  const setThrottle = useCallback((t: number) => commit((x) => ({ ...x, throttle: Math.min(1, Math.max(0, t)), smartMiles: false })), [commit]);
  const setSmartMiles = useCallback((v: boolean) => commit((x) => ({ ...x, smartMiles: v })), [commit]);
  const milesBuy = useCallback(
    async (usd: number) => {
      const d = driver.current;
      if (!d || busy.current) return;
      busy.current = true;
      try {
        const f = await d.buy(usd, S.current!.px);
        commit((x) => ({
          ...x,
          miles: milesBought(x.miles, f.usd, f.stock, Date.now()),
          held: x.held + f.stock,
          spent: x.spent + f.usd,
          costs: x.costs + f.cost,
          txs: f.tx ? [...x.txs, f.tx] : x.txs, swapTxs: f.tx ? [...x.swapTxs, f.tx] : x.swapTxs,
        }));
        say("good", `Miles bought ${f.stock.toPrecision(3)} stock for $${f.usd.toFixed(2)} at $${f.px.toFixed(2)}.`, f.tx);
      } catch (e) {
        commit((x) => ({ ...x, miles: milesFailed(x.miles, Date.now()) }));
        say("bad", `Miles buy did not go through: ${errText(e)}`);
      } finally {
        busy.current = false;
      }
    },
    [commit, say],
  );

  /* ── Range Rider settings mid-ride ── */
  const setDrive = useCallback(
    (p: Partial<Pick<ModeSettings, "autopilot" | "offRoad" | "offRoadSec" | "maxLossUsd">>) => commit((x) => ({ ...x, settings: { ...x.settings, ...p } })),
    [commit],
  );

  /* ── the end: never sells by itself ── */
  const end = useCallback(
    (why: string) => {
      const s = S.current;
      if (!s || s.status === "choose" || s.status === "done" || s.status === "ending") return;
      // max loss on a road already exits through exitToUsdc; anything else waits for the rider's choice
      commit((x) => ({ ...x, status: "choose", endReason: why, endedAt: x.endedAt || Date.now() }));
    },
    [commit],
  );

  /** The rider's end choice. keep: road stays earning / stock goes home. sell: close the road and/or sell the stock. */
  const finish = useCallback(
    async (choice: "keep" | "close" | "sell") => {
      const d = driver.current;
      const s = S.current;
      if (!d || !s || busy.current) return;
      busy.current = true;
      commit((x) => ({ ...x, status: "ending" }));
      let line = "";
      try {
        if (s.road?.open && (choice === "close" || choice === "sell")) await closeRange("Closing the road.");
        if (choice === "sell") {
          const held = await d.held();
          if (held > 0) {
            const f = await d.sell(null, S.current!.px);
            commit((x) => ({ ...x, received: x.received + f.usd, held: 0, costs: x.costs + f.cost, txs: f.tx ? [...x.txs, f.tx] : x.txs, swapTxs: f.tx ? [...x.swapTxs, f.tx] : x.swapTxs }));
            say("info", `Sold ${f.stock.toPrecision(3)} stock for $${f.usd.toFixed(2)}.`, f.tx);
          }
          line = "Sold to USDC. Everything goes home to your Base Account.";
        } else if (choice === "close") line = "Road closed. The USDC and stock it returned go home to your Base Account.";
        else
          line = s.road?.open
            ? "Your road stays open and keeps earning while the price is on it. Find it on You and Money, with Withdraw."
            : s.held > 0
              ? "Kept. Your stock goes home to your Base Account."
              : "Everything is in USDC and goes home to your Base Account.";
      } catch (e) {
        line = `Not finished: ${errText(e)} What is left goes home to your Base Account.`;
      } finally {
        busy.current = false;
        const x = S.current!;
        const onRoadShare = x.road ? Math.min(1, x.road.onMs / Math.max(1, (x.endedAt || Date.now()) - x.road.openedAt)) : 0;
        const pts = decisionPoints({
          mode: x.settings.mode,
          onRoadShare,
          wiseHolds: x.road?.wiseHolds,
          gatesFilled: x.gates.filter((g) => g.status === "filled").length,
          milesAvg: avgPrice(x.miles),
          rideAvg: pxSum.current.n ? pxSum.current.sum / pxSum.current.n : 0,
        });
        commit((y) => ({ ...y, status: "done", points: pts, final: { kept: choice === "keep", sold: choice === "sell", line, onRoadShare } }));
      }
    },
    [closeRange, commit, say],
  );

  const reset = useCallback(() => {
    S.current = null;
    driver.current = null;
    setSt(null);
  }, []);

  /* ── the heartbeat: the pool price every 3 s, the rules every second ── */
  useEffect(() => {
    if (!st || st.status === "done" || st.status === "idle") return;
    let dead = false;
    const stock = st.settings.stock;
    const read = async () => {
      try {
        const p = await readPool(stock);
        if (dead || !S.current) return;
        const k = drift.current ? (Date.now() - S.current.startedAt) / 3000 : 0;
        const px = p.px * (1 + drift.current * k * 0.002);
        pxSum.current = { n: pxSum.current.n + 1, sum: pxSum.current.sum + px };
        commit((x) => {
          const series = [...x.series, px].slice(-120);
          return { ...x, px, series, ghost: ghostCenter(series), rideAvg: pxSum.current.sum / pxSum.current.n };
        });
      } catch {}
    };
    void read();
    const id = setInterval(read, 3000);
    return () => {
      dead = true;
      clearInterval(id);
    };
    // one poller per ride
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st?.startedAt, st?.status === "done"]);

  useEffect(() => {
    if (!st || (st.status !== "riding" && st.status !== "busy")) return;
    let last = Date.now();
    let feeAt = 0;
    const id = setInterval(async () => {
      const s = S.current;
      if (!s || (s.status !== "riding" && s.status !== "busy")) return;
      const now = Date.now();
      const dt = (now - last) / 1000;
      last = now;
      const prev = prevPx.current;
      prevPx.current = s.px;
      if (now >= s.endsAt && s.status === "riding") return end("The ride's time is up.");

      if (s.settings.mode === "range" && s.road) {
        const r = s.road;
        const on = r.open && s.px > r.range.lo && s.px < r.range.hi;
        // the live fees, every 10 s (a collect called as the ride account, never sent)
        if (r.open && now - feeAt > 10_000 && driver.current) {
          feeAt = now;
          const f = await driver.current.roadFees(s.px).catch(() => null);
          if (f != null) commit((x) => (x.road ? { ...x, road: { ...x.road, fees: f } } : x));
        }
        const ro = r.open ? readout({ L: r.L, range: r.range, px: s.px, in0: r.in0, in1: r.in1, entryUsd: r.entryUsd, fees: r.fees + r.feesCollected, costs: r.costs }) : null;
        commit((x) =>
          x.road
            ? { ...x, road: { ...x.road, ro, onMs: x.road.onMs + (on ? dt * 1000 : 0), offSince: on ? 0 : x.road.offSince || (r.open ? now : 0) } }
            : x,
        );
        if (!r.open || busy.current || s.status !== "riding" || !ro) return;
        const hoursLeft = Math.max(0, (s.endsAt - now) / 3_600_000);
        const share = stockShare(rangeAround(s.px, s.settings.width), s.px);
        const swapUsd = Math.abs(share - (ro.stock * s.px) / Math.max(0.01, ro.value)) * ro.value;
        const cost = freeMoves.current ? 0 : recenterCost({ swapUsd, gwei: gasRef.current.gwei, ethUsd: gasRef.current.ethUsd });
        const estFees = feesPerHour(r.L, POOLS[s.settings.stock].feePerLDay) * hoursLeft;
        const act = smartDrive({
          now,
          onRoad: on,
          offSince: S.current!.road!.offSince,
          offRoadSec: s.settings.offRoadSec,
          offRoad: s.settings.offRoad,
          autopilot: s.settings.autopilot,
          lastRecenterAt: r.lastRecenterAt,
          minIntervalSec: s.settings.minIntervalSec,
          cost,
          estFees,
          net: ro.net,
          maxLossUsd: s.settings.maxLossUsd,
        });
        if (act.why !== r.drive) commit((x) => (x.road ? { ...x, road: { ...x.road, drive: act.why, wiseHolds: x.road.wiseHolds + (act.kind === "hold" && /costs about/.test(act.why) && !/costs about/.test(r.drive) ? 1 : 0) } } : x));
        const maxLoss = act.kind === "exit" && ro.net <= -s.settings.maxLossUsd;
        // max loss always acts; the off-road choice acts by itself only with Smart Drive on, otherwise it asks
        if (act.kind === "exit" && (maxLoss || s.settings.autopilot)) {
          say("warn", act.why);
          void exitToUsdc(act.why);
        } else if (act.kind === "recenter" && s.settings.autopilot) {
          say("info", act.why);
          // the Smart Drive line when the price fits on a road around it, else the price itself
          const g = rangeAround(s.ghost, s.settings.width);
          void recenter(s.ghost > 0 && s.px > g.lo && s.px < g.hi ? s.ghost : s.px);
        } else if (act.kind === "exit" || act.kind === "recenter") {
          commit((x) => (x.road && !x.road.ask ? { ...x, road: { ...x.road, ask: act.kind as "exit" | "recenter" } } : x));
        } else if (r.ask && on) commit((x) => (x.road ? { ...x, road: { ...x.road, ask: null } } : x));
        return;
      }

      if (s.settings.mode === "miles") {
        let throttle = s.throttle;
        if (s.smartMiles && s.ghost > 0) {
          // Smart Drive: slower when the price runs above its own recent line, faster below it
          const gap = (s.px - s.ghost) / s.ghost;
          throttle = Math.min(1, Math.max(0.1, 0.5 - gap * 150));
        }
        const v = milesSpeed(throttle);
        commit((x) => ({ ...x, throttle, miles: addMeters(x.miles, v * dt, milesRule.current) }));
        // max loss: stop buying when what miles bought is down more than the rider allows
        const down = S.current!.spent - S.current!.held * s.px;
        if (down >= s.settings.maxLossUsd) {
          if (!/Max loss/.test(s.log.at(-1)?.text ?? "")) say("warn", `Max loss of $${s.settings.maxLossUsd.toFixed(2)} reached on what miles bought. Miles stop buying.`);
          return end("Max loss reached. Nothing more is bought.");
        }
        const buy = milesBuyNow(S.current!.miles, now, milesRule.current);
        if (buy > 0 && !busy.current) void milesBuy(buy);
        return;
      }

      if (s.settings.mode === "gates") {
        const down = s.spent - s.received - s.held * s.px;
        if (down >= s.settings.maxLossUsd) return end("Max loss reached. Open gates were cancelled.");
        const g = nextHit(s.gates, prev || s.px, s.px);
        if (g && !busy.current) void fillGate(g);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [st?.status, st?.startedAt, commit, end, exitToUsdc, fillGate, milesBuy, recenter, say]);

  return { state: st, start, recenter, placeGate, cancelGate, setThrottle, setSmartMiles, setDrive, end, finish, reset, exitToUsdc };
}

export type ModeRide = ReturnType<typeof useModeRide>;
