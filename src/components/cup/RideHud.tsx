"use client";
/**
 * The in-ride card, top left: the stock now, your position against it
 * (entry, now, P/L in $ and %, both rail levels), this ride's Cup points and
 * where they put you this week, and the market car. On a live ride, a chip
 * says what the ride budget still allows, and a failed swap gets one plain
 * line (the car is flat after a failed buy).
 */
import type { RideState } from "@/lib/ride/engine";
import type { Challenge } from "@/lib/game/challenge";
import { computePoints } from "@/lib/game/rideLog";
import { cupPointsFor } from "@/lib/cup/points";
import { railLevels, openPnl, fmtPx } from "@/lib/cup/rails";
import { rankWith } from "@/lib/cup/board";
import { useCup } from "@/lib/cup/useCup";

export function RideHud({
  ticker,
  quote,
  state,
  takePct,
  stopPct,
  mid,
  real,
  sim,
  ghostM,
  challenge,
  qa,
  account,
}: {
  ticker: string;
  quote: { mid: number; m5: number; m24: number } | null;
  state: RideState | null;
  takePct: number;
  stopPct: number;
  mid: number;
  real: { volume: number; fees: number; fills: number; pnl: number };
  sim: { score: number; coins: number; wrecks: number; km: number };
  /** metres the market car is ahead (+) or behind (-) */
  ghostM: number | null;
  challenge: Challenge | null;
  qa: boolean;
  /** the live ride's budget: what it may still take from the Base Account */
  account?: { budget: number; left: number } | null;
}) {
  const cup = useCup();
  const now = mid || quote?.mid || 0;
  const holding = !!state && state.size > 0 && state.entryPx > 0;
  const lv = holding ? railLevels(state!.entryPx, takePct, stopPct) : null;
  const pnl = holding ? openPnl(state!.entryPx, now, state!.size) : null;
  const live = real.fills > 0;
  const ridePts = cupPointsFor({
    live,
    fills: real.fills,
    points: computePoints({ mode: "3d", live, sim: { volume: sim.score, coins: sim.coins, dodges: 0, bestStreak: 0, crashes: sim.wrecks }, real }),
  });
  const rows = cup.ready ? cup.board("all") : [];
  const rankNow = cup.rank("all");
  const rankIf = ridePts > 0 ? rankWith(rows, cup.me.id, cup.week.total + ridePts) : rankNow;
  const net = real.pnl - real.fees;
  return (
    <div data-testid="stock-hud">
      {account && (
        <div
          className="font-telemetry mb-1 inline-flex items-center gap-1.5 whitespace-nowrap border border-[#4d8bff]/70 bg-[#0052FF]/15 px-1.5 py-0.5 text-[11px] font-bold text-bone min-[640px]:text-[11.5px]"
          data-testid="hud-budget"
        >
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#4d8bff]" aria-hidden />
          Riding live · budget ${account.left.toFixed(2)} left
        </div>
      )}
      <div className="flex items-baseline gap-2 whitespace-nowrap">
        <span className="display text-[15px] font-black tracking-wide text-bone min-[640px]:text-[17px]">{ticker}</span>
        <span className="font-telemetry text-[15px] font-bold text-bone min-[640px]:text-[17px]">{now ? fmtPx(now) : "reading"}</span>
        {quote && <span className="font-telemetry text-[11.5px] text-flat">{`${quote.m24 >= 0 ? "+" : ""}${quote.m24.toFixed(2)}% 24h`}</span>}
      </div>
      {holding && lv && pnl ? (
        <div data-testid="hud-position">
          <div className="font-telemetry whitespace-nowrap text-[11px] text-flat min-[640px]:text-[12px]">
            Entry <span className="text-bone">{fmtPx(lv.entry)}</span> · P/L{" "}
            <span className={`font-bold ${tone(pnl.usd)}`}>
              {pnl.usd >= 0 ? "+" : "-"}${Math.abs(pnl.usd).toFixed(2)} ({pnl.pct >= 0 ? "+" : ""}
              {pnl.pct.toFixed(2)}%)
            </span>
          </div>
          <div className="font-telemetry whitespace-nowrap text-[11.5px]">
            {lv.take != null && <span className="text-chart">Take {fmtPx(lv.take)}</span>}
            {lv.take != null && <span className="text-flat"> · </span>}
            <span className="text-blood">Stop {fmtPx(lv.stop)}</span>
          </div>
        </div>
      ) : (
        <div className="font-telemetry whitespace-nowrap text-[11.5px] text-flat" data-testid="hud-flat">
          {state?.busy ? "Swapping on Base" : "Holding cash · right lane buys"}
          <span className="hidden min-[640px]:inline">
            {" "}
            · take {takePct ? `+${takePct}%` : "off"}, stop {stopPct}% down
          </span>
        </div>
      )}
      {state?.lastError && !state.busy && (
        <div className="mt-1 max-w-[300px] whitespace-normal text-[11px] font-bold leading-snug text-blood min-[640px]:max-w-[340px] min-[640px]:text-[11.5px]" role="status" data-testid="hud-error">
          {state.lastError}
          {state.size ? " The ride still holds it; centre tries the sell again and the ride's end sells too." : " You're flat."}
        </div>
      )}
      <div className="font-telemetry mt-1 whitespace-nowrap text-[11px] text-flat min-[640px]:text-[12px]" data-testid="hud-cup">
        Cup <span className="font-bold text-bone">+{ridePts.toLocaleString("en-US")}</span> this ride
        {rankIf ? (
          <>
            {" "}
            · week <span className="text-bone">#{rankNow && rankNow !== rankIf && cup.week.total > 0 ? `${rankNow} → #${rankIf}` : rankIf}</span>
          </>
        ) : null}
      </div>
      {live && (
        <div className="font-telemetry whitespace-nowrap text-[11px] text-flat min-[640px]:text-[11.5px]">
          ${Math.round(real.volume).toLocaleString("en-US")} traded · {real.fills} {real.fills === 1 ? "swap" : "swaps"} · net{" "}
          <span className={tone(net)}>
            {net >= 0 ? "+" : "-"}${Math.abs(net).toFixed(2)}
          </span>
        </div>
      )}
      {ghostM != null && (
        <div className="font-telemetry whitespace-nowrap text-[11px] text-[#9dbbff] min-[640px]:text-[12px]" data-testid="hud-ghost">
          Market car · {ghostM > 0 ? `${ghostM.toLocaleString("en-US")} m ahead` : `you lead by ${(-ghostM).toLocaleString("en-US")} m`}
        </div>
      )}
      {challenge && (
        <div className="font-telemetry mt-1 inline-block whitespace-nowrap border border-[#4d8bff]/70 bg-[#0052FF]/15 px-1.5 py-0.5 text-[12px] font-bold text-bone" data-testid="challenge-hud">
          Dare {challenge.pts.toLocaleString("en-US")} · you {ridePts.toLocaleString("en-US")}
        </div>
      )}
      {qa && <div className="mt-1 text-[10.5px] font-bold uppercase text-flat-dim">QA ride · paper fills, no wallet, paper budget</div>}
    </div>
  );
}

/** green up, red down, plain at zero (a cent either way rounds to zero) */
const tone = (v: number) => (v >= 0.005 ? "text-chart" : v <= -0.005 ? "text-blood" : "text-bone");
