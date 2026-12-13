"use client";
/**
 * useRideFlow · from "Ride a stock" to the road. Every ride is live:
 *
 *   open(stock)  the ride setup sheet opens on that stock
 *   gate         what stands between the rider and a live ride (rideGate)
 *   go()         does the gate's one action: sign in with Base, open Money,
 *                or "Approve and ride" (arm the live bridge); the road opens
 *                once the bridge is armed
 *   minBuy       the smallest buy that gets a fair quote on this stock now
 *
 * The take-profit and stop rails get plain defaults the first time the sheet
 * opens (rise 2%, fall 1.5%), shown and editable before every ride.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { LiveBridge } from "@/lib/ride/useLiveBridge";
import { PAYMASTER_URL, isStock, type Stock } from "@/lib/base/config";
import { useMinBuy } from "@/lib/ride/useMinBuy";
import { tickerOf } from "@/lib/usePools";
import { setRideAsset } from "@/lib/game/liveFeed";
import { setLiveSession } from "@/lib/game/rideLog";
import { rideGate, type Gate } from "./gate";
import { qaAllowed } from "./useQaRide";

export const DEFAULT_TAKE_PCT = 2;
export const DEFAULT_STOP_PCT = 1.5;

export function useRideFlow({
  bridge,
  asset,
  setAsset,
  onRoad,
  onMoney,
}: {
  bridge: LiveBridge;
  asset: string;
  setAsset: (s: string) => void;
  /** open the world; qa = the localhost paper ride */
  onRoad: (qa: boolean) => void;
  onMoney: () => void;
}) {
  const [sheet, setSheet] = useState(false);
  const [pending, setPending] = useState(false);
  const [qa, setQa] = useState(false);
  const defaulted = useRef(false);
  useEffect(() => setQa(qaAllowed()), []);

  const w = bridge.wallet;
  const stock = (isStock(asset) ? asset : "TSLAc") as Stock;
  const minBuy = useMinBuy(stock, w.sub, sheet && !bridge.region.blocked && bridge.region.checked);
  const gate: Gate = rideGate({
    kind: w.kind,
    owner: w.owner,
    sub: w.sub,
    connecting: !!w.busy,
    region: bridge.region,
    eth: w.eth,
    usdc: w.usdc,
    rideEth: w.ride.eth,
    paymaster: !!PAYMASTER_URL,
    clipUsd: bridge.rails.clipUsd,
    budgetUsd: bridge.budgetUsd,
    minBuy: minBuy.min,
    ticker: tickerOf(stock),
    priceReady: !!bridge.feed.market && bridge.feed.market.name === asset,
    armed: bridge.armed,
  });

  const open = useCallback(
    (stock?: string) => {
      if (stock && isStock(stock) && !bridge.armed) {
        setAsset(stock);
        setRideAsset(stock);
      }
      if (!defaulted.current) {
        defaulted.current = true;
        if (bridge.rails.takePct === 0) bridge.setRails({ ...bridge.rails, takePct: DEFAULT_TAKE_PCT, stopPct: DEFAULT_STOP_PCT });
      }
      setSheet(true);
    },
    [bridge, setAsset],
  );

  const go = useCallback(() => {
    if (gate.action === "signin") return void w.signIn();
    if (gate.action === "money") {
      setSheet(false);
      return onMoney();
    }
    if (gate.action === "arm") {
      setPending(true);
      void bridge.arm();
    }
  }, [gate.action, w, bridge, onMoney]);

  // the road opens once the bridge is armed; an arm error keeps the sheet open
  useEffect(() => {
    if (!pending) return;
    if (bridge.armed) {
      setPending(false);
      setSheet(false);
      setLiveSession(Date.now());
      onRoad(false);
    } else if (bridge.armError) setPending(false);
  }, [pending, bridge.armed, bridge.armError, onRoad]);

  const goQa = useCallback(() => {
    if (!qa) return;
    setSheet(false);
    setLiveSession(Date.now());
    onRoad(true);
  }, [qa, onRoad]);

  return { sheet, open, close: () => setSheet(false), gate, go, pending, qa, goQa, stock: asset as Stock, minBuy };
}

export type RideFlow = ReturnType<typeof useRideFlow>;
