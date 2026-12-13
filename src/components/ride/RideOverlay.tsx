"use client";
/**
 * THE RIDE'S WORDS ON THE ROAD · drawn over the 3D world, never over the car.
 *
 *   PositionCard  bottom, always on: what you hold right now, or that you
 *                 are in cash and how much budget is left
 *   LaneBar       CASH (the left two lanes) | HOLD TSLA (the right lane):
 *                 the outline follows your car, the fill follows the money
 *   MessageSlot   one message at a time, big enough to read while driving:
 *                 a swap in flight, why a trade did not happen, a landed
 *                 trade with its BaseScan link, or a game moment
 *   MomentCard    take profit (fanfare, confetti in Base blue) or a stop
 *                 (calm: the loss it capped)
 *   CoachTip      the first ride's three tips, skippable
 *   MoodEdges     a soft green glow at the screen's edges while the held
 *                 stock rises, a red tint as it nears the stop. Edges only,
 *                 no flashing.
 */
import { useMemo } from "react";
import { txUrl } from "@/lib/base/config";
import { fmtPx, railLevels } from "@/lib/cup/rails";
import type { RideState } from "@/lib/ride/engine";
import type { RideFeedbackView } from "@/lib/ride/useRideFeedback";
import { money } from "@/lib/ride/feedback";

const TONE: Record<string, string> = {
  pending: "border-[#4d8bff] text-bone",
  good: "border-chart text-bone",
  bad: "border-blood text-bone",
  warn: "border-amber text-bone",
  info: "border-steel text-bone",
};

