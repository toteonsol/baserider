"use client";
/**
 * Rider hub · the in-ride Cup panel: your week, your rank, your crew, opened
 * over the road without ending the ride.
 */
import { tickerOf } from "@/lib/usePools";
import { STOCK_NAMES } from "@/lib/base/config";
import { useCup } from "@/lib/cup/useCup";

export default function RiderHub({ onClose }: { onClose: () => void }) {
  const cup = useCup();
  const rank = cup.rank("all");
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div
        className="max-h-[86dvh] w-full overflow-y-auto border-2 border-steel bg-ink-soft px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-5 sm:max-w-md"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Your Cup week"
      >
        <div className="flex items-start justify-between">
          <div>
            <div className="display text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#4d8bff]">Your Cup week</div>
            <div className="display text-2xl font-black uppercase text-bone">{cup.me.name}</div>
          </div>
          <button onClick={onClose} className="display border-2 border-steel px-3 py-1.5 text-[11px] font-bold uppercase text-flat hover:text-bone">
            Close
          </button>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <Stat k="Cup points" v={cup.week.total.toLocaleString("en-US")} />
          <Stat k="Rank" v={cup.week.total > 0 && rank ? `#${rank}` : "not yet"} />
          <Stat k="Crew" v={cup.crew ? cup.crew.total.toLocaleString("en-US") : "none"} sub={cup.crew?.crew.name} />
        </div>
        <div className="mt-2 grid grid-cols-4 gap-2">
          {STOCK_NAMES.map((s) => (
            <Stat key={s} k={tickerOf(s)} v={(cup.week.perStock[s] ?? 0).toLocaleString("en-US")} />
          ))}
        </div>
        <p className="mt-4 text-[11.5px] leading-relaxed text-flat">
          Only live rides score. Points are a score in this game, not money. The board resets Monday 00:00 UTC.
        </p>
      </div>
    </div>
  );
}

function Stat({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div className="border border-hairline bg-ink px-3 py-2">
      <div className="display text-[9px] font-bold uppercase tracking-[0.14em] text-flat">{k}</div>
      <div className="font-telemetry text-[15px] font-bold text-bone">{v}</div>
      {sub && <div className="truncate text-[10px] text-flat">{sub}</div>}
    </div>
  );
}
