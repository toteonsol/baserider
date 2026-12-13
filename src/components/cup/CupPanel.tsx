"use client";
/**
 * THE WEEKLY STOCK CUP panel: the countdown to Monday 00:00 UTC, the board
 * overall and per stock, your rank and the gap ahead, and the prize pool in
 * its honest state (not started).
 */
import { useState } from "react";
import { STOCK_NAMES } from "@/lib/base/config";
import { tickerOf } from "@/lib/usePools";
import { fmtCountdown } from "@/lib/cup/week";
import { useCup, useResetCountdown, type BoardKey } from "@/lib/cup/useCup";
import { PendingPosts, WalletLink } from "./CupPost";

export function CupPanel({ onPoints, onRide, limit = 5 }: { onPoints: () => void; onRide: () => void; limit?: number }) {
  const cup = useCup();
  const ms = useResetCountdown();
  const [key, setKey] = useState<BoardKey>("all");
  const rows = cup.ready ? cup.board(key) : [];
  const shown = rows.filter((r) => r.pts > 0 || r.you).slice(0, limit);
  const rank = cup.rank(key);
  const gap = cup.gap(key);
  const mine = key === "all" ? cup.week.total : cup.week.perStock[key] ?? 0;
  return (
    <section className="mt-6 w-full border-2 border-steel bg-ink-soft" aria-label="The Weekly Stock Cup" data-testid="cup-panel">
      <div className="h-[3px] w-full bg-[#0052FF]" aria-hidden />
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-4">
        <div>
          <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-[#4d8bff]">This week</div>
          <h2 className="display mt-1 text-[22px] font-black uppercase leading-none text-bone min-[900px]:text-[26px]">The Weekly Stock Cup</h2>
        </div>
        <div className="text-right">
          <div className="display text-[10px] font-bold uppercase tracking-[0.14em] text-flat">Resets Monday 00:00 UTC</div>
          <div className="font-telemetry text-[18px] font-bold tabular-nums text-bone" data-testid="cup-countdown">
            {ms == null ? "reading" : fmtCountdown(ms)}
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5 px-4" role="tablist" aria-label="Board">
        {(["all", ...STOCK_NAMES] as BoardKey[]).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={key === k}
            onClick={() => setKey(k)}
            className={`display shrink-0 border-2 px-2.5 py-1 text-[11px] font-black uppercase ${
              key === k ? "border-[#0052FF] bg-[#0052FF] text-white" : "border-steel text-flat hover:text-bone"
            }`}
          >
            {k === "all" ? "All" : tickerOf(k)}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-0 min-[760px]:grid-cols-[minmax(0,1fr)_minmax(0,300px)]">
        <div className="px-4 py-3">
          <ol className="divide-y divide-hairline border-y border-hairline" data-testid="cup-board">
            {shown.map((r, i) => (
              <li key={r.id} className={`flex items-center gap-3 py-2 text-[13px] ${r.you ? "text-bone" : "text-flat"}`}>
                <span className="display w-7 shrink-0 text-[13px] font-black text-[#4d8bff]">{r.pts > 0 ? `#${i + 1}` : ""}</span>
                <span className="min-w-0 flex-1 truncate font-bold">
                  {r.name}
                  {r.you && <span className="ml-1.5 text-[11px] font-bold uppercase text-[#4d8bff]">you</span>}
                  {r.source === "card" && <span className="ml-1.5 text-[11px] font-normal text-flat-dim">from their crew card</span>}
                  {r.wallet && <WalletLink wallet={r.wallet} className="ml-1.5" />}
                  {r.trades != null && r.trades > 0 && <span className="ml-1.5 text-[11px] font-normal text-flat-dim">{r.trades} {r.trades === 1 ? "trade" : "trades"}</span>}
                </span>
                <span className="font-telemetry shrink-0 font-bold tabular-nums text-bone">{r.pts.toLocaleString("en-US")}</span>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-[12.5px] leading-snug text-flat" data-testid="cup-you">
            {mine > 0 ? (
              <>
                You are <b className="text-bone">#{rank}</b> with <b className="text-bone">{mine.toLocaleString("en-US")}</b> Cup points
                {key !== "all" ? ` on ${tickerOf(key)}` : ""} this week.
                {gap ? ` ${gap.pts.toLocaleString("en-US")} more passes ${gap.name}.` : rows.length > 1 ? " You lead this board." : ""}
              </>
            ) : (
              <>No Cup points {key === "all" ? "" : `on ${tickerOf(key)} `}yet this week. Your first live trade puts you on the board.</>
            )}
          </p>
          <p className="mt-1.5 text-[11px] leading-snug text-flat-dim" data-testid="cup-board-label">
            {cup.mode === "shared"
              ? "Every rider's live rides this week. Each trade counts only after it checks out on Base, and every wallet opens on BaseScan."
              : cup.mode === "loading"
                ? "Reading the shared board."
                : `${cup.unreachable ? "The shared board is not answering right now. " : ""}Board on this device: you, plus crewmates whose crew card you opened, as of that card.`}
          </p>
          <PendingPosts pending={cup.pending} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={onRide} className="gp-btn display border-2 border-[#0052FF] bg-[#0052FF] px-4 py-2 text-[12px] font-black uppercase tracking-wide text-white hover:bg-[#0052FF]/85">
              Ride a stock
            </button>
            <button onClick={onPoints} className="gp-btn display border-2 border-steel px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-flat hover:border-[#4d8bff] hover:text-bone">
              How points work
            </button>
          </div>
        </div>

        <div className="border-t-2 border-steel px-4 py-4 min-[760px]:border-l-2 min-[760px]:border-t-0" data-testid="prize-pool">
          <div className="display text-[10.5px] font-bold uppercase tracking-[0.16em] text-flat">Prize pool</div>
          <div className="display mt-1 text-[19px] font-black uppercase leading-tight text-bone">Prize pool starts soon</div>
          <p className="mt-2 text-[12px] leading-snug text-flat">
            Weekly prizes will be paid in tokenized stock, funded by a small fee on live trades. That fee is not switched on yet, so there is
            no prize pool this week.
          </p>
          <ul className="mt-2 space-y-1 text-[11.5px] leading-snug text-flat">
            <li>Free to enter. Nobody stakes against anyone.</li>
            <li>Points are a score, not money.</li>
            <li>Not for US users.</li>
          </ul>
        </div>
      </div>
    </section>
  );
}