export function MessageSlot({ fb }: { fb: RideFeedbackView }) {
  const m = fb.msg;
  if (!m || fb.moment) return null;
  const body = (
    <div
      key={m.id}
      className={`br-anim pointer-events-auto w-full max-w-[520px] animate-[br-in_0.25s_ease-out] border-l-4 bg-ink/90 px-4 py-2.5 shadow-[0_10px_30px_rgba(0,0,0,.5)] backdrop-blur-md ${TONE[m.tone]}`}
      role="status"
      aria-live="polite"
      data-testid={`ride-msg-${m.kind}`}
    >
      <div className="flex items-center gap-2">
        {m.tone === "pending" && <span className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-[#4d8bff] border-t-transparent" aria-hidden />}
        <div className="display text-[17px] font-black uppercase leading-tight min-[640px]:text-[20px]">{m.title}</div>
      </div>
      {m.line && <div className="mt-0.5 text-[13px] font-semibold leading-snug text-bone/90 min-[640px]:text-[14px]">{m.line}</div>}
      {m.raw && (
        <div className="mt-0.5 font-mono text-[10.5px] leading-snug text-bone/55" data-testid="ride-msg-raw">
          on-chain reason: {m.raw}
        </div>
      )}
      {m.tx && <div className="mt-1 text-[12px] font-bold uppercase tracking-wide text-[#8fb3ff] underline underline-offset-2">See it on BaseScan</div>}
    </div>
  );
  return m.tx ? (
    <a href={txUrl(m.tx)} target="_blank" rel="noreferrer" className="pointer-events-auto block w-full max-w-[520px]">
      {body}
    </a>
  ) : (
    body
  );
}

export function MomentCard({ fb }: { fb: RideFeedbackView }) {
  const m = fb.moment;
  const bits = useMemo(
    () =>
      Array.from({ length: 46 }, (_, i) => ({
        left: Math.random() * 100,
        dx: `${(Math.random() - 0.5) * 30}vw`,
        rot: `${(Math.random() - 0.5) * 900}deg`,
        delay: Math.random() * 0.9,
        dur: 2.2 + Math.random() * 1.4,
        w: 6 + Math.random() * 6,
        color: ["#0052FF", "#4d8bff", "#ffffff", "#0052FF"][i % 4],
      })),
    // a fresh burst for each take profit
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [m?.until],
  );
  if (!m) return null;
  const take = m.kind === "take";
  return (
    <>
      {take && (
        <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden" aria-hidden data-testid="confetti">
          {bits.map((b, i) => (
            <span
              key={i}
              className="br-anim absolute top-0 block"
              style={
                {
                  left: `${b.left}%`,
                  width: b.w,
                  height: b.w * 0.45,
                  background: b.color,
                  animation: `br-fall ${b.dur}s ease-in ${b.delay}s forwards`,
                  opacity: 0,
                  "--dx": b.dx,
                  "--rot": b.rot,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-0 top-[24%] z-20 flex justify-center px-4 min-[640px]:top-[90px]">
        <a
          href={m.tx ? txUrl(m.tx) : undefined}
          target="_blank"
          rel="noreferrer"
          className={`br-anim pointer-events-auto block w-full max-w-[460px] animate-[br-in_0.3s_ease-out] border-2 px-5 py-4 text-center shadow-[0_18px_50px_rgba(0,0,0,.55)] backdrop-blur-md ${
            take ? "border-[#4d8bff] bg-[#0052FF]/85" : "border-steel bg-ink/90"
          }`}
          data-testid={`moment-${m.kind}`}
        >
          <div className={`display text-[30px] font-black uppercase leading-none min-[640px]:text-[38px] ${take ? "text-white" : "text-bone"}`}>{m.title}</div>
          <div className={`mt-1.5 text-[14.5px] font-bold leading-snug ${take ? "text-white" : "text-bone"}`}>{m.line}</div>
          {m.tx && <div className={`mt-1 text-[11.5px] font-bold uppercase tracking-wide underline underline-offset-2 ${take ? "text-white/85" : "text-[#8fb3ff]"}`}>See it on BaseScan</div>}
        </a>
      </div>
    </>
  );
}

export function MoodEdges({ fb, active }: { fb: RideFeedbackView; active: boolean }) {
  const { tone, strength, stopNear } = fb.mood;
  const up = active && tone === "up" ? 0.1 + strength * 0.25 : 0;
  const down = active && tone === "down" ? 0.1 + stopNear * 0.35 : 0;
  return (
    <div className="pointer-events-none absolute inset-0 z-[5]" aria-hidden data-testid="mood-edges" data-tone={active ? tone : "flat"}>
      <div
        className="absolute inset-0 transition-opacity duration-700"
        style={{ opacity: up, background: "radial-gradient(ellipse 75% 85% at 50% 55%, transparent 60%, rgba(39,242,164,.55) 100%)" }}
      />
      <div
        className="absolute inset-0 transition-opacity duration-700"
        style={{ opacity: down, background: "radial-gradient(ellipse 75% 85% at 50% 55%, transparent 58%, rgba(255,77,94,.6) 100%)" }}
      />
    </div>
  );
}

export function CoachTip({ fb }: { fb: RideFeedbackView }) {
  const c = fb.coach;
  if (!c) return null;
  return (
    <div className="pointer-events-auto flex w-full max-w-[520px] items-center gap-3 border-2 border-[#4d8bff] bg-[#0052FF]/90 px-4 py-2.5 shadow-[0_10px_30px_rgba(0,0,0,.5)]" data-testid="coach-tip">
      {c.dir === "left" && <Arrow dir="left" />}
      <div className="min-w-0 flex-1">
        <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-white/75">Tip {Math.min(3, fb.coachStep + 1)} of 3</div>
        <div className="display text-[19px] font-black uppercase leading-tight text-white min-[640px]:text-[22px]">{c.text}</div>
      </div>
      {c.dir === "right" && <Arrow dir="right" />}
      <button onClick={fb.skipCoach} className="ml-1 shrink-0 border border-white/50 px-2 py-1 text-[11px] font-bold uppercase text-white/90 hover:bg-white/10" data-testid="coach-skip">
        Skip tips
      </button>
    </div>
  );
}

function Arrow({ dir }: { dir: "left" | "right" }) {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" className="shrink-0 text-white" aria-hidden>
      <path d={dir === "right" ? "M4 12h13M12 6l6 6-6 6" : "M20 12H7M12 6l-6 6 6 6"} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="square" />
    </svg>
  );
}

export function PositionCard({
  fb,
  state,
  takePct,
  stopPct,
}: {
  fb: RideFeedbackView;
  state: RideState | null;
  takePct: number;
  stopPct: number;
}) {
  const v = fb.view;
  const holding = v.kind === "holding" || v.kind === "will-sell" || v.kind === "selling";
  const lv = holding && state && state.entryPx > 0 ? railLevels(state.entryPx, takePct, stopPct) : null;
  const pnlTone = v.pnlUsd == null ? "text-bone" : v.pnlUsd >= 0.0005 ? "text-chart" : v.pnlUsd <= -0.0005 ? "text-blood" : "text-bone";
  return (
    <div
      className={`w-full border-2 bg-ink/88 px-3.5 py-1.5 shadow-[0_10px_30px_rgba(0,0,0,.5)] backdrop-blur-md ${holding ? "border-chart/80" : v.kind === "buying" ? "border-[#4d8bff]" : "border-steel"}`}
      data-testid="position-card"
      data-kind={v.kind}
    >
      <div className="flex items-baseline justify-between gap-3">
        <div className="display min-w-0 text-[15px] font-black leading-tight text-bone min-[640px]:text-[18px]">{v.head}</div>
        {v.pnlUsd != null && <div className={`font-telemetry shrink-0 text-[16px] font-bold tabular-nums min-[640px]:text-[18px] ${pnlTone}`}>{money(v.pnlUsd, true)}</div>}
      </div>
      {v.sub && <div className={`font-telemetry text-[12.5px] leading-snug min-[640px]:text-[13.5px] ${v.kind === "holding" ? pnlTone : "text-flat"}`}>{v.sub}</div>}
      {lv && (
        <div className="font-telemetry text-[11.5px] text-flat">
          {lv.take != null && (
            <>
              Take profit <span className="text-chart">{fmtPx(lv.take)}</span> ·{" "}
            </>
          )}
          Stop <span className="text-blood">{fmtPx(lv.stop)}</span>
        </div>
      )}
    </div>
  );
}

/** CASH | HOLD: the outline is where your car is, the fill is what your money holds. */
export function LaneBar({ ticker, carHold, holding, passenger }: { ticker: string; carHold: boolean; holding: boolean; passenger: boolean }) {
  return (
    <div className="grid w-full grid-cols-[2fr_1fr] gap-1.5" data-testid="lane-bar">
      <div
        className={`flex items-center justify-center gap-2 border-[3px] py-1 transition-colors ${!carHold ? "border-[#d6e2f5]" : "border-steel/60"} ${!holding ? "bg-[#9db4d6]/30" : "bg-ink/70"}`}
        data-active={!holding}
      >
        <span className={`display text-[16px] font-black uppercase tracking-[0.08em] min-[640px]:text-[22px] ${!holding ? "text-[#e6eefb]" : "text-flat"}`}>Cash</span>
        {!carHold && <span className="hidden text-[11px] font-bold uppercase text-flat min-[480px]:inline">{passenger ? "autopilot" : "you"}</span>}
      </div>
      <div
        className={`flex items-center justify-center gap-2 border-[3px] py-1 transition-colors ${carHold ? "border-chart" : "border-steel/60"} ${holding ? "bg-chart/30" : "bg-ink/70"}`}
        data-active={holding}
      >
        <span className={`display whitespace-nowrap text-[14px] font-black uppercase tracking-[0.04em] min-[400px]:text-[16px] min-[640px]:text-[22px] ${holding ? "text-chart" : "text-flat"}`}>Hold {ticker}</span>
      </div>
    </div>
  );
}
