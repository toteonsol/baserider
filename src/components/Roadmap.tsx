/**
 * What's coming · the road ahead, on the home screen and /about. Honest status
 * chips: live (shipped), next (building now), soon, later.
 */
import { CUP_SHARED_CONFIGURED } from "@/lib/cup/shared";

const ITEMS: { s: "live" | "next" | "later"; t: string; d: string }[] = [
  { s: "live", t: "Stock swaps on Base", d: "TSLAc, GOOGLc, MSTRc and NFLXc against USDC, signed by your own wallet." },
  { s: "live", t: "The Weekly Stock Cup", d: "Cup points on every live trade, a board that resets Monday 00:00 UTC, crews and dares." },
  { s: "live", t: "Rails on the road", d: "take profit and stop as gates ahead of the car, moving with the real price." },
  { s: "next", t: "Prize pool", d: "weekly prizes paid in tokenized stock, funded by a small fee on live trades. Not switched on yet." },
  CUP_SHARED_CONFIGURED
    ? { s: "live", t: "A shared board", d: "one weekly board and crew board for every rider, every trade checked on Base before it counts." }
    : { s: "next", t: "A shared board", d: "one weekly board and crew board for every rider. Today the board lives on your device." },
  { s: "later", t: "Surfer and Pulse", d: "two more worlds on the same engine and the same Cup." },
  { s: "later", t: "Basket rides", d: "one drive, several stock tokens." },
];

const CHIP = {
  live: "border-chart text-chart",
  next: "border-papaya text-papaya",
  later: "border-steel text-flat",
} as const;

export function Roadmap() {
  return (
    <div className="mt-9 w-full">
      <div className="display text-[19px] font-black uppercase text-bone min-[900px]:text-[22px]">What&apos;s coming</div>
      <p className="mt-1 text-[12.5px] text-flat">What is live today and what comes next.</p>
      <div className="mt-3 grid grid-cols-1 border-2 border-steel min-[640px]:grid-cols-2 min-[980px]:grid-cols-3">
        {ITEMS.map((x) => (
          <div key={x.t} className="border-b border-dashed border-hairline bg-ink-soft/60 px-4 py-3.5 min-[640px]:border-r">
            <div className="flex items-center gap-2">
              <span className={`display border px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide ${CHIP[x.s]}`}>{x.s}</span>
              <span className="display text-[13.5px] font-bold text-bone">{x.t}</span>
            </div>
            <p className="mt-1 text-[11.5px] leading-snug text-flat">{x.d}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
