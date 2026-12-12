"use client";

import { useEffect, useState } from "react";
import Icon from "./brand/Icon";
import { todaysBounties, readStreak, setComplete, todaysBonus } from "@/lib/game/bounties";

/**
 * Arcade cards · Livery v2 landing pieces (blueprint Screen 01).
 *
 * SpecSheet, the COST/$1M plate: our measured cost vs the competition, shown
 * like a car's spec plate. Numbers are REAL session measurements (0.35–0.60bps
 * on RH Lighter BTC Turbo; comparison rows are typical published market rates)
 *, update them only from new measurements, never invent.
 *
 * Cartridges, the games rail: one engine, every cartridge farms. Ride is live;
 * Surfer/Pulse/Depot are in the shop (each ships 3D at-or-above the current
 * ThreeRide bar, that's the fidelity floor, not a hope).
 */

/* THE GRID · four cartridges, each wearing a REAL frame captured from its own
   3D world (public/game/*.jpg). Nobody should have to guess that this is a
   game, the starting grid shows the games themselves. */
const CARTS = [
  {
    key: "ride",
    no: "01",
    title: "Ride",
    desc: "the 3D night drive · right buys, left sells",
    tag: "● LIVE",
    live: true,
    accent: "var(--lav)",
    shot: "/game/ride3d.jpg",
  },
  {
    key: "surfer",
    no: "02",
    title: "Surfer",
    desc: "carve the live price swell · lip buys, trough sells",
    tag: "COMING SOON",
    live: false,
    accent: "#4DC3FF",
    shot: "/game/surf3d.jpg",
  },
  {
    key: "pulse",
    no: "03",
    title: "Pulse",
    desc: "rhythm tunnel · the tempo IS the tape",
    tag: "COMING SOON",
    live: false,
    accent: "var(--papaya)",
    shot: "/game/pulse3d.jpg",
  },
] as const;

