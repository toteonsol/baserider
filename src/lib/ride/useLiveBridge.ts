"use client";
/**
 * The live bridge: a ride's spot swaps on Base, in two steps.
 *
 *   approve()           "Approve and ride": one Base Account approval (the
 *                       ride budget as a spend permission that ends with the
 *                       ride window). Nothing trades yet: the Ready screen
 *                       shows what was approved and waits for Start.
 *   start()             Start: the engine is built on that approval and the
 *                       ride's clock starts. Lane changes route in through
 *                       setTargetRef (+1 HOLD, 0 or -1 CASH).
 *   cancelApproval()    "Not now" on the Ready screen: the permission is
 *                       revoked by the ride account, no popup.
 *   flattenRef()        Exit: end the ride (no sale; a held position asks
 *                       Keep holding or Sell: hold)
 *   crashRef()          a crash in the game: counted, never a trade
 *   close               after the ride: everything in the ride account goes
 *                       home to the Base Account and the permission is revoked
 *
 * In the ride, the ride account (the Base Account's Sub Account) sends every
 * swap with no popup.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { RideEngine, DEFAULT_RAILS, type Band, type Rails, type RideState } from "./engine";
import { BaseExecutor } from "./baseExecutor";
import { closeRide, errLine, openRide, type OpenStep, type RideClose, type RideGrant } from "./rideAccount";
import { clampBudget } from "./budget";
import { needsGasTopUp } from "@/lib/cup/gate";
import { DEFAULT_BUDGET_USD, PAYMASTER_URL, USDC_DECIMALS } from "@/lib/base/config";
import { GAS_TOPUP_ETH } from "./budget";
import { Passenger, readSignal } from "./passenger";
import { pushRideTx, takeRideTxids } from "./session";
import { useMarketFeed } from "@/lib/base/market";
import { isStock } from "@/lib/base/config";
import { useWallet } from "@/lib/wallet/base";
import { setRideAsset } from "@/lib/game/liveFeed";
import { setRideAddress } from "./session";
import { saveReceipt, type Receipt } from "./receipts";
import { submitLiveRide } from "@/lib/game/backend";
import { radio } from "@/lib/radio";
import { logActivity } from "@/lib/activity";

export type DriveMode = "turbo" | "passenger";
export interface RealSnapshot {
  volume: number;
  fees: number;
  fills: number;
  pnl: number;
  feesInPnl?: boolean;
  last: string | null;
  note?: string | null;
  asset?: string;
}

/** The approved ride, before Start. */
export interface Approved {
  grant: RideGrant;
  stock: string;
  /** the budget the permission allows, dollars */
  budget: number;
  /** the budget the rider chose, dollars */
  asked: number;
}

/** A ride must start with this much of its approval window left (the timer, plus time to sell and send home). */
export const START_MARGIN_SEC = 120;

/** How long the engine may run on a grant that ends at `endsAt`: the ride length, or less if the approval is running out. */
export function rideSecondsLeft(endsAt: number, durationSec: number, now = Date.now()): number {
  return Math.min(durationSec, Math.floor((endsAt - now) / 1000) - START_MARGIN_SEC);
}

