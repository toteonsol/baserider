"use client";
/**
 * You: who you are on the board, your week in the Cup (overall and per
 * stock), your bests, your crew, and every ride in the logbook.
 */
import { KeptRoads } from "../modes/KeptRoads";
import { STOCK_NAMES } from "@/lib/base/config";
import { tickerOf } from "@/lib/usePools";
import { useCup } from "@/lib/cup/useCup";
import { daresWon } from "@/lib/cup/store";
import { CrewPanel } from "./CrewPanel";
import { Logbook } from "../Logbook";
import { useEffect, useState } from "react";

export function YouScreen({ owner, onRide, onPoints }: { owner: string | null; onRide: () => void; onPoints: () => void }) {
  const cup = useCup();
  const [dares, setDares] = useState(0);
  useEffect(() => setDares(daresWon()), [cup.week.total]);
  const rank = cup.rank("all");
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 pt-2" data-testid="you">
      <section className="border-2 border-steel bg-ink-soft">
        <div className="h-[3px] w-full bg-[#0052FF]" aria-hidden />
        <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-4">
          <div>
            <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-[#4d8bff]">Your Cup week</div>
            <h1 className="display mt-1 text-[24px] font-black uppercase leading-none text-bone">{cup.me.name || "Rider"}</h1>
            <div className="mt-1 text-[12px] text-flat">
              {owner
                ? cup.shared
                  ? `Rider name from your wallet ${owner.slice(0, 6)}...${owner.slice(-4)}. The Cup board shows this short address with a BaseScan link, so anyone can check your trades.`
                  : `Rider name from your wallet ${owner.slice(0, 6)}...${owner.slice(-4)}. Your address is never shown on a board.`
                : "Sign in with Base to ride. Your rider name follows your Base Account."}
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={onRide} className="gp-btn display border-2 border-[#0052FF] bg-[#0052FF] px-4 py-2 text-[12px] font-black uppercase text-white">
              Ride a stock
            </button>
            <button onClick={onPoints} className="gp-btn display border-2 border-steel px-4 py-2 text-[12px] font-bold uppercase text-flat hover:text-bone">
              Points
            </button>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 border-t-2 border-steel min-[640px]:grid-cols-4">
          <Tile k="Cup points this week" v={cup.week.total.toLocaleString("en-US")} />
          <Tile k={cup.shared ? "Rank this week" : "Rank on your board"} v={cup.week.total > 0 && rank ? `#${rank}` : "not yet"} />
          <Tile k="Live rides this week" v={String(cup.week.rides)} />
          <Tile k="Dares won" v={String(dares)} />
        </div>
        <div className="grid grid-cols-2 border-t-2 border-steel min-[640px]:grid-cols-4" data-testid="you-stocks">
          {STOCK_NAMES.map((s) => (
            <div key={s} className="border-r border-hairline px-3 py-2.5 last:border-r-0 max-[639px]:[&:nth-child(2)]:border-r-0 max-[639px]:[&:nth-child(-n+2)]:border-b">
              <div className="display text-[12px] font-black text-bone">{tickerOf(s)}</div>
              <div className="font-telemetry text-[12px] text-flat">
                week <span className="text-bone">{(cup.week.perStock[s] ?? 0).toLocaleString("en-US")}</span> · best ride{" "}
                <span className="text-bone">{(cup.bests[s] ?? 0).toLocaleString("en-US")}</span>
              </div>
            </div>
          ))}
        </div>
      </section>
      <KeptRoads />
      <CrewPanel onRide={onRide} />
      <div className="mt-6">
        <Logbook owner={owner} />
      </div>
    </div>
  );
}

function Tile({ k, v }: { k: string; v: string }) {
  return (
    <div className="border-r border-hairline px-3 py-3 last:border-r-0 max-[639px]:[&:nth-child(2)]:border-r-0 max-[639px]:[&:nth-child(-n+2)]:border-b">
      <div className="display text-[10px] font-bold uppercase tracking-[0.12em] text-flat">{k}</div>
      <div className="font-telemetry mt-0.5 text-[20px] font-bold tabular-nums text-bone">{v}</div>
    </div>
  );
}
