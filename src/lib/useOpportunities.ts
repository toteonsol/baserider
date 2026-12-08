"use client";
/**
 * Reads the public pool data and posts plain cards to the pit radio: the day's
 * biggest mover and the busiest pool. At most one of each per hour.
 */
import { useEffect } from "react";
import { radio } from "./radio";
import { fetchPools, type Pool } from "./base/market";

export function scan(pools: Pool[]) {
  const hour = Math.floor(Date.now() / 3_600_000);
  const mover = [...pools].sort((a, b) => Math.abs(b.move24) - Math.abs(a.move24))[0];
  if (mover && Math.abs(mover.move24) >= 2)
    radio(
      { kind: "opportunity", tone: "info", title: `${mover.name} ${mover.move24 > 0 ? "+" : "−"}${Math.abs(mover.move24).toFixed(2)}% in 24h`, body: "The biggest move among the four stocks. A past move says nothing about the next one.", asset: mover.name },
      `mover-${mover.name}-${hour}`,
    );
  const busy = [...pools].sort((a, b) => b.vol - a.vol)[0];
  if (busy && busy.vol > 0)
    radio(
      { kind: "opportunity", tone: "info", title: `${busy.name} has the busiest pool today`, body: "More volume and depth usually mean a swap lands closer to the price you see.", asset: busy.name },
      `busy-${busy.name}-${Math.floor(hour / 4)}`,
    );
}

export function useOpportunities() {
  useEffect(() => {
    let dead = false;
    const read = () => fetchPools().then((p) => !dead && scan(Object.values(p)));
    const first = setTimeout(read, 4000);
    const t = setInterval(read, 60_000);
    return () => {
      dead = true;
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);
}