export function Cartridges({
  onPlayRide,
  onPlaySurf,
  onPlayPulse,
  cue = false,
}: {
  /** a ride just went live · the grid lights up and RIDE says "start here" */
  cue?: boolean;
  onPlayRide: () => void;
  onPlaySurf: () => void;
  onPlayPulse: () => void;
}) {
  return (
    <div className="mt-6">
      <div className="mb-2.5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <div className="display text-[19px] font-black uppercase text-bone min-[900px]:text-[22px]">The grid</div>
        <div className={`text-[12px] ${cue ? "font-bold text-papaya" : "text-flat"}`}>
          {cue ? "you're LIVE · lane changes ask your wallet for swaps" : "Ride is open now · Surfer and Pulse arrive soon"}
        </div>
        <div className="ml-auto text-[11px] font-bold text-chart">RIDE PLAYABLE NOW</div>
      </div>
      <div className={`grid grid-cols-1 border-2 min-[560px]:grid-cols-3 ${cue ? "border-papaya motion-safe:animate-[rtn-beacon_1.6s_ease-in-out_infinite]" : "border-steel"}`}>
        {CARTS.map((c, i) => (
          <button
            key={c.key}
            onClick={c.live ? onPlayRide : undefined}
            disabled={!c.live}
            aria-disabled={!c.live}
            className={`group relative ${c.live ? "" : "cursor-default grayscale-[60%]"} min-h-[150px] overflow-hidden text-left transition min-[900px]:min-h-[220px] ${
              i < 2 ? "border-b-2 border-dashed border-hairline min-[560px]:border-b-0 min-[560px]:border-r-2" : ""
            }`}
            title={c.live ? "play now · free practice, no wallet" : "coming soon"}
          >
            {/* the real 3D frame from this cartridge's own world */}
            <span
              aria-hidden
              className="absolute inset-0 bg-cover bg-center transition duration-500 group-hover:scale-[1.06]"
              style={{ backgroundImage: `url(${c.shot})` }}
            />
            <span
              aria-hidden
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(180deg, rgba(10,11,13,.5), rgba(10,11,13,.05) 42%, rgba(10,11,13,.92))",
              }}
            />
            <span aria-hidden className="gp-scan" style={{ animationDelay: `${i * 0.8}s` }} />
            <span aria-hidden className="display absolute left-3.5 top-3 text-[26px] font-black leading-none text-bone/35 min-[900px]:text-[32px]">
              {c.no}
            </span>
            {cue && i === 0 ? (
              <span className="display absolute right-3 top-3 bg-papaya px-1.5 py-0.5 text-[9.5px] font-black uppercase tracking-[0.08em] text-white">start here</span>
            ) : (
              <span
                className="absolute right-3 top-3.5 text-[9.5px] font-extrabold uppercase tracking-[0.14em]"
                style={{ color: c.live ? "var(--chart)" : "var(--papaya)" }}
              >
                {c.tag}
              </span>
            )}
            <span className="absolute inset-x-0 bottom-0 flex flex-col gap-0.5 px-3.5 pb-3">
              <span className="display text-[15px] font-bold uppercase leading-tight tracking-wide text-bone min-[900px]:text-[18px]">
                {c.title}
              </span>
              <span className="text-[10px] leading-tight text-bone/70 min-[900px]:text-[11.5px]">{c.desc}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** THE DAILY SET · three bounties, same for every rider, reset at midnight.
 *  The come-back-tomorrow engine: an unfinished set expires; a finished one
 *  asks you to defend the streak. Progress accrues from ANY cartridge. */
export function DailySet() {
  const [set, setSet] = useState<ReturnType<typeof todaysBounties>>([]);
  const [streak, setStreak] = useState(0);
  useEffect(() => {
    const read = () => {
      setSet(todaysBounties());
      setStreak(readStreak().n);
    };
    read();
    const t = setInterval(read, 8000); // live-ish · bounty progress lands between runs
    return () => clearInterval(t);
  }, []);
  if (set.length === 0) return null;
  const done = setComplete();
  return (
    <div className="mt-5 rounded-2xl border border-hairline bg-ink/70 p-4 backdrop-blur-md">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-papaya min-[900px]:text-[12px]">
          <Icon name="spark" size={14} /> today&apos;s set · resets at midnight
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-bold text-amber">
          <SetChain streak={streak} done={done} />
          <span>
            {done
              ? `set complete · +${todaysBonus().toLocaleString()} pts banked, defend it tomorrow`
              : streak > 0
                ? `${streak}-day set streak on the line · finish all 3 for +${Math.min(1500, 500 + 100 * streak).toLocaleString()} pts`
                : "finish all 3 → +500 pts · streaks pay more"}
          </span>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 min-[560px]:grid-cols-3">
        {set.map((b) => (
          <div
            key={b.kind}
            className={`rounded-xl border px-3.5 py-2.5 ${
              b.done ? "border-chart/50 bg-chart/10" : "border-hairline bg-ink-soft/70"
            }`}
          >
            <div className={`text-[13px] font-extrabold ${b.done ? "text-chart" : "text-bone"}`}>
              {b.done ? "✓ " : ""}
              {b.label}
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-hairline/60">
              <div
                className={`h-full rounded-full ${b.done ? "bg-chart" : "bg-gradient-to-r from-papaya to-papaya-hot"}`}
                style={{ width: `${Math.min(100, (b.progress / b.target) * 100)}%` }}
              />
            </div>
            <div className="mt-1 text-[10.5px] tabular-nums text-flat">
              {b.done ? "done" : `${Math.floor(b.progress)} / ${b.target}`}
              {b.world !== "any" && (
                <span className="text-flat-dim">
                  {" "}· {b.world === "ride" ? "Ride" : b.world === "surf" ? "Surfer" : "Pulse"}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* THE STREAK CHAIN · one link per day the set was finished, and today's link
   open (dashed) until all three are done. The bonus grows +100 a day to its
   +1,500 cap on day ten, so the chain is drawn ten links long at most. */
function SetChain({ streak, done }: { streak: number; done: boolean }) {
  const lit = Math.min(done ? 10 : 9, Math.max(0, streak));
  const cells = lit + (done ? 0 : 1);
  return (
    <span
      className="relative inline-flex shrink-0 items-center gap-[3px]"
      role="img"
      aria-label={`${streak}-day set streak · today's set ${done ? "done" : "still open"}`}
    >
      <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-amber/35" aria-hidden />
      {Array.from({ length: cells }, (_, i) => {
        const today = i === cells - 1;
        return (
          <span
            key={i}
            className={`relative h-[9px] w-[9px] ${
              i < lit ? (today && done ? "bg-amber ring-1 ring-papaya ring-offset-1 ring-offset-ink" : "bg-amber") : "border border-dashed border-amber bg-ink"
            }`}
          />
        );
      })}
    </span>
  );
}
