"use client";
/**
 * THE SMALLEST FAIR BUY · riders may hold about $10, so buys start at $1. On
 * the setup sheet this asks for real quotes (the same server route and the
 * same checks a live buy uses) at a few small sizes and reports the smallest
 * that passes the price check, so a too-small size shows up in setup instead
 * of failing mid-ride. Read-only GETs; nothing is signed or sent.
 */
import { useEffect, useState } from "react";
import { MAX_PRICE_GAP, USDC_DECIMALS, type Stock } from "@/lib/base/config";
import { getQuote, priceGap } from "@/lib/base/swap";

const SIZES = [1, 2, 5, 10];
const TTL = 5 * 60_000;
const cache = new Map<Stock, { at: number; min: number | null; note: string }>();
const PROBE_FROM = "0x000000000000000000000000000000000000dEaD";

export interface MinBuy {
  checking: boolean;
  /** smallest size (dollars) that gets a fair quote now; null when unknown */
  min: number | null;
  note: string;
}

async function probe(stock: Stock, from: string): Promise<{ min: number | null; note: string }> {
  for (const usd of SIZES) {
    const req = { side: "buy" as const, stock, amount: BigInt(usd) * BigInt(10 ** USDC_DECIMALS), from };
    try {
      const q = await getQuote(req);
      if ((await priceGap(q, req)) <= MAX_PRICE_GAP) return { min: usd, note: "" };
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      // a region refusal or a network error says nothing about size
      if (/region|fetch|network/i.test(m)) return { min: null, note: "" };
    }
  }
  return { min: null, note: `No fair quote for buys up to $${SIZES.at(-1)} right now. A buy may be refused mid-ride.` };
}

export function useMinBuy(stock: Stock, from: string | null, on: boolean): MinBuy {
  const [v, setV] = useState<MinBuy>({ checking: false, min: null, note: "" });
  useEffect(() => {
    if (!on) return;
    const hit = cache.get(stock);
    if (hit && Date.now() - hit.at < TTL) return setV({ checking: false, min: hit.min, note: hit.note });
    let dead = false;
    setV({ checking: true, min: null, note: "" });
    void probe(stock, from ?? PROBE_FROM).then((r) => {
      cache.set(stock, { at: Date.now(), ...r });
      if (!dead) setV({ checking: false, ...r });
    });
    return () => {
      dead = true;
    };
  }, [stock, from, on]);
  return v;
}
