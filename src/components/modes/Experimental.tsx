import { EXPERIMENTAL_LINE } from "@/lib/modes/config";

/** The Experimental badge every mode wears. */
export function ExperimentalBadge({ className = "" }: { className?: string }) {
  return (
    <span
      className={`display inline-flex items-center gap-1.5 border border-[#ffd166] bg-[#ffd166]/10 px-1.5 py-0.5 text-[9.5px] font-black uppercase tracking-[0.14em] text-[#ffd166] ${className}`}
      data-testid="experimental-badge"
    >
      <span aria-hidden className="h-1.5 w-1.5 bg-[#ffd166]" /> Experimental
    </span>
  );
}

/** The badge and the one line. */
export function ExperimentalNote({ className = "" }: { className?: string }) {
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <ExperimentalBadge />
      <span className="text-[11.5px] leading-snug text-flat">{EXPERIMENTAL_LINE}</span>
    </div>
  );
}
