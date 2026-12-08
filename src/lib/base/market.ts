"use client";
/**
 * Live market data from DexScreener's public pool API. For each stock the app
 * reads the deepest USDC pool on Base: price, liquidity, 24h volume, price
 * change and buy/sell counts. There is no order book here; nothing is invented.
 */
import { useEffect, useRef, useState } from "react";
import { STOCKS, STOCK_NAMES, USDC, isStock, type Stock } from "./config";

export interface Pool {
  name: Stock;
  mid: number;
  liquidity: number;
  vol: number;
  /** % price change */
  move5m: number;
  move1h: number;
  move24: number;
  buys5m: number;
  sells5m: number;
  dex: string;
  pair: string;
  url: string;
  at: number;
}

interface Pair {
  chainId: string;
  dexId: string;
  pairAddress: string;
  url: string;
  baseToken: { address: string };
  quoteToken: { address: string };
  priceUsd?: string;
  liquidity?: { usd?: number };
  volume?: { h24?: number };
  priceChange?: { m5?: number; h1?: number; h24?: number };
  txns?: { m5?: { buys: number; sells: number } };
}

let cache: { at: number; pools: Partial<Record<Stock, Pool>> } = { at: 0, pools: {} };
let running: Promise<Partial<Record<Stock, Pool>>> | null = null;
const REUSE_MS = 2500;
const STALE_MS = 30_000;

async function load(): Promise<Partial<Record<Stock, Pool>>> {
  const pools: Partial<Record<Stock, Pool>> = {};
  try {
    const rows = await Promise.all(
      STOCK_NAMES.map(async (name) => {
        const r = await fetch(`https://api.dexscreener.com/token-pairs/v1/base/${STOCKS[name]}`);
        return r.ok ? ([name, (await r.json()) as Pair[]] as const) : null;
      }),
    );
    for (const row of rows) {
      if (!row) continue;
      const [name, pairs] = row;
      const best = pairs
        .filter(
          (p) =>
            p.chainId === "base" &&
            p.baseToken.address.toLowerCase() === STOCKS[name].toLowerCase() &&
            p.quoteToken.address.toLowerCase() === USDC.toLowerCase(),
        )
        .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
      const mid = Number(best?.priceUsd);
      if (!best || !(mid > 0)) continue;
      pools[name] = {
        name,
        mid,
        liquidity: best.liquidity?.usd ?? 0,
        vol: best.volume?.h24 ?? 0,
        move5m: best.priceChange?.m5 ?? 0,
        move1h: best.priceChange?.h1 ?? 0,
        move24: best.priceChange?.h24 ?? 0,
        buys5m: best.txns?.m5?.buys ?? 0,
        sells5m: best.txns?.m5?.sells ?? 0,
        dex: best.dexId,
        pair: best.pairAddress,
        url: best.url,
        at: Date.now(),
      };
    }
  } catch {
    /* keep the last good read below */
  }
  const merged = { ...cache.pools, ...pools };
  for (const k of STOCK_NAMES) if (merged[k] && Date.now() - merged[k]!.at > STALE_MS) delete merged[k];
  cache = { at: Date.now(), pools: merged };
  return merged;
}

/** Every stock's deepest USDC pool. One request set at a time, briefly reused. */
export function fetchPools(): Promise<Partial<Record<Stock, Pool>>> {
  if (Date.now() - cache.at < REUSE_MS) return Promise.resolve(cache.pools);
  running ??= load().finally(() => {
    running = null;
  });
  return running;
}

/** Share of buys against sells over five minutes, in [-1, 1]. */
export const poolFlow = (p: Pool | null) => (p && p.buys5m + p.sells5m > 0 ? (p.buys5m - p.sells5m) / (p.buys5m + p.sells5m) : 0);

export interface MarketView {
  connected: boolean;
  market: Pool | null;
  mid: number;
  /** mids, oldest to newest, one per half second */
  series: number[];
  flow: number;
}

export function useMarketFeed(asset: string): MarketView {
  const [view, setView] = useState<MarketView>({ connected: false, market: null, mid: 0, series: [], flow: 0 });
  const pool = useRef<Pool | null>(null);
  useEffect(() => {
    let dead = false;
    let series: number[] = [];
    pool.current = null;
    setView({ connected: false, market: null, mid: 0, series: [], flow: 0 });
    const read = async () => {
      const all = await fetchPools();
      if (!dead) pool.current = (isStock(asset) && all[asset]) || null;
    };
    void read();
    const poll = setInterval(read, 3000);
    const tick = setInterval(() => {
      const p = pool.current;
      if (dead) return;
      if (!p) return setView((v) => (v.connected ? { ...v, connected: false, mid: 0 } : v));
      series = [...series, p.mid].slice(-240);
      setView({ connected: true, market: p, mid: p.mid, series, flow: poolFlow(p) });
    }, 500);
    return () => {
      dead = true;
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [asset]);
  return view;
}
