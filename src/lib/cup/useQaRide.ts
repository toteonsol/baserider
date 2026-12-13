"use client";
/**
 * QA RIDE · localhost only, for walking the ride screens without a wallet.
 *
 * Every ride in the product is live. To check the in-ride HUD, the rail gates
 * and the result screen on a development machine (where there is no wallet
 * and the region check fails closed), `?qa=1` on localhost runs the same ride
 * engine with its paper executor: fills at the live pool price, no wallet, no
 * transaction, nothing sent anywhere. It is never offered on any other host.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { RideEngine, PaperExecutor, type Band, type Rails, type RideState } from "@/lib/ride/engine";
import type { MarketView } from "@/lib/base/market";
import type { RealSnapshot } from "@/lib/ride/useLiveBridge";

export function qaAllowed(): boolean {
  if (typeof location === "undefined") return false;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  return local && new URLSearchParams(location.search).get("qa") === "1";
}

export function useQaRide(feed: MarketView, rails: Rails) {
  const [state, setState] = useState<RideState | null>(null);
  const [armed, setArmed] = useState(false);
  const engine = useRef<RideEngine | null>(null);
  const setTargetRef = useRef<((side: number) => void) | null>(null);
  const flattenRef = useRef<(() => void) | null>(null);
  const realRef = useRef<RealSnapshot | null>(null);
  const feedRef = useRef(feed);
  feedRef.current = feed;

  const arm = useCallback(() => {
    const e = new RideEngine(new PaperExecutor(30), rails);
    e.subscribe((s) => {
      setState(s);
      const f = s.fills.at(-1);
      realRef.current = {
        volume: s.volume,
        fees: s.fees,
        fills: s.fills.length,
        pnl: s.realized + (s.size ? s.size * (feedRef.current.mid - s.entryPx) : 0),
        feesInPnl: false,
        asset: feedRef.current.market?.name,
        last: f ? `${f.action === "close" ? "sold" : "bought"} @ ${f.px.toFixed(2)}` : null,
        note: null,
      };
      if (s.status === "ended") {
        setTargetRef.current = null;
        flattenRef.current = null;
        engine.current = null;
        setArmed(false);
      }
    });
    realRef.current = null;
    e.start();
    engine.current = e;
    setTargetRef.current = (side) => e.setTarget((side > 0 ? 1 : side < 0 ? -1 : 0) as Band);
    flattenRef.current = () => void e.end(feedRef.current.mid, "rider");
    setArmed(true);
  }, [rails]);

  const disarm = useCallback(() => {
    const e = engine.current;
    if (e && e.state.status === "riding") void e.end(feedRef.current.mid, "rider");
    engine.current = null;
    setTargetRef.current = null;
    flattenRef.current = null;
    setArmed(false);
  }, []);

  useEffect(() => {
    const e = engine.current;
    if (!e || e.state.status !== "riding" || !feed.mid) return;
    void e.tick(feed.mid, "player");
  }, [feed.series, feed.mid]);

  return { armed, arm, disarm, state, refs: { setTargetRef, flattenRef, realRef } };
}
