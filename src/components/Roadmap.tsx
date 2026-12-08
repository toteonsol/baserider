/**
 * What's coming · the road ahead, on the home screen and /about. Honest status
 * chips: live (shipped), next (building now), soon, later.
 */
const ITEMS: { s: "live" | "next" | "later"; t: string; d: string }[] = [
  { s: "live", t: "Stock swaps on Base", d: "TSLAc, GOOGLc, MSTRc and NFLXc against USDC, signed by your own wallet." },
  { s: "live", t: "Pool weather", d: "all three worlds read live Base pool data." },
  { s: "live", t: "Pit wall and pit radio", d: "swing, sit out, other stocks with the numbers, and notes from your own rides." },
  { s: "next", t: "Prediction lanes", d: "call the next minute (up, flat, down) on the same road, as practice." },
  { s: "next", t: "Share cards and replays", d: "clip a drive to share." },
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
      <p className="mt-1 text-[12.5px] text-flat">what's shipped and what's next</p>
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