export function useLiveBridge(asset: string) {
  const wallet = useWallet();
  const feed = useMarketFeed(asset);
  const [armed, setArmed] = useState(false);
  const [mode, setMode] = useState<DriveMode>("turbo");
  const [rails, setRails] = useState<Rails>(DEFAULT_RAILS);
  const [state, setState] = useState<RideState | null>(null);
  const [armError, setArmError] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [budgetUsd, setBudgetRaw] = useState(DEFAULT_BUDGET_USD);
  const setBudget = useCallback((v: number) => setBudgetRaw(clampBudget(v)), []);
  const [armStep, setArmStep] = useState<OpenStep | null>(null);
  const [approved, setApproved] = useState<Approved | null>(null);
  /** the live ride's budget: what it may still spend */
  const [account, setAccount] = useState<{ budget: number; left: number; endsAt: number } | null>(null);
  const [close, setClose] = useState<RideClose | null>(null);
  const engine = useRef<RideEngine | null>(null);
  const passenger = useRef(new Passenger());
  /** the ride ended holding stock: Keep holding or Sell (null when there is nothing to choose) */
  const [hold, setHold] = useState<{ busy: boolean; error: string | null } | null>(null);
  const holdRef = useRef<{ keep: () => void; sell: () => Promise<void> } | null>(null);
  const settled = useRef<RideEngine | null>(null);

  const setTargetRef = useRef<((side: number) => void) | null>(null);
  const flattenRef = useRef<(() => void) | null>(null);
  const crashRef = useRef<(() => void) | null>(null);
  const realRef = useRef<RealSnapshot | null>(null);
  const feedRef = useRef(feed);
  feedRef.current = feed;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [sitOut, setSitOutState] = useState(false);
  const sitOutRef = useRef(false);
  const setSitOut = useCallback((v: boolean) => {
    sitOutRef.current = v;
    setSitOutState(v);
    if (v) engine.current?.setTarget(0);
    radio(
      v
        ? { kind: "tip", tone: "info", title: "Sitting out", body: "If you hold stock, the ride sells it. New lanes will not trade until you tap Back in." }
        : { kind: "tip", tone: "good", title: "Back in", body: "Lane changes can trade again." },
    );
  }, []);

  useEffect(() => setRideAsset(asset), [asset]);

  // live trading is region checked on the server; unknown counts as blocked
  const [region, setRegion] = useState<{ country: string | null; blocked: boolean; checked: boolean }>({ country: null, blocked: true, checked: false });
  useEffect(() => {
    fetch("/api/geo", { cache: "no-store" })
      .then((r) => r.json())
      .then((g: { country: string | null; blocked: boolean }) => setRegion({ country: g.country, blocked: g.blocked !== false, checked: true }))
      .catch(() => setRegion({ country: null, blocked: true, checked: true }));
  }, []);

  const topUp = needsGasTopUp({ paymaster: !!PAYMASTER_URL, rideEth: wallet.ride.eth });
  const ready = {
    wallet: wallet.canRide,
    gas: !topUp || (wallet.eth ?? 0) >= GAS_TOPUP_ETH,
    usdc: (wallet.usdc ?? 0) >= rails.clipUsd,
  };
  const canArm = ready.wallet && ready.gas && ready.usdc && !!feed.market && !region.blocked;

  /** Approve: one Base Account approval. The ride waits on the Ready screen for Start. */
  const approve = useCallback(async () => {
    setArmError("");
    if (region.blocked) return setArmError("Live riding isn't available in your region.");
    const m = feedRef.current.market;
    if (!m || !isStock(m.name)) return setArmError("Waiting for the live pool price.");
    if (wallet.kind !== "base" || !wallet.owner || !wallet.sub) return setArmError("Riding needs Base Account. Sign in with Base first.");
    if (rails.clipUsd > budgetUsd) return setArmError("Each buy is bigger than the budget.");
    let sawGas = false;
    let gasSent = false;
    try {
      const grant = await openRide({
        owner: wallet.owner,
        sub: wallet.sub,
        budgetUsd,
        durationSec: rails.durationSec,
        onStep: (st) => {
          if (st === "gas") sawGas = true;
          else if (sawGas) gasSent = true;
          setArmStep(st);
        },
      });
      setArmStep(null);
      setClose(null);
      setApproved({ grant, stock: m.name, budget: Number(grant.budget) / 10 ** USDC_DECIMALS, asked: budgetUsd });
    } catch (err) {
      const msg = errLine(err);
      setArmStep(null);
      void wallet.refresh();
      const gasNote = gasSent ? " The gas top-up already landed and stays in your ride account for next time." : "";
      setArmError(
        (err as { code?: number })?.code === 4001 || /reject|denied|declin|closed/i.test(msg)
          ? `You closed the Coinbase window before approving. The ride did not start and no USDC moved.${gasNote}`
          : `The ride did not start: ${msg}${gasNote}`,
      );
    }
  }, [wallet, rails, region, budgetUsd]);

  /** "Not now" on the Ready screen: revoke the approval with no popup. */
  const cancelApproval = useCallback(() => {
    const a = approved;
    setApproved(null);
    if (a) void closeRide(a.grant).finally(() => void wallet.refresh());
  }, [approved, wallet]);

  /** Start: build the engine on the approval and start the ride's clock. False when the approval ran out. */
  const start = useCallback((): boolean => {
    const a = approved;
    if (!a || !wallet.owner) return false;
    const grant = a.grant;
    const secs = rideSecondsLeft(grant.endsAt, rails.durationSec);
    if (secs < 60) {
      setApproved(null);
      setArmError("Your approval has nearly run out, so this ride did not start. Approve again for a fresh one.");
      void closeRide(grant);
      return false;
    }
    const stock = a.stock;
    if (!isStock(stock)) return false;
    const owner: string = wallet.owner;
    const rideRails = { ...rails, durationSec: secs };
    setApproved(null);
    const budget = a.budget;
    setAccount({ budget, left: budget, endsAt: grant.endsAt });
    const exec = new BaseExecutor(grant, stock, (cashLeft) => setAccount({ budget, left: Math.max(0, cashLeft), endsAt: grant.endsAt }));
    const e = new RideEngine(exec, rideRails);
    let seen = 0;
    const autopilot = modeRef.current === "passenger";
    // the ride's end: everything goes home, the permission is revoked, the receipt is saved and posted
    const settle = (s: RideState) => {
      if (settled.current === e) return;
      settled.current = e;
      setHold(null);
      // the ride account sends everything home and revokes the permission: no popup
      setClose({ status: "closing", usdc: 0, stocks: [], tx: null, revoked: false, endsAt: grant.endsAt });
      void closeRide(grant)
        .then(setClose)
        .catch((err) => setClose({ status: "failed", usdc: 0, stocks: [], tx: null, revoked: false, endsAt: grant.endsAt, error: errLine(err) }))
        .finally(() => void wallet.refresh());
      const rec = saveReceipt(s, { asset: stock, mode: "live", autopilot, rails: e.rails, owner, lastMid: feedRef.current.mid });
      setReceipt(rec);
      logActivity({ owner, kind: "ride", route: "passkey", receipt: rec });
      if (s.fills.length) {
        submitLiveRide({
          owner,
          mode: autopilot ? "passenger" : "drive",
          asset: stock,
          volume: s.volume,
          fees: s.fees,
          pnl: rec.net,
          fills: s.fills.length,
          txids: takeRideTxids(),
        });
      }
    };
    holdRef.current = {
      keep: () => {
        e.keepHeld();
        settle(e.state);
      },
      sell: async () => {
        setHold({ busy: true, error: null });
        const sold = await e.sellHeld(feedRef.current.mid);
        if (sold) settle(e.state);
        else setHold({ busy: false, error: e.state.lastBlock ? `${e.state.lastBlock.title}. ${e.state.lastBlock.line}` : "The sell did not go through." });
      },
    };
    e.subscribe((s) => {
      setState(s);
      // collect every fill's tx before a final submit can take the trail
      for (; seen < s.fills.length; seen++) pushRideTx(s.fills[seen].txid);
      if (s.status === "ended" && engine.current === e) {
        // nothing sells by itself at the end: a ride still holding asks Keep holding or Sell first
        if (s.heldAtEnd) setHold({ busy: false, error: null });
        else settle(s);
      }
      const f = s.fills[s.fills.length - 1];
      realRef.current = {
        volume: s.volume,
        fees: s.fees,
        fills: s.fills.length,
        // realised net already carries the closes' fees; open fees ride in `fees`
        pnl: s.realized + (s.size ? s.size * (feedRef.current.mid - s.entryPx) : 0),
        feesInPnl: false,
        asset: stock,
        last: f ? `${f.action === "close" ? "sold" : "bought"} @ ${f.px.toFixed(2)}` : null,
        note: s.pending ? (s.pending === "buy" ? "buying on Base" : "selling on Base") : s.lastBlock ? s.lastBlock.title : null,
      };
    });
    takeRideTxids(); // a fresh trail for this ride
    setReceipt(null);
    setRideAddress(owner);
    passenger.current = new Passenger();
    e.start();
    engine.current = e;
    sitOutRef.current = false;
    setSitOutState(false);
    setTargetRef.current = (side: number) => {
      if (modeRef.current === "passenger") return; // the autopilot steers
      if (sitOutRef.current) return; // sitting out: lanes don't trade
      e.setTarget((side > 0 ? 1 : 0) as Band);
    };
    flattenRef.current = () => {
      void e.end(feedRef.current.mid, "rider");
    };
    crashRef.current = () => e.crash();
    setArmed(true);
    return true;
  }, [approved, wallet, rails]);

  const disarm = useCallback(async () => {
    const e = engine.current;
    if (e && e.state.status === "riding") await e.end(feedRef.current.mid, "rider");
    // leaving the result without choosing: Keep holding (the stock goes home, no sale)
    if (hold && !hold.busy) holdRef.current?.keep();
    engine.current = null;
    setTargetRef.current = null;
    flattenRef.current = null;
    crashRef.current = null;
    setArmed(false);
    void wallet.refresh();
  }, [wallet, hold]);

  // the heartbeat: every feed sample ticks the engine (rails, stop, reconcile)
  useEffect(() => {
    const e = engine.current;
    if (!e || e.state.status !== "riding" || !feed.mid) return;
    // after a declined swap the autopilot waits a minute before asking again
    if (mode === "passenger" && !sitOutRef.current && Date.now() - e.declinedAt > 60_000) {
      const sig = readSignal(feed.series, feed.flow);
      const want = passenger.current.decide(sig.signal, e.state.band);
      if (want !== e.state.target) e.setTarget(want);
    }
    void e.tick(feed.mid, mode === "passenger" ? "passenger" : "player");
  }, [feed.series, feed.mid, feed.flow, mode]);

  // a throttled move (one trade every few seconds) goes as soon as its turn
  // comes, even if the price feed is quiet
  useEffect(() => {
    if (!armed) return;
    const id = setInterval(() => {
      const e = engine.current;
      if (e && e.state.status === "riding" && e.state.target !== e.state.band && !e.state.busy && feedRef.current.mid)
        void e.tick(feedRef.current.mid, modeRef.current === "passenger" ? "passenger" : "player");
    }, 1000);
    return () => clearInterval(id);
  }, [armed]);

  // a ride the rails ended (timer, max loss) leaves live mode cleanly
  useEffect(() => {
    if (armed && state?.status === "ended") {
      setTargetRef.current = null;
      flattenRef.current = null;
      crashRef.current = null;
      engine.current = null;
      setArmed(false);
      void wallet.refresh();
    }
  }, [armed, state?.status, wallet]);

  // leaving the screen ends the ride; a held position stays in the ride account (Money moves it home)
  useEffect(
    () => () => {
      const e = engine.current;
      if (e && e.state.status === "riding") void e.end(feedRef.current.mid, "left");
    },
    [],
  );

  /** Live controls from the cockpit (work in both drive modes). */
  const closeNow = useCallback(() => engine.current?.setTarget(0), []);
  const tuneRails = useCallback((r: Partial<Rails>) => {
    setRails((cur) => ({ ...cur, ...r }));
    engine.current?.setRails(r);
  }, []);

  return {
    feed,
    sitOut,
    setSitOut,
    closeNow,
    tuneRails,
    wallet,
    receipt,
    dismissReceipt: () => setReceipt(null),
    armed,
    approve,
    approved,
    cancelApproval,
    start,
    disarm,
    canArm,
    ready,
    armError,
    armStep,
    budgetUsd,
    setBudget,
    account,
    close,
    region,
    mode,
    setMode,
    rails,
    setRails,
    state,
    signal: readSignal(feed.series, feed.flow),
    refs: { setTargetRef, flattenRef, crashRef, realRef },
    /** the ride ended holding stock: the rider's choice */
    hold: hold ? { ...hold, keep: () => holdRef.current?.keep(), sell: () => void holdRef.current?.sell() } : null,
  };
}

export type LiveBridge = ReturnType<typeof useLiveBridge>;
