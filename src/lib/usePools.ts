"use client";
/**
 * usePools: every tokenized stock's live Base pool (price, 24h move), refreshed
 * every 15s. Read-only market data for display; trading code reads its own.
 */
import { useEffect, useState } from "react";
import { fetchPools, type Pool } from "@/lib/base/market";
import type { Stock } from "@/lib/base/config";

export function usePools(everyMs = 15_000): Partial<Record<Stock, Pool>> {
  const [pools, setPools] = useState<Partial<Record<Stock, Pool>>>({});
  useEffect(() => {
    let dead = false;
    const read = () => fetchPools().then((p) => !dead && setPools(p)).catch(() => {});
    void read();
    const id = setInterval(read, everyMs);
    return () => {
      dead = true;
      clearInterval(id);
    };
  }, [everyMs]);
  return pools;
}

/** "TSLAc" reads as "TSLA" on screen */
export const tickerOf = (s: string) => s.replace(/c$/, "");
