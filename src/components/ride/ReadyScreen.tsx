"use client";
/**
 * READY · after the approval, before the road. Everything the ride will do,
 * in one screen, then a big Start and a 3-2-1. Nothing trades and the ride's
 * clock does not run until the countdown ends.
 */
import { useEffect, useRef, useState } from "react";
import { fmtPx } from "@/lib/cup/rails";
import { money } from "@/lib/ride/feedback";
import { fmtUsdcDown } from "@/lib/money/amounts";
import { START_MARGIN_SEC } from "@/lib/ride/useLiveBridge";
import { sfx } from "@/lib/game/sfx";

export interface ReadyInfo {
  ticker: string;
  mid: number;
  clipUsd: number;
  takePct: number;
  stopPct: number;
  lossLimitUsd: number;
  durationSec: number;
  /** the approved budget, dollars, and the exact units when known */
  budget: number;
  budgetUnits?: bigint | null;
  /** the budget the rider chose, when the approval was capped below it */
  asked?: number;
  capped?: "balance" | "max" | null;
  /** when the approval ends (live), to say how long Start can wait */
  endsAt?: number | null;
  qa?: boolean;
}

const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, Math.floor(s) % 60)).padStart(2, "0")}`;

export function ReadyScreen({ info, onStart, onCancel }: { info: ReadyInfo; onStart: () => void; onCancel: () => void }) {
  const [count, setCount] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const started = useRef(false);
  const t = info.ticker;

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // 3, 2, 1, GO, then the road. The parent re-renders with every price tick,
  // so the countdown follows only its own number (onStart is read from a ref).
  const onStartRef = useRef(onStart);
  onStartRef.current = onStart;
  useEffect(() => {
    if (count === null) return;
    if (count === 0) {
      sfx.draft();
      const id = setTimeout(() => {
        if (started.current) return;
        started.current = true;
        onStartRef.current();
      }, 550);
      return () => clearTimeout(id);
    }
    sfx.click();
    const id = setTimeout(() => setCount(count - 1), 800);
    return () => clearTimeout(id);
  }, [count]);

  const waitLeft = info.endsAt ? (info.endsAt - now) / 1000 - info.durationSec - START_MARGIN_SEC : null;
  const take = info.takePct > 0 && info.mid > 0 ? info.mid * (1 + info.takePct / 100) : null;
  const stop = info.mid > 0 ? info.mid * (1 - info.stopPct / 100) : null;
  const budgetText = info.budgetUnits != null ? `${fmtUsdcDown(info.budgetUnits)} USDC` : money(info.budget);
  const buys = info.clipUsd > 0 ? Math.floor(info.budget / info.clipUsd + 1e-9) : 0;

  return (
    <div className="fixed inset-0 z-[88] flex items-start justify-center overflow-y-auto bg-ink/95 p-4 py-[max(16px,env(safe-area-inset-top))] backdrop-blur-md sm:items-center" data-testid="ready-screen">
      <div className="relative my-auto w-full max-w-[640px] border-2 border-steel bg-ink-soft">
        <div className="h-[3px] w-full bg-[#0052FF]" aria-hidden />
        <div className="px-5 pt-4">
          <div className="flex items-center justify-between gap-2">
            <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-[#4d8bff]">{info.qa ? "QA ride · paper fills" : "Approved · ready to ride"}</div>
            {waitLeft != null && waitLeft > 0 && <div className="font-telemetry text-[11.5px] text-flat">Start within {clock(waitLeft)}</div>}
          </div>
          <h2 className="display mt-1 text-[26px] font-black uppercase leading-none text-bone sm:text-[30px]">
            Ride {t} {info.mid > 0 && <span className="font-telemetry text-[18px] font-bold text-flat sm:text-[20px]">{fmtPx(info.mid)}</span>}
          </h2>

          {/* what was approved */}
          <div className="mt-3 grid grid-cols-2 border-2 border-steel sm:grid-cols-4" data-testid="ready-facts">
            <Fact k="Budget" v={budgetText} />
            <Fact k="Each buy" v={money(info.clipUsd)} sub={`about ${buys} ${buys === 1 ? "buy" : "buys"}`} />
            <Fact k="Take profit" v={info.takePct > 0 ? `+${info.takePct}%` : "Off"} sub={take ? fmtPx(take) : undefined} tone="up" />
            <Fact k="Stop" v={`-${info.stopPct}%`} sub={stop ? fmtPx(stop) : undefined} tone="down" />
          </div>
          {info.capped === "balance" && info.asked != null && (
            <p className="mt-2 text-[12.5px] leading-snug text-bone" data-testid="ready-capped">
              You chose {money(info.asked)}. Your Base Account holds {budgetText}, so that is this ride&apos;s budget.
            </p>
          )}
          {info.capped === "max" && info.asked != null && (
            <p className="mt-2 text-[12.5px] leading-snug text-bone">You chose {money(info.asked)}. A ride&apos;s budget is at most $50, so it is $50.</p>
          )}
          <p className="mt-2 text-[12px] leading-snug text-flat">
            Take profit and stop are measured from your buy price; the dollar levels above are at today&apos;s price. The ride ends at a {money(info.lossLimitUsd)} loss
            or after {Math.round(info.durationSec / 60)} minutes, whichever comes first.
          </p>

          {/* the road */}
          <div className="mt-4 display text-[11px] font-bold uppercase tracking-[0.14em] text-flat">Your side of the road is your trade</div>
          <div className="mt-1.5 grid grid-cols-[3fr_2fr] gap-1.5" data-testid="ready-lanes">
            <div className="border-2 border-[#9db4d6] bg-[#9db4d6]/10 p-3">
              <div className="display text-[22px] font-black uppercase leading-none text-[#d6e2f5]">Cash</div>
              <div className="mt-1 text-[12px] font-bold uppercase tracking-wide text-flat">Left side · two lanes</div>
              <p className="mt-1.5 text-[13px] leading-snug text-bone">No stock. Moving here sells everything you hold. Weave between both lanes freely.</p>
            </div>
            <div className="border-2 border-chart bg-chart/10 p-3">
              <div className="display text-[22px] font-black uppercase leading-none text-chart">Hold {t}</div>
              <div className="mt-1 text-[12px] font-bold uppercase tracking-wide text-flat">Right lane</div>
              <p className="mt-1.5 text-[13px] leading-snug text-bone">
                Moving here buys {money(info.clipUsd)} of {t}. Staying keeps holding.
              </p>
            </div>
          </div>
          <ul className="mt-3 space-y-1.5 text-[13px] leading-snug text-bone">
            <li>
              <b>Steer</b> with the arrow keys (or A and D). On a phone, tap the left or right side of the screen.
            </li>
            <li>
              <b>Red cars</b> cost Cup points and your combo if you hit them. They never buy or sell. Jump them to stay in your lane (<span className="font-telemetry">Space</span>, or the Jump button).
            </li>
            <li>
              <b>Sells happen only</b> when you move to cash, at take profit, at the stop or at max loss. When the timer ends or you exit, nothing sells by itself: you choose Keep holding or Sell.
            </li>
            <li>
              <b>The blue car</b> follows {t}&apos;s real price. Overtake it.
            </li>
          </ul>
          <p className="mt-2 text-[11.5px] leading-snug text-flat">Trades can lose money and every swap has costs. Spot only, no short.</p>
        </div>

        <div className="mt-4 flex gap-2 border-t-2 border-steel p-4">
          <button
            onClick={() => setCount(3)}
            disabled={count !== null || (waitLeft != null && waitLeft <= 0)}
            className="gp-btn gp-btn-primary display flex-1 border-2 border-[#0052FF] bg-[#0052FF] py-4 text-[16px] font-black uppercase tracking-[0.12em] text-white disabled:opacity-60"
            data-testid="ready-start"
          >
            {waitLeft != null && waitLeft <= 0 ? "Approval ran out" : "Start"}
          </button>
          <button onClick={onCancel} disabled={count !== null} className="gp-btn display border-2 border-steel px-4 text-[12px] font-bold uppercase text-flat hover:text-bone disabled:opacity-50" data-testid="ready-cancel">
            Not now
          </button>
        </div>

        {count !== null && (
          <div className="absolute inset-0 z-10 grid place-items-center bg-ink/85 backdrop-blur-sm" aria-live="assertive" data-testid="ready-countdown">
            <div className="text-center">
              <div key={count} className="br-anim display animate-[br-count_0.6s_ease-out_forwards] text-[120px] font-black leading-none text-bone sm:text-[160px]" style={{ textShadow: "0 0 40px rgba(0,82,255,.55)" }}>
                {count === 0 ? "GO" : count}
              </div>
              <div className="mt-2 text-[14px] font-bold uppercase tracking-[0.14em] text-flat">{count === 0 ? "Move right to buy" : "Get ready"}</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Fact({ k, v, sub, tone }: { k: string; v: string; sub?: string; tone?: "up" | "down" }) {
  return (
    <div className="border-b-2 border-r-2 border-hairline px-3 py-2.5 last:border-r-0 sm:border-b-0">
      <div className="display text-[10.5px] font-bold uppercase tracking-[0.14em] text-flat">{k}</div>
      <div className={`font-telemetry text-[17px] font-bold tabular-nums ${tone === "up" ? "text-chart" : tone === "down" ? "text-blood" : "text-bone"}`}>{v}</div>
      {sub && <div className="font-telemetry text-[11.5px] text-flat">{sub}</div>}
    </div>
  );
}
