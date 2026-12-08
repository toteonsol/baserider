"use client";
import type { Pool } from "@/lib/base/market";
import { price, usd } from "@/lib/fmt";

/** The live pool the road is built from. */
export function PoolCard({ pool, asset }: { pool: Pool | null; asset: string }) {
  const rows: [string, string][] = pool
    ? [
        ["price", price(pool.mid)],
        ["5 min", `${pool.move5m >= 0 ? "+" : "−"}${Math.abs(pool.move5m).toFixed(2)}%`],
        ["1 hour", `${pool.move1h >= 0 ? "+" : "−"}${Math.abs(pool.move1h).toFixed(2)}%`],
        ["24 hours", `${pool.move24 >= 0 ? "+" : "−"}${Math.abs(pool.move24).toFixed(2)}%`],
        ["buys / sells, 5 min", `${pool.buys5m} / ${pool.sells5m}`],
        ["liquidity", usd(pool.liquidity, 0)],
        ["24h volume", usd(pool.vol, 0)],
      ]
    : [];
  return (
    <div className="card px-4 py-3">
      <span className="label">Live pool · {asset} / USDC</span>
      <div className="mt-2 space-y-1.5">
        {!pool && <div className="text-sm text-mute">Reading the pool…</div>}
        {rows.map(([k, v]) => (
          <div key={k} className="num flex justify-between text-xs">
            <span className="text-mute">{k}</span>
            <span>{v}</span>
          </div>
        ))}
      </div>
      {pool && (
        <p className="mt-3 text-[11px] leading-relaxed text-mute">
          From DexScreener, deepest USDC pool on Base ({pool.dex}).{" "}
          <a href={pool.url} target="_blank" rel="noreferrer" className="underline">
            Open it ↗
          </a>
        </p>
      )}
    </div>
  );
}
