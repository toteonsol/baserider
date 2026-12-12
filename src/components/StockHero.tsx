"use client";
/**
 * StockHero: the first glance says "race real tokenized stocks on Base".
 * A live ticker board (every stock's real pool price and 24h move) stands over
 * the road, the Base-blue car drives under it, and each tile starts a ride on
 * that stock.
 */
import HeroCar from "./HeroCar";
import { STOCK_NAMES, type Stock } from "@/lib/base/config";
import { usePools, tickerOf } from "@/lib/usePools";

export function StockHero({ onRideStock }: { onRideStock: (s: Stock) => void }) {
  const pools = usePools();
  return (
    <section aria-label="Race real stocks on Base" className="relative">
      <div className="mx-auto mb-4 flex w-fit items-center gap-2 border-2 border-[#0052FF] bg-[#0052FF]/10 px-3.5 py-1.5 text-[10.5px] font-bold uppercase tracking-[0.18em] text-bone min-[900px]:text-[11.5px]">
        <span className="h-2 w-2 bg-[#0052FF]" aria-hidden />
        Tokenized stocks on Base
      </div>
      <h1 className="display text-center text-[36px] font-black uppercase leading-[1.02] tracking-tight text-bone min-[900px]:text-[60px] [text-shadow:_0_2px_12px_rgba(0,0,0,0.9)]">
        Race real stocks
        <br />
        <span className="text-[#4d8bff]">on Base.</span>
      </h1>
      <p className="mx-auto mt-3 max-w-[460px] text-center text-[14px] leading-relaxed text-flat min-[900px]:max-w-[580px] min-[900px]:text-[16.5px]">
        Ride a live stock: its real price drives the road. Dare a friend to beat your score on the same stock, then go
        live with your own wallet when you are ready.
      </p>

      {/* the live ticker board the car drives under · each tile starts a ride on that stock */}
      <div className="relative mx-auto mt-6 w-full max-w-[720px]">
        <div className="border-2 border-steel bg-ink-soft/90 shadow-[0_10px_40px_rgba(0,82,255,.18)]">
          <div className="flex items-center justify-between border-b-2 border-steel px-3 py-1.5">
            <span className="display text-[10.5px] font-bold uppercase tracking-[0.16em] text-flat">Live on Base · tap one to ride it</span>
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-chart">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-chart" aria-hidden /> live
            </span>
          </div>
          <div className="grid grid-cols-2 min-[640px]:grid-cols-4" data-testid="stock-board">
            {STOCK_NAMES.map((s, i) => {
              const p = pools[s];
              const up = (p?.move24 ?? 0) >= 0;
              return (
                <button
                  key={s}
                  onClick={() => onRideStock(s)}
                  className={`group flex flex-col items-start px-3 py-2.5 text-left transition hover:bg-[#0052FF]/15 ${
                    i % 2 === 0 ? "border-r-2 border-hairline" : "min-[640px]:border-r-2 min-[640px]:border-hairline"
                  } ${i < 2 ? "border-b-2 border-hairline min-[640px]:border-b-0" : ""} min-[640px]:last:border-r-0`}
                  aria-label={`Ride ${tickerOf(s)}`}
                >
                  <span className="display text-[16px] font-black tracking-wide text-bone min-[900px]:text-[18px]">{tickerOf(s)}</span>
                  <span className="font-telemetry text-[14px] font-bold text-bone">{p ? `$${p.mid.toFixed(2)}` : "reading"}</span>
                  <span className={`font-telemetry text-[11.5px] font-bold ${p ? (up ? "text-chart" : "text-blood") : "text-flat"}`}>
                    {p ? `${up ? "+" : ""}${p.move24.toFixed(2)}% 24h` : "live pool"}
                  </span>
                  <span className="display mt-1 text-[10px] font-bold uppercase tracking-wide text-[#4d8bff] opacity-80 group-hover:opacity-100">
                    Ride {tickerOf(s)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        {/* the board's posts down to the road */}
        <div className="mx-auto flex w-[70%] justify-between" aria-hidden>
          <span className="h-5 w-[3px] bg-steel" />
          <span className="h-5 w-[3px] bg-steel" />
        </div>
        <div className="-mt-6 min-[900px]:-mt-16">
          <HeroCar />
        </div>
      </div>
    </section>
  );
}
