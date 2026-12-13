/**
 * The points rules, in one place. Static (no hooks) so the Learn page can
 * render it on the server and the Points sheet can render it in the app.
 */
import { POINTS_RULES } from "@/lib/cup/points";

export function PointsRules({ compact = false }: { compact?: boolean }) {
  return (
    <div data-testid="points-rules">
      <div className="border-2 border-[#0052FF] bg-[#0052FF]/10 px-4 py-3">
        <div className="display text-[13px] font-black uppercase tracking-wide text-bone">Only live rides score</div>
        <p className="mt-1 text-[12.5px] leading-snug text-flat">
          Every ride trades from your own Base Account with USDC on Base. Cup points start with your first confirmed swap. A ride with no
          trade scores 0.
        </p>
      </div>
      <ul className={`mt-2 grid grid-cols-1 gap-2 ${compact ? "" : "min-[640px]:grid-cols-2"}`}>
        {POINTS_RULES.slice(1).map((r) => (
          <li key={r.k} className="border-2 border-steel bg-ink px-3.5 py-2.5">
            <div className="display text-[13px] font-black text-[#4d8bff]">{r.k}</div>
            <div className="mt-0.5 text-[12px] leading-snug text-flat">{r.v}</div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[11.5px] leading-relaxed text-flat-dim">
        The Weekly Stock Cup resets every Monday at 00:00 UTC. Points are a score in this game, not money, and they are never sold or
        promised as anything else. Trades can lose money and every swap has costs.
      </p>
    </div>
  );
}

/** The same rules as a sheet over any screen. */
export function PointsSheet({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[95] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label="How Cup points work"
        className="max-h-[88dvh] w-full overflow-y-auto border-2 border-steel bg-ink-soft px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-5 sm:max-w-[560px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-[#4d8bff]">The Weekly Stock Cup</div>
            <h2 className="display mt-1 text-[22px] font-black uppercase leading-none text-bone">How points work</h2>
          </div>
          <button onClick={onClose} className="display border-2 border-steel px-3 py-1.5 text-[11px] font-bold uppercase text-flat hover:text-bone">
            Close
          </button>
        </div>
        <div className="mt-4">
          <PointsRules compact />
        </div>
      </div>
    </div>
  );
}
