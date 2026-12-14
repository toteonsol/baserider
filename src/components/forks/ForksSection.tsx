"use client";
/**
 * FORKS on Home: the fork types a ride can meet, in plain words, and the
 * Convoy preview. Every fork is a real trade; the drive between them is the
 * game.
 */
import { ExperimentalBadge } from "../modes/Experimental";

const FORKS: { title: string; when: string; signs: string; lane?: boolean }[] = [
  { title: "Opening", when: "Every ride starts with it.", signs: "Buy $2 of TSLA · Open a fee lane with $5 · Just drive" },
  { title: "Dip", when: "The price falls from its recent high by about a minute of its usual movement.", signs: "Buy $1 more · Keep driving" },
  { title: "Profit", when: "What you hold is worth more than it cost, after the costs of selling.", signs: "Take profit · Let it ride" },
  { title: "Gate", when: "The price reaches a price you set before the ride.", signs: "Buy at your gate · Skip it" },
  { title: "Fee lane", when: "Your fee lane's price range is left behind. While in range the road glows and fees tick.", signs: "Move my lane (cost) · Exit with fees", lane: true },
  { title: "Finish", when: "The ride ends. Nothing sells by itself.", signs: "Keep holding · Sell, and Collect fees · Keep lane open" },
];

export function ForksSection({ onRide, onConvoy }: { onRide: () => void; onConvoy: () => void }) {
  return (
    <section className="mx-auto mt-10 max-w-[1100px]" aria-labelledby="forks-h" data-testid="forks-section">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="forks-h" className="display text-[22px] font-black uppercase tracking-tight text-bone min-[900px]:text-[28px]">
            Every fork is a real trade
          </h2>
          <p className="mt-0.5 max-w-[640px] text-[13px] leading-snug text-flat">
            The drive is a game: the road climbs and drops with the live price, and you dodge, collect and chain speed for your score. Money moves only at a fork. A loud cue says
            &quot;Real fork ahead&quot;, each branch has a sign with the real numbers, and you steer into the one you want. Smart Drive glows on the wiser branch. Ignore it and you take the
            default.
          </p>
        </div>
        <button onClick={onRide} className="display border-2 border-[#0052FF] bg-[#0052FF] px-4 py-2 text-[12px] font-black uppercase tracking-wide text-white hover:bg-[#0052FF]/85" data-testid="forks-ride">
          Ride a stock
        </button>
      </div>
      <div className="mt-3 grid gap-2 min-[640px]:grid-cols-2 min-[1000px]:grid-cols-3">
        {FORKS.map((f) => (
          <article key={f.title} className="flex flex-col border-2 border-steel bg-ink-soft/90 p-3" data-testid={`fork-card-${f.title.toLowerCase().replace(/\s/g, "-")}`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="display text-[14px] font-black uppercase text-bone">{f.title} fork</h3>
              {f.lane && <ExperimentalBadge />}
            </div>
            <p className="mt-1 text-[12px] leading-snug text-flat">{f.when}</p>
            <p className="font-telemetry mt-2 border border-hairline bg-ink px-2 py-1 text-[11.5px] leading-snug text-bone">{f.signs}</p>
          </article>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-2 border-steel bg-ink-soft/90 p-3" data-testid="convoy-card">
        <div className="max-w-[720px]">
          <div className="flex items-center gap-2">
            <h3 className="display text-[14px] font-black uppercase text-bone">Convoy</h3>
            <span className="display border border-flat-dim px-1.5 py-0.5 text-[9.5px] font-black uppercase tracking-[0.14em] text-flat">Preview</span>
          </div>
          <p className="mt-1 text-[12px] leading-snug text-flat">
            Riders who buy and sell in the same few seconds could trade with each other instead of the pool. A preview of how it would work. No money moves: it needs a settlement contract
            that has not been written or audited.
          </p>
        </div>
        <button onClick={onConvoy} className="display border-2 border-steel px-3 py-2 text-[11.5px] font-black uppercase text-bone hover:border-[#4d8bff]" data-testid="convoy-open">
          See the preview
        </button>
      </div>
      <p className="mt-2 text-[11px] text-flat-dim">
        How each fork works, and its risks, in plain words: <a href="/about#forks" className="underline hover:text-bone">Learn</a>.
      </p>
    </section>
  );
}
