"use client";
/**
 * QA RIDE · localhost only, for walking the ride screens without a wallet.
 *
 * Every ride in the product is live. To check the Ready screen, the in-ride
 * HUD, the rail gates and the result on a development machine (where there is
 * no wallet and the region check fails closed), `?qa=1` on localhost runs the
 * same ride engine with its paper executor: fills at the live pool price, the
 * same budget books as a live ride, no wallet, no transaction, nothing sent
 * anywhere. It is never offered on any other host.
 *
 * `?qa=1&qafail=price` (or budget, eth, quote) makes every paper buy fail
 * with that reason, to check how a refused trade reads on the road.
 * `?qa=1&qadrift=up` (or down) walks the paper price 0.5% every 3 seconds
 * once the ride holds stock, to check the road's mood, take profit and stop.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { RideEngine, PaperExecutor, type Band, type ExecResult, type Executor, type Rails, type RideState } from "@/lib/ride/engine";
import type { MarketView } from "@/lib/base/market";
import type { RealSnapshot } from "@/lib/ride/useLiveBridge";

export function qaAllowed(): boolean {
  if (typeof location === "undefined") return false;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  return local && new URLSearchParams(location.search).get("qa") === "1";
}

const QA_FAIL: Record<string, string> = {
  price: "Buy did not go through: Quote refused: 3.4% worse than the pool price. Nothing was sent.",
  budget: "Buy did not go through: Ride budget used up: $0.40 left, under the $1 floor.",
  eth: "Buy did not go through: Not enough ETH for network fees in your ride account. Nothing was sent.",
  quote: "Buy did not go through: No route right now: 404",
};

/** The paper executor, slowed to a believable swap time so "Buying..." shows. */
function qaExecutor(budgetUsd: number): Executor {
  const paper = new PaperExecutor(30, budgetUsd);
  const fail = typeof location !== "undefined" ? QA_FAIL[new URLSearchParams(location.search).get("qafail") ?? ""] : undefined;
  const wait = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 1400));
  const tx = () => `0x${Array.from({ length: 64 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("")}`;
  return {
    kind: "paper",
    cash: () => paper.cash(),
    open: async (s, u, m): Promise<ExecResult> => (fail ? wait({ ok: false, error: fail }) : wait({ ...(await paper.open(s, u, m)), txid: tx() })),
    close: async (m): Promise<ExecResult> => wait({ ...(await paper.close(m)), txid: tx() }),
  };
}

export function useQaRide(feed: MarketView, rails: Rails, budgetUsd: number) {
  const [state, setState] = useState<RideState | null>(null);
  const [armed, setArmed] = useState(false);
  const [hold, setHold] = useState<{ busy: boolean; error: string | null } | null>(null);
  const ended = useRef<RideEngine | null>(null);
  const engine = useRef<RideEngine | null>(null);
  const setTargetRef = useRef<((side: number) => void) | null>(null);
  const flattenRef = useRef<(() => void) | null>(null);
  const crashRef = useRef<(() => void) | null>(null);
  const realRef = useRef<RealSnapshot | null>(null);
  // the QA price: the live mid, walked by ?qadrift while the ride holds stock
  const drift = useRef({ dir: 0, k: 0, at: 0 });
  useEffect(() => {
    const d = new URLSearchParams(location.search).get("qadrift");
    drift.current.dir = d === "up" ? 1 : d === "down" ? -1 : 0;
  }, []);
  const [, bump] = useState(0);
  useEffect(() => {
    if (!armed || !drift.current.dir) return;
    const id = setInterval(() => {
      const e = engine.current;
      if (e && e.state.size > 0) {
        drift.current.k += 1;
        bump((x) => x + 1);
      }
    }, 3000);
    return () => clearInterval(id);
  }, [armed]);
  const mid = feed.mid ? feed.mid * (1 + drift.current.dir * drift.current.k * 0.005) : 0;
  const feedRef = useRef({ ...feed, mid });
  feedRef.current = { ...feed, mid };

  const start = useCallback(() => {
    const e = new RideEngine(qaExecutor(budgetUsd), rails);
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
        ended.current = e;
        setHold(s.heldAtEnd ? { busy: false, error: null } : null);
        setTargetRef.current = null;
        flattenRef.current = null;
        crashRef.current = null;
        engine.current = null;
        setArmed(false);
      }
    });
    realRef.current = null;
    e.start();
    engine.current = e;
    setTargetRef.current = (side) => e.setTarget((side > 0 ? 1 : 0) as Band);
    flattenRef.current = () => void e.end(feedRef.current.mid, "rider");
    crashRef.current = () => e.crash();
    setArmed(true);
  }, [rails, budgetUsd]);

  const disarm = useCallback(() => {
    const e = engine.current;
    if (e && e.state.status === "riding") void e.end(feedRef.current.mid, "rider");
    engine.current = null;
    setTargetRef.current = null;
    flattenRef.current = null;
    crashRef.current = null;
    setArmed(false);
  }, []);

  useEffect(() => {
    const e = engine.current;
    if (!e || e.state.status !== "riding" || !mid) return;
    void e.tick(mid, "player");
  }, [feed.series, mid]);

  // a throttled move goes as soon as its turn comes
  useEffect(() => {
    if (!armed) return;
    const id = setInterval(() => {
      const e = engine.current;
      if (e && e.state.status === "riding" && feedRef.current.mid) void e.tick(feedRef.current.mid, "player");
    }, 1000);
    return () => clearInterval(id);
  }, [armed]);

  // the ride ended holding stock: Keep holding or Sell, as a live ride
  const keep = useCallback(() => {
    ended.current?.keepHeld();
    setHold(null);
  }, []);
  const sell = useCallback(() => {
    const e = ended.current;
    if (!e) return;
    setHold({ busy: true, error: null });
    void e.sellHeld(feedRef.current.mid).then((ok) => setHold(ok ? null : { busy: false, error: "The sell did not go through." }));
  }, []);

  return { armed, start, disarm, state, mid, refs: { setTargetRef, flattenRef, crashRef, realRef }, hold: hold ? { ...hold, keep, sell } : null };
}
