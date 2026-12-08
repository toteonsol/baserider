"use client";
/**
 * Road conditions: what the pool under you is doing right now, in plain words.
 *   swing    the high to low range of the prices seen in the last two minutes
 *   weather  CALM, CHOPPY or STORM, judged against your stop and the cost of
 *            a round trip
 */
import { useEffect, useState } from "react";
import { fetchPools, type Pool } from "./base/market";

export type Weather = "calm" | "choppy" | "storm";

export interface Conditions {
  swingPct: number;
  weather: Weather;
  headline: string;
  advice: string;
}

/** Assumed cost of one buy and one sell (fees and slippage), in percent. */
const ROUND_TRIP_PCT = 0.6;

export function readConditions({ series, stopPct, flow }: { series: number[]; stopPct: number; flow: number }): Conditions | null {
  const mid = series[series.length - 1];
  if (!mid || series.length < 20) return null;
  const swingPct = ((Math.max(...series) - Math.min(...series)) / mid) * 100;
  const weather: Weather = swingPct >= stopPct * 0.6 ? "storm" : swingPct < ROUND_TRIP_PCT ? "choppy" : "calm";
  const headline =
    weather === "storm"
      ? `Storm · ${swingPct.toFixed(2)}% swing`
      : weather === "choppy"
        ? `Quiet · ${swingPct.toFixed(2)}% swing`
        : `Moving · ${swingPct.toFixed(2)}% swing`;
  const advice =
    weather === "storm"
      ? `Swings this size can reach your ${stopPct}% stop quickly. Sit out until it settles, or widen the stop.`
      : weather === "choppy"
        ? `The price is moving less than a round trip costs (about ${ROUND_TRIP_PCT}%). Staying flat costs nothing.`
        : `${flow >= 0 ? "Buys" : "Sells"} lead the pool over five minutes. That can turn at any moment.`;
  return { swingPct, weather, headline, advice };
}

export function useRoads(): Pool[] {
  const [roads, setRoads] = useState<Pool[]>([]);
  useEffect(() => {
    let dead = false;
    const read = () => fetchPools().then((p) => !dead && setRoads(Object.values(p)));
    void read();
    const t = setInterval(read, 15_000);
    return () => {
      dead = true;
      clearInterval(t);
    };
  }, []);
  return roads;
}

/** Up to two stocks worth a look instead of `current`, with the reason. */
export function betterRoads(roads: Pool[], current: string): { name: string; why: string }[] {
  const cur = roads.find((r) => r.name === current);
  if (!cur) return [];
  const out: { name: string; why: string }[] = [];
  const k = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}k`);
  const deeper = roads.filter((r) => r.name !== current && r.liquidity > cur.liquidity * 2).sort((a, b) => b.liquidity - a.liquidity)[0];
  if (deeper) out.push({ name: deeper.name, why: `deeper pool: ${k(deeper.liquidity)} against ${k(cur.liquidity)}` });
  const mover = roads.filter((r) => r.name !== current && r.name !== deeper?.name).sort((a, b) => Math.abs(b.move24) - Math.abs(a.move24))[0];
  if (mover && Math.abs(mover.move24) > Math.abs(cur.move24) + 1) out.push({ name: mover.name, why: `moved ${mover.move24.toFixed(1)}% in 24h against ${cur.move24.toFixed(1)}%` });
  return out;
}
