"use client";
/**
 * MODES on Home: four new ways to ride, each with the Experimental badge.
 * Convoy is a preview: it explains itself and moves no money.
 */
import type { ModeId } from "@/lib/modes/config";
import { ExperimentalBadge } from "./Experimental";
import { EXPERIMENTAL_LINE } from "@/lib/modes/config";

const MODES: { id: ModeId; title: string; line: string; risk: string; preview?: boolean }[] = [
  {
    id: "range",
    title: "Range Rider",
    line: "The road's edges are a price range in the stock's pool. Stay on the road and your position earns real swap fees. Smart Drive suggests the width and can recenter for you.",
    risk: "Fees are small at this size, costs come first, and price moves can leave you with less than you put in.",
  },
  {
    id: "miles",
    title: "Miles buy stock",
    line: "Distance buys the stock a few cents at a time, batched into $1 buys. Speed sets the pace; Smart Drive slows on spikes and speeds on dips.",
    risk: "Each buy pays a swap fee and network fee. The price can fall after you buy.",
  },
  {
    id: "gates",
    title: "Gates",
    line: "Drop a buy gate below the price or a sell gate above it. When the price reaches the gate during your ride, it fills.",
    risk: "Gates fill only while the ride is open, and a price can pass a gate and keep going.",
  },
  {
    id: "convoy",
    title: "Convoy",
    line: "Riders who buy and sell in the same few seconds could trade with each other instead of the pool. A preview of how it would work.",
    risk: "Preview only. It needs a settlement contract that has not been written or audited, so no money moves.",
    preview: true,
  },
];

export function ModesSection({ onOpen }: { onOpen: (m: ModeId) => void }) {
  return (
    <section className="mx-auto mt-10 max-w-[1100px]" aria-labelledby="modes-h" data-testid="modes-section">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="modes-h" className="display text-[22px] font-black uppercase tracking-tight text-bone min-[900px]:text-[28px]">
            Modes
          </h2>
          <p className="mt-0.5 max-w-[620px] text-[13px] leading-snug text-flat">New ways to ride, with a guide that steers for you and limits built in. You do not need trading skill to try them.</p>
        </div>
        <span className="flex items-center gap-2 text-[11.5px] text-flat">
          <ExperimentalBadge /> {EXPERIMENTAL_LINE}
        </span>
      </div>
      <div className="mt-3 grid gap-2.5 min-[700px]:grid-cols-2 min-[1100px]:grid-cols-4">
        {MODES.map((m) => (
          <article key={m.id} className="flex flex-col border-2 border-steel bg-ink-soft/90 p-3" data-testid={`mode-card-${m.id}`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="display text-[15px] font-black uppercase text-bone">{m.title}</h3>
              <ExperimentalBadge />
            </div>
            <p className="mt-1.5 flex-1 text-[12.5px] leading-snug text-bone/90">{m.line}</p>
            <p className="mt-2 text-[11.5px] leading-snug text-flat">
              <b className="text-flat">Risk:</b> {m.risk}
            </p>
            <button
              onClick={() => onOpen(m.id)}
              className={`display mt-3 border-2 px-3 py-2 text-[11.5px] font-black uppercase tracking-wide ${m.preview ? "border-steel text-bone hover:border-[#4d8bff]" : "border-[#0052FF] bg-[#0052FF] text-white hover:bg-[#0052FF]/85"}`}
              data-testid={`mode-open-${m.id}`}
            >
              {m.preview ? "See the preview" : "Try it small"}
            </button>
          </article>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-flat-dim">
        How each mode works, and its risks, in plain words: <a href="/about#modes" className="underline hover:text-bone">Learn</a>.
      </p>
    </section>
  );
}
