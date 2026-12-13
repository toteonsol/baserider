"use client";
/**
 * The first glance: the one-liner, the live stock tiles (each opens a ride on
 * that stock), the car under the board, and the region answer when live
 * riding is closed here.
 */
import HeroCar from "../HeroCar";
import { STOCK_NAMES, type Stock } from "@/lib/base/config";
import { usePools, tickerOf } from "@/lib/usePools";
import type { Gate } from "@/lib/cup/gate";

export function CupHero({ gate, onRide, onRideStock, onPoints }: { gate: Gate; onRide: () => void; onRideStock: (s: Stock) => void; onPoints: () => void }) {
  const pools = usePools();
  const blocked = gate.kind === "blocked";
  return (
    <section aria-label="Base Rider" className="relative" data-testid="cup-hero">
      <div className="mx-auto mb-4 flex w-fit items-center gap-2 border-2 border-[#0052FF] bg-[#0052FF]/10 px-3.5 py-1.5 text-[10.5px] font-bold uppercase tracking-[0.18em] text-bone min-[900px]:text-[11.5px]">
        <span className="h-2 w-2 bg-[#0052FF]" aria-hidden />
        The Weekly Stock Cup · on Base
      </div>
      <h1 className="display text-center text-[34px] font-black uppercase leading-[1.02] tracking-tight text-bone min-[900px]:text-[56px] [text-shadow:_0_2px_12px_rgba(0,0,0,0.9)]">
        Ride stocks.
        <br />
        <span className="text-[#4d8bff]">Climb the weekly board.</span>
      </h1>
      <p className="mx-auto mt-3 max-w-[480px] text-center text-[15px] font-bold leading-snug text-bone min-[900px]:max-w-[600px] min-[900px]:text-[18px]">
        Buy, hold, or earn the trading fees. Win prizes paid in stock. Bring your friends.
      </p>
      <p className="mx-auto mt-2 max-w-[480px] text-center text-[13px] leading-relaxed text-flat min-[900px]:max-w-[600px] min-[900px]:text-[14.5px]">
        Every ride is a real trade from your own Base Account: sign in once, set a budget, then ride with no popups. Ride a stock, or try the experimental modes: Range Rider earns pool fees while the price stays on your road, Miles buys as you drive, Gates fill at your price. Cup points reward good decisions, not trading volume.
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <button
          onClick={onRide}
          className="gp-btn gp-btn-primary display border-2 border-[#0052FF] bg-[#0052FF] px-6 py-3 text-[13px] font-black uppercase tracking-wide text-white hover:bg-[#0052FF]/85"
          data-testid="hero-ride"
        >
          Ride a stock
        </button>
        <button onClick={onPoints} className="gp-btn display border-2 border-steel px-5 py-3 text-[12px] font-bold uppercase tracking-wide text-flat hover:border-[#4d8bff] hover:text-bone">
          How points work
        </button>
      </div>
      <p className="mt-2 text-center text-[11.5px] text-flat-dim">Prize pool starts soon. Free to enter. Not for US users.</p>
      {blocked && (
        <div className="mx-auto mt-3 max-w-[560px] border-2 border-blood/60 bg-ink-soft/90 px-4 py-3 text-center" role="status" data-testid="region-notice">
          <div className="display text-[13px] font-black uppercase text-bone">{gate.title}</div>
          <p className="mt-1 text-[12px] leading-snug text-flat">{gate.line}</p>
        </div>
      )}

      <div className="relative mx-auto mt-6 w-full max-w-[720px]">
        <div className="border-2 border-steel bg-ink-soft/90 shadow-[0_10px_40px_rgba(0,82,255,.18)]">
          <div className="flex items-center justify-between border-b-2 border-steel px-3 py-1.5">
            <span className="display text-[10.5px] font-bold uppercase tracking-[0.16em] text-flat">Live on Base · pick one to ride</span>
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-bone">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#4d8bff]" aria-hidden /> live pools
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
        <div className="mx-auto flex w-[70%] justify-between" aria-hidden>
          <span className="h-5 w-[3px] bg-steel" />
          <span className="h-5 w-[3px] bg-steel" />
        </div>
        <div className="mt-2">
          <HeroCar />
        </div>
      </div>
    </section>
  );
}

/** Four steps, the whole product. */
export function HowItWorks({ connected, onConnect, onRide, onCrew }: { connected: boolean; onConnect: () => void; onRide: () => void; onCrew: () => void }) {
  const steps: [string, string][] = [
    ["Sign in with Base", "Sign in once, set a budget, then ride with no popups. Your lane trades within that budget. The app never holds your keys or funds."],
    ["Ride a stock", "Pick TSLA, GOOGL, MSTR or NFLX. Right lane: HOLD the stock. Left two lanes: CASH. Red cars only cost points, never trades."],
    ["Earn Cup points on every live trade", "Points for every dollar traded, a live bonus and a bonus per trade. Climb the weekly board."],
    ["Bring your crew", "Start a crew with a short code. Crew points are everyone's points added up. Dare friends on the same stock."],
  ];
  return (
    <section className="mt-6 w-full border-2 border-steel bg-ink-soft" aria-label="How it works" data-testid="how-it-works">
      <div className="px-4 pt-4">
        <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-[#4d8bff]">How it works</div>
      </div>
      <ol className="mt-2 grid grid-cols-1 min-[640px]:grid-cols-2 min-[1000px]:grid-cols-4">
        {steps.map(([title, line], i) => (
          <li key={title} className={`flex gap-3 px-4 py-3 ${i > 0 ? "border-t border-hairline min-[640px]:border-t-0" : ""} min-[640px]:[&:nth-child(n+3)]:border-t min-[1000px]:[&:nth-child(n+3)]:border-t-0`}>
            <span className="display grid h-8 w-8 shrink-0 place-items-center border-2 border-[#0052FF] bg-ink text-[14px] font-black text-bone">{i + 1}</span>
            <span className="min-w-0">
              <span className="display block text-[13.5px] font-bold leading-tight text-bone">{title}</span>
              <span className="mt-1 block text-[12px] leading-snug text-flat">{line}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2 border-t-2 border-steel px-4 py-3">
        {!connected ? (
          <button onClick={onConnect} className="gp-btn display border-2 border-[#0052FF] bg-[#0052FF] px-4 py-2 text-[12px] font-black uppercase tracking-wide text-white hover:bg-[#0052FF]/85">
            Sign in with Base
          </button>
        ) : (
          <button onClick={onRide} className="gp-btn display border-2 border-[#0052FF] bg-[#0052FF] px-4 py-2 text-[12px] font-black uppercase tracking-wide text-white hover:bg-[#0052FF]/85">
            Ride a stock
          </button>
        )}
        <button onClick={onCrew} className="gp-btn display border-2 border-steel px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-flat hover:border-[#4d8bff] hover:text-bone">
          Start a crew
        </button>
        <a href="/about" className="gp-btn display border-2 border-steel px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-flat hover:border-[#4d8bff] hover:text-bone">
          Is it safe?
        </a>
      </div>
    </section>
  );
}
