"use client";
/**
 * The in-ride card, top left: the stock now, the ride's rails, this ride's
 * Cup points and where they put you this week, and the market car. What you
 * hold lives in the position card at the bottom (RideOverlay), and why a
 * trade did not happen in the message slot, so this card stays small.
 */
import type { RideState } from "@/lib/ride/engine";
import type { Challenge } from "@/lib/game/challenge";
import { computePoints } from "@/lib/game/rideLog";
import { cupPointsFor } from "@/lib/cup/points";
import { fmtPx } from "@/lib/cup/rails";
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
  sim: { score: number; coins: number; wrecks: number; km: number; dodges?: number; bestStreak?: number };
  /** metres the market car is ahead (+) or behind (-) */
  ghostM: number | null;
  challenge: Challenge | null;
  qa: boolean;
  /** the live ride's budget: what it may still spend */
  account?: { budget: number; left: number } | null;
}) {
  const cup = useCup();
  const now = mid || quote?.mid || 0;
  const live = real.fills > 0;
  const ridePts = cupPointsFor({
    live,
    fills: real.fills,
    points: computePoints({
      mode: "3d",
      live,
      sim: { volume: sim.score, coins: sim.coins, dodges: sim.dodges ?? 0, bestStreak: sim.bestStreak ?? 0, crashes: sim.wrecks },
      real,
    }),
  });
  const rows = cup.ready ? cup.board("all") : [];
  const rankNow = cup.rank("all");
  const rankIf = ridePts > 0 ? rankWith(rows, cup.me.id, cup.week.total + ridePts) : rankNow;
  const net = real.pnl - real.fees;
  return (
    <div data-testid="stock-hud">
      <div className="mb-0.5 flex items-center gap-1.5 min-[640px]:whitespace-nowrap text-[10.5px] font-bold uppercase tracking-[0.12em]">
        {qa ? (
          <span className="text-flat">QA ride · paper</span>
        ) : account ? (
          <span className="flex items-center gap-1 text-[#8fb3ff]" data-testid="hud-budget">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#4d8bff]" aria-hidden />
            Live on Base
          </span>
        ) : null}
      </div>
      <div className="flex items-baseline gap-2 min-[640px]:whitespace-nowrap">
        <span className="display text-[15px] font-black tracking-wide text-bone min-[640px]:text-[17px]">{ticker}</span>
        <span className="font-telemetry text-[15px] font-bold text-bone min-[640px]:text-[17px]">{now ? fmtPx(now) : "reading"}</span>
        {quote && <span className="font-telemetry hidden text-[11.5px] text-flat min-[400px]:inline">{`${quote.m24 >= 0 ? "+" : ""}${quote.m24.toFixed(2)}% 24h`}</span>}
      </div>
      <div className="font-telemetry min-[640px]:whitespace-nowrap text-[11px] text-flat min-[640px]:text-[11.5px]" data-testid="hud-rails">
        Take profit {takePct ? `+${takePct}%` : "off"} · stop -{stopPct}%
      </div>
      <div className="font-telemetry mt-0.5 min-[640px]:whitespace-nowrap text-[11px] text-flat min-[640px]:text-[12px]" data-testid="hud-cup">
        Cup <span className="font-bold text-bone">+{ridePts.toLocaleString("en-US")}</span> this ride
        {rankIf ? (
          <>
            {" "}
            · week <span className="text-bone">#{rankNow && rankNow !== rankIf && cup.week.total > 0 ? `${rankNow} → #${rankIf}` : rankIf}</span>
          </>
        ) : null}
      </div>
      {live && (
        <div className="font-telemetry hidden min-[640px]:whitespace-nowrap text-[11px] text-flat min-[640px]:block min-[640px]:text-[11.5px]">
          {real.fills} {real.fills === 1 ? "trade" : "trades"} · ride P/L{" "}
          <span className={tone(net)}>
            {net >= 0 ? "+" : "-"}${Math.abs(net).toFixed(net !== 0 && Math.abs(net) < 0.1 ? 3 : 2)}
          </span>
        </div>
      )}
      {ghostM != null && (
        <div className="font-telemetry min-[640px]:whitespace-nowrap text-[11px] text-[#9dbbff] min-[640px]:text-[12px]" data-testid="hud-ghost">
          Market car · {ghostM > 0 ? `${ghostM.toLocaleString("en-US")} m ahead` : `you lead by ${(-ghostM).toLocaleString("en-US")} m`}
        </div>
      )}
      {challenge && (
        <div className="font-telemetry mt-1 inline-block min-[640px]:whitespace-nowrap border border-[#4d8bff]/70 bg-[#0052FF]/15 px-1.5 py-0.5 text-[12px] font-bold text-bone" data-testid="challenge-hud">
          Dare {challenge.pts.toLocaleString("en-US")} · you {ridePts.toLocaleString("en-US")}
        </div>
      )}
    </div>
  );
}

/** green up, red down, plain at zero */
const tone = (v: number) => (v >= 0.0005 ? "text-chart" : v <= -0.0005 ? "text-blood" : "text-bone");
