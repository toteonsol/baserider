"use client";
/**
 * The live bridge: RIDE, SURFER and PULSE drive spot swaps on Base.
 *
 *   setTargetRef(side)  a lane changed: +1 buy, 0 flat, -1 sell
 *   flattenRef()        the run ended: ask to sell
 *   realRef             what really happened
 *
 * Every swap is confirmed in the rider's own wallet. Practice (not armed)
 * leaves the refs unset, so no money is involved.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { RideEngine, DEFAULT_RAILS, type Band, type Rails, type RideState } from "./engine";
import { BaseExecutor } from "./baseExecutor";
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

export function useLiveBridge(asset: string) {
  const wallet = useWallet();
  const feed = useMarketFeed(asset);
  const [armed, setArmed] = useState(false);
  const [mode, setMode] = useState<DriveMode>("turbo");
  const [rails, setRails] = useState<Rails>(DEFAULT_RAILS);
  const [state, setState] = useState<RideState | null>(null);
  const [armError, setArmError] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const engine = useRef<RideEngine | null>(null);
  const passenger = useRef(new Passenger());

  const setTargetRef = useRef<((side: number) => void) | null>(null);
  const flattenRef = useRef<(() => void) | null>(null);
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
        ? { kind: "tip", tone: "info", title: "Sitting out", body: "If you hold stock, your wallet will ask you to sell it. New lanes will not swap until you tap Back in." }
        : { kind: "tip", tone: "good", title: "Back in", body: "Lane changes can swap again." },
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

  const ready = {
    wallet: !!wallet.owner,
    gas: (wallet.eth ?? 0) >= 0.00005,
    usdc: (wallet.usdc ?? 0) >= rails.clipUsd,
  };
  const canArm = ready.wallet && ready.gas && ready.usdc && !!feed.market && !region.blocked;

  /** Arm: build the engine and publish the refs the worlds call. */
  const arm = useCallback(async () => {
    setArmError("");
    if (region.blocked) return setArmError("Live trading is not available in your region. Practice is open to everyone.");
    const m = feedRef.current.market;
    if (!m || !isStock(m.name)) return setArmError("Waiting for the live pool price.");
    if (!wallet.owner) return setArmError("Connect your wallet in Money first.");
    const owner: string = wallet.owner;
    const exec = new BaseExecutor(wallet.owner, m.name);
    const e = new RideEngine(exec, rails);
    let seen = 0;
    const autopilot = modeRef.current === "passenger";
    e.subscribe((s) => {
      setState(s);
      // collect every fill's tx before a final submit can take the trail
      for (; seen < s.fills.length; seen++) {
        const f = s.fills[seen];
        pushRideTx(f.txid);
        const fmtPx = f.px.toLocaleString("en-US", { maximumFractionDigits: 2 });
        const result = f.pnl != null ? ` · ${f.pnl >= 0 ? "+" : "−"}$${Math.abs(f.pnl).toFixed(2)}` : "";
        radio({
          kind: "ride",
          tone: f.action === "close" ? (f.pnl != null && f.pnl < 0 ? "warn" : "good") : "info",
          title: `${f.action === "close" ? "Sold" : "Bought"} ${f.size.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${m.name} @ ${fmtPx}${f.action === "close" ? result : ""}`,
          body: `${f.reason === "stop" ? "Stop" : f.reason === "take" ? "Take profit" : autopilot ? "Passenger" : "You"} · $${f.notional.toFixed(2)} swapped on Base`,
          asset: m.name,
          tx: f.txid,
        });
      }
      if (s.status === "ended" && engine.current === e) {
        const rec = saveReceipt(s, { asset: m.name, mode: "live", autopilot, rails: e.rails, owner, lastMid: feedRef.current.mid });
        setReceipt(rec);
        logActivity({ owner, kind: "ride", route: "passkey", receipt: rec });
        radio({
          kind: "ride",
          tone: rec.net >= 0 ? "good" : "warn",
          title: `${s.endReason === "end" ? "Timer · " : s.endReason === "loss-limit" ? "Max loss · " : ""}${autopilot ? "Passenger" : "Your"} ride on ${m.name} ended: ${rec.net >= 0 ? "+" : "−"}$${Math.abs(rec.net).toFixed(2)} · receipt ready`,
          body: s.size
            ? `You still hold ${Math.abs(s.size).toFixed(6)} ${m.name}: the sell did not go through. Sell it from Money.`
            : `${rec.trades} round trips, $${Math.round(rec.volume)} volume, about $${rec.fees.toFixed(2)} gas. Every swap is on the receipt.`,
          asset: m.name,
          tx: rec.fills.find((x) => x.txid)?.txid,
        });
        if (rec.trades >= 3 && rec.net < 0)
          radio({ kind: "tip", tone: "info", title: "Tip: every round trip costs money", body: "Pool fees, slippage and gas apply to each buy and sell. Hold a lane longer, or stay flat." });
        if (s.fills.length) {
          submitLiveRide({
            owner,
            mode: autopilot ? "passenger" : "drive",
            asset: m.name,
            volume: s.volume,
            fees: s.fees,
            pnl: rec.net,
            fills: s.fills.length,
            txids: takeRideTxids(),
          });
        }
      }
      const f = s.fills[s.fills.length - 1];
      realRef.current = {
        volume: s.volume,
        fees: s.fees,
        fills: s.fills.length,
        // realised net already carries the closes' fees; open fees ride in `fees`
        pnl: s.realized + (s.size ? s.size * (feedRef.current.mid - s.entryPx) : 0),
        feesInPnl: false,
        asset: m.name,
        last: f ? `${f.action === "close" ? "sold" : "bought"} @ ${f.px.toFixed(2)}` : null,
        note: s.busy ? "confirm in your wallet…" : s.lastError || null,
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
      e.setTarget((side > 0 ? 1 : side < 0 ? -1 : 0) as Band);
    };
    flattenRef.current = () => {
      void e.end(feedRef.current.mid, "rider");
    };
    setArmed(true);
  }, [wallet.owner, rails, region]);

  const disarm = useCallback(async () => {
    const e = engine.current;
    if (e && e.state.status === "riding") await e.end(feedRef.current.mid, "rider");
    engine.current = null;
    setTargetRef.current = null;
    flattenRef.current = null;
    setArmed(false);
    void wallet.refresh();
  }, [wallet]);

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

  // a ride the rails ended (timer, max loss) leaves live mode cleanly, so the
  // receipt shows and the cockpit is ready for the next one
  useEffect(() => {
    if (armed && state?.status === "ended") {
      setTargetRef.current = null;
      flattenRef.current = null;
      engine.current = null;
      setArmed(false);
      void wallet.refresh();
    }
  }, [armed, state?.status, wallet]);

  // leaving the screen asks to sell (closing the tab cannot: your wallet must sign)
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
    arm,
    disarm,
    canArm,
    ready,
    armError,
    region,
    mode,
    setMode,
    rails,
    setRails,
    state,
    signal: readSignal(feed.series, feed.flow),
    refs: { setTargetRef, flattenRef, realRef },
  };
}

export type LiveBridge = ReturnType<typeof useLiveBridge>;
