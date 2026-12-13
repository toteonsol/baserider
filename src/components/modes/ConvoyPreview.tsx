"use client";
/**
 * CONVOY · preview only. How riders could trade with each other instead of
 * the pool, why it is not live, and what it would net in one batch window,
 * worked through on example orders. Nothing here sends anything.
 */
import { useMemo, useState } from "react";
import { useDialog, dialogProps } from "@/lib/useDialog";
import { convoyMatch, convoySaving, type ConvoyOrder } from "@/lib/modes/drive";
import { usePools, tickerOf } from "@/lib/usePools";
import { STOCK_NAMES } from "@/lib/base/config";
import { ExperimentalNote } from "./Experimental";

const EXAMPLE: ConvoyOrder[] = [
  { rider: "Ada", side: "buy", usd: 2, at: 0 },
  { rider: "Ben", side: "sell", usd: 3, at: 1500 },
  { rider: "Cy", side: "buy", usd: 2, at: 4000 },
  { rider: "Dee", side: "sell", usd: 1, at: 6500 },
  { rider: "Eli", side: "buy", usd: 5, at: 12_000 },
];

export function ConvoyPreview({ onClose }: { onClose: () => void }) {
  const dlg = useDialog<HTMLDivElement>(true, onClose);
  const [win, setWin] = useState(8000);
  const pools = usePools();
  const m = useMemo(() => convoyMatch(EXAMPLE, win), [win]);
  return (
    <div ref={dlg} {...dialogProps("Convoy preview")} className="fixed inset-0 z-[82] flex items-end justify-center bg-ink/90 backdrop-blur-md sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[94dvh] w-full max-w-[640px] overflow-y-auto border-2 border-steel bg-ink-soft p-4 pb-[max(16px,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()} data-testid="convoy-preview">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="display text-[20px] font-black uppercase text-bone">Convoy · preview</div>
            <p className="mt-1 text-[13px] leading-snug text-flat">Ride in a convoy: when one rider buys and another sells the same stock within a few seconds, they could trade with each other instead of the pool.</p>
          </div>
          <button onClick={onClose} className="display border-2 border-steel px-2.5 py-1 text-[11px] font-black uppercase text-flat hover:text-bone">
            Close
          </button>
        </div>
        <ExperimentalNote className="mt-2" />
        <div className="mt-3 border-2 border-[#ffd166]/60 bg-[#ffd166]/5 px-3 py-2 text-[12.5px] leading-snug text-bone">
          <b>Why it is a preview.</b> Two ride accounts can only swap with each other safely if both sides settle in one transaction, or neither does. That needs a small settlement contract that checks both riders signed their order and moves both legs at once. It has not been written or audited yet, so Convoy moves no money.
        </div>

        <div className="display mb-1 mt-4 text-[10.5px] font-bold uppercase tracking-[0.14em] text-flat">One batch window, worked through on example orders</div>
        <div className="flex flex-wrap gap-1.5">
          {[5000, 8000, 15000].map((w) => (
            <button key={w} onClick={() => setWin(w)} aria-pressed={win === w} className={`display border-2 px-2.5 py-1.5 text-[11px] font-black uppercase ${win === w ? "border-[#4d8bff] bg-[#0052FF]/20 text-bone" : "border-steel text-flat"}`}>
              {w / 1000}s window
            </button>
          ))}
        </div>
        <ul className="mt-2 grid gap-1 text-[12px]">
          {EXAMPLE.map((o) => (
            <li key={o.rider} className={`flex justify-between border border-hairline px-2 py-1 ${o.at > win ? "opacity-40" : ""}`}>
              <span className="text-bone">{o.rider} (example)</span>
              <span className={o.side === "buy" ? "text-chart" : "text-blood"}>
                {o.side} ${o.usd}
              </span>
              <span className="font-telemetry text-flat">+{(o.at / 1000).toFixed(1)}s</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[12.5px] leading-snug text-bone" data-testid="convoy-result">
          In a {win / 1000}s window, ${m.netted.toFixed(2)} would trade rider to rider ({m.pairs.map((p) => `${p.buy} buys $${p.usd} from ${p.sell}`).join(", ") || "no pairs"}) and ${m.toPool.toFixed(2)} would still go to the pool. Each matched side would skip LI.FI&apos;s 0.25% and the pool fee, about ${convoySaving(m.netted).toFixed(3)} here. Each rider would still pay one network fee.
        </p>

        <div className="display mb-1 mt-4 text-[10.5px] font-bold uppercase tracking-[0.14em] text-flat">The simplest honest version</div>
        <ol className="grid gap-1.5 text-[12.5px] leading-snug text-bone">
          <li>1 · Your ride account signs an order: buy or sell, how much, the worst price you take, and a deadline a few seconds out.</li>
          <li>2 · The game server collects orders for 5 to 10 seconds and pairs opposite ones at the pool&apos;s own price at that moment.</li>
          <li>3 · A settlement contract checks both signatures (your ride account answers ERC-1271), moves USDC one way and the stock the other in one transaction, or reverts and moves nothing.</li>
          <li>4 · Whatever did not match goes to the pool as a normal ride swap.</li>
        </ol>
        <p className="mt-2 text-[11.5px] leading-snug text-flat">
          Live pool flow right now, for scale:{" "}
          {STOCK_NAMES.map((n) => (pools[n] ? `${tickerOf(n)} ${pools[n]!.buys5m} buys and ${pools[n]!.sells5m} sells in 5 min` : null))
            .filter(Boolean)
            .join(" · ") || "reading"}
          . No earnings or savings are promised.
        </p>
      </div>
    </div>
  );
}
