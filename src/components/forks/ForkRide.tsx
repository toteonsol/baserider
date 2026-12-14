"use client";
/**
 * A FORK RIDE · the road fills the screen. The drive is the game (score,
 * chain, coins); the forks are the only real trades. When a fork is cued, a
 * loud "Real fork ahead" banner repeats the signs in big type, with the
 * distance to the split; tapping a sign steers the car into that branch.
 */
import { useEffect, useRef, useState } from "react";
import { tickerOf } from "@/lib/usePools";
import { usd } from "@/lib/fmt";
import type { ForkFlow } from "@/lib/forks/useForkFlow";
import type { ForkRideState } from "@/lib/forks/useForkRide";
import { money, sellNet, type Fork } from "@/lib/forks/forks";
import { feesPerHour } from "@/lib/modes/range";
import { POOLS } from "@/lib/modes/config";
import { lpFeePoints } from "@/lib/modes/points";
import { TxLink } from "../TxLink";
import { ExperimentalBadge } from "../modes/Experimental";
import { CupPostBlock, useCupPost } from "../cup/CupPost";
import { ForkRoad, type DistInfo } from "./ForkRoad";

const KIND: Record<Fork["kind"], string> = {
  opening: "Opening",
  dip: "Dip",
  profit: "Profit",
  gate: "Gate",
  lane: "Fee lane",
  "finish-lane": "Finish",
  "finish-hold": "Finish",
};

export function ForkRide({ flow }: { flow: ForkFlow }) {
  const s = flow.ride.state;
  const [now, setNow] = useState(Date.now());
  const steerRef = useRef<((k: number) => void) | null>(null);
  const distRef = useRef<DistInfo | null>(null);
  const [dist, setDist] = useState<DistInfo | null>(null);
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
      setDist(distRef.current ? { ...distRef.current } : null);
    }, 150);
    return () => clearInterval(id);
  }, []);
  if (!s) return null;
  const t = tickerOf(s.settings.stock);
  const left = Math.max(0, s.endsAt - Math.max(now, s.startedAt));
  const riding = s.status === "riding";
  const lastFork = s.forks.at(-1);
  const showLast = lastFork && !s.active && now - (s.lastForkAt || 0) < 5000;

  return (
    <div className="fixed inset-0 z-[90] overflow-hidden bg-ink" data-testid="fork-ride">
      <ForkRoad s={s} onSplit={(id, steer) => void flow.ride.choose(id, steer)} onGame={flow.ride.reportGame} steerRef={steerRef} distRef={distRef} />

      {/* top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2 pt-[max(8px,var(--safe-top))] sm:p-3">
        <div className="pointer-events-auto flex flex-col gap-1">
          <div className="border-2 border-steel bg-ink/80 px-2 py-1 backdrop-blur">
            <div className="display text-[11px] font-black uppercase tracking-wide text-bone sm:text-[12px]">
              {t} · {flow.isQa ? "QA paper ride" : "live on Base"}
            </div>
            <div className="font-telemetry text-[12px] font-bold tabular-nums text-bone" data-testid="fork-price">
              {s.px ? `$${s.px.toFixed(2)}` : "reading"} <Trend s={s} />
            </div>
          </div>
          <div
            className={`display w-fit border px-1.5 py-0.5 text-[9.5px] font-black uppercase tracking-[0.1em] sm:text-[10.5px] ${s.quiet ? "border-flat-dim bg-ink/80 text-flat" : "border-[#4d8bff] bg-[#0052FF]/25 text-bone"}`}
            data-testid="market-line"
          >
            {s.quiet ? "Market quiet: game ride" : `Road follows ${t} live`}
          </div>
        </div>
        <div className="pointer-events-auto flex flex-col items-end gap-1">
          <div className="flex items-center gap-1.5">
            <span className="font-telemetry border-2 border-steel bg-ink/80 px-2 py-1 text-[13px] font-bold tabular-nums text-bone" data-testid="fork-clock">
              {Math.floor(left / 60000)}:{String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}
            </span>
            {(riding || s.status === "countdown") && (
              <button onClick={() => flow.ride.endNow()} className="display border-2 border-blood bg-ink/80 px-2.5 py-1 text-[10.5px] font-black uppercase text-bone hover:bg-blood/20" data-testid="fork-end">
                End ride
              </button>
            )}
          </div>
          <button
            onClick={() => flow.ride.setAutopilot(!s.settings.autopilot)}
            aria-pressed={s.settings.autopilot}
            className={`display flex items-center gap-1.5 border-2 bg-ink/80 px-2 py-1 text-[10px] font-black uppercase ${s.settings.autopilot ? "border-[#ffd166] text-bone" : "border-steel text-flat"}`}
            data-testid="fork-autopilot"
          >
            <span className={`h-2 w-2 ${s.settings.autopilot ? "bg-[#ffd166]" : "bg-steel"}`} aria-hidden /> Autopilot {s.settings.autopilot ? "on: takes defaults" : "off"}
          </button>
          <Score s={s} />
        </div>
      </div>

      {/* the fork banner */}
      {s.active && (s.status === "riding" || s.status === "finishing") && <ForkBanner f={s.active} dist={dist?.forkId === s.active.id ? dist : null} onSteer={(k) => steerRef.current?.(k)} autopilot={s.settings.autopilot} />}
      {showLast && lastFork && (
        <div className="pointer-events-none absolute inset-x-0 top-[128px] flex justify-center px-3 sm:top-[110px]">
          <div className="border-2 border-steel bg-ink/90 px-3 py-1.5 text-center text-[12.5px] text-bone" data-testid="fork-taken">
            <b className="display uppercase">{lastFork.branches[lastFork.chosen ?? 0]?.label}</b>
            <span className="text-flat"> · {lastFork.how === "steered" ? "you steered" : lastFork.how === "autopilot" ? "autopilot" : "default"}</span>
            {lastFork.result && lastFork.result !== lastFork.branches[lastFork.chosen ?? 0]?.label && <div className="text-[11.5px] text-flat">{lastFork.result}</div>}
          </div>
        </div>
      )}
      {s.busy && (
        <div className="pointer-events-none absolute inset-x-0 top-[128px] flex justify-center sm:top-[110px]">
          <div className="border-2 border-[#4d8bff] bg-ink/90 px-3 py-1.5 text-[12px] font-bold text-bone" role="status">
            {s.busy}: working on {flow.isQa ? "paper" : "Base"}, no popup
          </div>
        </div>
      )}

      {/* what the ride holds */}
      <Holding s={s} ticker={t} />

      {s.status === "opening" && <Center>Reading the {t} pool price</Center>}
      {s.status === "countdown" && <Countdown at={s.startedAt} now={now} />}
      {s.status === "done" && <Result flow={flow} s={s} ticker={t} />}
    </div>
  );
}

function Trend({ s }: { s: ForkRideState }) {
  const n = s.series.length;
  if (n < 2) return null;
  const d = s.series[n - 1] - s.series[Math.max(0, n - 4)];
  if (Math.abs(d) < 1e-9) return <span className="text-flat">flat road</span>;
  return d > 0 ? <span className="text-chart">uphill</span> : <span className="text-blood">downhill</span>;
}

function Score({ s }: { s: ForkRideState }) {
  const g = s.game;
  return (
    <div className="border-2 border-steel bg-ink/80 px-2 py-1 text-right" data-testid="fork-score">
      <div className="font-telemetry text-[18px] font-black leading-none tabular-nums text-bone sm:text-[22px]">{g.score.toLocaleString("en-US")}</div>
      <div className="mt-0.5 text-[10px] font-bold uppercase tracking-wide text-flat">
        chain <span className={g.chain >= 5 ? "text-[#ffd166]" : "text-bone"}>x{g.chain}</span> · coins {g.coins} · crashes {g.crashes}
      </div>
    </div>
  );
}

function Holding({ s, ticker }: { s: ForkRideState; ticker: string }) {
  const l = s.lane;
  if (s.status === "done" || s.status === "opening") return null;
  let body: React.ReactNode = <span className="text-flat">No position. Just driving.</span>;
  if (l?.open) {
    const on = s.px > l.range.lo && s.px < l.range.hi;
    // the counter ticks between reads at the pool's measured fee rate
    const tick = on ? (feesPerHour(l.L, POOLS[s.settings.stock].feePerLDay) * Math.max(0, Date.now() - l.feesAt)) / 3_600_000 : 0;
    body = (
      <>
        <span className="flex flex-wrap items-center gap-1.5">
          <b className={on ? "text-[#ffd166]" : "text-blood"}>Fee lane {on ? "in range" : "out of range"}</b> <ExperimentalBadge />
        </span>
        <span className="font-telemetry tabular-nums text-bone" data-testid="fee-counter">
          fees ${(l.fees + l.feesCollected + tick).toFixed(6)} · ${l.range.lo.toFixed(2)} to ${l.range.hi.toFixed(2)}
        </span>
      </>
    );
  } else if (s.held > 0) {
    const net = sellNet({ held: s.held, px: s.px, costBasis: s.costBasis, gwei: 0.006, ethUsd: 1470 });
    body = (
      <>
        <b className="text-bone">
          Holding {s.held.toPrecision(3)} {ticker}
        </b>
        <span className="font-telemetry tabular-nums">
          worth {usd(s.held * s.px)} · <span className={net >= 0 ? "text-chart" : "text-blood"}>{money(net, true)} if sold</span>
        </span>
      </>
    );
  }
  return (
    <div className="pointer-events-none absolute bottom-[max(10px,var(--safe-bottom))] inset-x-2 max-w-none sm:inset-x-auto sm:max-w-[40%] border-2 border-steel bg-ink/80 px-2 py-1 text-[11px] leading-snug backdrop-blur sm:left-3 sm:text-[12px]" data-testid="fork-holding">
      <div className="flex flex-col">{body}</div>
    </div>
  );
}

function ForkBanner({ f, dist, onSteer, autopilot }: { f: Fork; dist: DistInfo | null; onSteer: (k: number) => void; autopilot: boolean }) {
  const finish = f.kind.startsWith("finish");
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[128px] flex justify-center px-2 sm:top-[96px]" data-testid="fork-banner" data-kind={f.kind}>
      <div className="w-full max-w-[760px]">
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-center">
          <span className={`display animate-pulse border-2 px-2 py-0.5 text-[12px] font-black uppercase tracking-[0.14em] sm:text-[14px] ${finish ? "border-bone bg-bone text-ink" : "border-[#ffd166] bg-[#ffd166] text-ink"}`}>
            {finish ? "Finish fork" : "Real fork ahead"}
          </span>
          <span className="font-telemetry text-[12px] font-bold text-bone">{dist ? `split in ${Math.round(dist.meters)} m` : ""}</span>
        </div>
        <div className="display mt-1 text-center text-[13px] font-black uppercase leading-tight text-bone [text-shadow:_0_2px_8px_rgba(0,0,0,.9)] sm:text-[16px]">{f.title}</div>
        <div className={`mt-1.5 grid gap-1.5 ${f.branches.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
          {f.branches.map((b, k) => {
            const here = dist?.inBranch === k;
            return (
              <button
                key={k}
                onClick={() => onSteer(k)}
                className={`pointer-events-auto relative border-2 bg-ink/90 px-1.5 py-1.5 text-left backdrop-blur sm:px-2.5 sm:py-2 ${b.smart ? "border-[#ffd166] shadow-[0_0_18px_rgba(255,209,102,.45)]" : "border-steel"} ${here ? "outline outline-2 outline-offset-1 outline-[#4d8bff]" : ""}`}
                data-testid={`fork-branch-${k}`}
                aria-label={`Steer to ${b.label}`}
              >
                <div className="text-[9px] font-black uppercase tracking-[0.12em] text-flat sm:text-[10px]">
                  {k === 0 ? "Left" : k === f.branches.length - 1 ? "Right" : "Middle"}
                  {here ? <span className="text-[#4d8bff]"> · you are here</span> : null}
                </div>
                <div className="display mt-0.5 text-[12px] font-black uppercase leading-tight text-bone sm:text-[15px]">{b.label}</div>
                <div className="mt-0.5 text-[10.5px] leading-snug text-flat sm:text-[12px]">{b.stakes}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {b.smart && <span className="display border border-[#ffd166] px-1 text-[8.5px] font-black uppercase tracking-wide text-[#ffd166] sm:text-[9.5px]">Smart Drive</span>}
                  {b.safe && <span className="display border border-flat-dim px-1 text-[8.5px] font-black uppercase tracking-wide text-flat sm:text-[9.5px]">Default</span>}
                </div>
              </button>
            );
          })}
        </div>
        <p className="mx-auto mt-1 max-w-[620px] text-center text-[10.5px] leading-snug text-bone/90 [text-shadow:_0_1px_6px_rgba(0,0,0,.9)] sm:text-[11.5px]">
          {f.why}{" "}
          {autopilot ? (
            "Autopilot is on: it takes the default."
          ) : dist?.steered ? (
            "You are steering: the branch you are in at the split is your choice."
          ) : (
            <b>Steer into a branch, or tap a sign. Do nothing and you take the default.</b>
          )}
        </p>
      </div>
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <div className="border-2 border-steel bg-ink/90 px-4 py-2 text-[13px] text-bone">{children}</div>
    </div>
  );
}

function Countdown({ at, now }: { at: number; now: number }) {
  const n = Math.max(1, Math.ceil((at - now) / 1000));
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center bg-ink/40 px-4 text-center" data-testid="fork-countdown">
      <div className="display text-[84px] font-black leading-none text-bone">{n}</div>
      <p className="mt-3 max-w-[420px] text-[13px] leading-snug text-bone">
        Dodge traffic and collect coins for score. Real money moves only at forks: steer into the branch you want. Arrow keys or A and D; on a phone, hold either side of the road.
      </p>
    </div>
  );
}

function Stat({ k, v, tone = "" }: { k: string; v: string; tone?: string }) {
  return (
    <div className="border border-hairline bg-ink px-2 py-1.5">
      <div className="text-[10px] font-bold uppercase tracking-wide text-flat-dim">{k}</div>
      <div className={`font-telemetry text-[14px] font-bold tabular-nums ${tone || "text-bone"}`}>{v}</div>
    </div>
  );
}

function Result({ flow, s, ticker }: { flow: ForkFlow; s: ForkRideState; ticker: string }) {
  const fees = s.lane?.feesCollected ?? 0;
  const post = useCupPost({ live: !flow.isQa, qa: flow.isQa, stock: s.settings.stock, txHashes: s.swapTxs, lpTxHashes: s.lpTxs, clientPoints: s.points });
  const traded = s.swapTxs.length + s.lpTxs.length > 0 || (flow.isQa && (s.spent > 0 || !!s.lane));
  return (
    <div className="absolute inset-0 z-30 flex items-start justify-center overflow-y-auto bg-ink/90 p-3 backdrop-blur-sm sm:items-center sm:p-4" data-testid="fork-result">
      <div className="my-auto w-full max-w-[560px] border-2 border-steel bg-ink-soft p-4">
        <div className="display text-[18px] font-black uppercase text-bone">Ride over · {ticker}</div>
        <p className="mt-1 text-[13px] text-bone">{s.final?.line}</p>
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          <Stat k="Score" v={s.game.score.toLocaleString("en-US")} />
          <Stat k="Best chain" v={`x${s.game.bestChain}`} />
          <Stat k="Coins" v={String(s.game.coins)} />
          <Stat k="Crashes" v={String(s.game.crashes)} tone={s.game.crashes ? "text-blood" : ""} />
          <Stat k="Ride points" v={String(s.points)} />
          <Stat k="Distance" v={`${(s.game.meters / 1000).toFixed(1)} km`} />
        </div>
        <div className="display mt-3 text-[10.5px] font-bold uppercase tracking-[0.14em] text-flat">Your forks</div>
        <ol className="mt-1 space-y-1" data-testid="fork-list">
          {s.forks.map((f) => {
            const b = f.branches[f.chosen ?? 0];
            return (
              <li key={f.id} className="border border-hairline bg-ink px-2 py-1.5 text-[12px] leading-snug">
                <span className="display text-[10px] font-black uppercase tracking-wide text-flat">{KIND[f.kind]}</span> <b className="text-bone">{b?.label}</b>
                <span className="text-flat"> · {f.how === "steered" ? "you steered" : f.how === "autopilot" ? "autopilot" : "default"}</span>
                {b?.smart && <span className="text-[#ffd166]"> · Smart Drive&apos;s pick</span>}
                {f.result && f.result !== b?.label && <div className="text-flat">{f.result}</div>}
              </li>
            );
          })}
        </ol>
        <div className="mt-3 grid grid-cols-2 gap-1.5">
          <Stat k="Spent on stock" v={usd(s.spent)} />
          <Stat k="Sold for" v={usd(s.received)} />
          {s.lane && <Stat k="Fees collected" v={`$${fees.toFixed(6)}`} tone="text-chart" />}
          {s.lane && <Stat k="Fee points (server checks)" v={String(lpFeePoints(fees))} />}
          <Stat k="Costs paid" v={`$${s.costs.toFixed(3)}`} />
          <Stat k={`${ticker} kept`} v={s.held > 0 ? s.held.toPrecision(3) : "0"} />
        </div>
        {s.txs.length > 0 && !flow.isQa && (
          <div className="mt-3 flex flex-wrap gap-x-2 text-[12px] text-flat">
            Every move on BaseScan: {s.txs.map((h) => <TxLink key={h} hash={h} />)}
          </div>
        )}
        <p className="mt-2 text-[11.5px] leading-snug text-flat">
          {flow.isQa
            ? "This was a QA paper ride: nothing was sent and nothing scores."
            : traded
              ? "Your score goes to the weekly board with this ride's real trades, once you sign below."
              : "No fork trade this ride, so it does not count on the weekly board: the Cup counts rides with at least one real trade."}
        </p>
        {flow.closing && <p className="mt-2 text-[12px] text-bone" data-testid="fork-closing">{flow.closing}</p>}
        <CupPostBlock post={post} />
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={flow.exit} className="display border-2 border-[#0052FF] bg-[#0052FF] px-4 py-2 text-[12px] font-black uppercase text-white" data-testid="fork-done">
            Done
          </button>
          <button
            onClick={() => {
              flow.exit();
              flow.open(s.settings.stock);
            }}
            className="display border-2 border-steel px-4 py-2 text-[12px] font-black uppercase text-bone hover:border-[#4d8bff]"
            data-testid="fork-again"
          >
            Ride again
          </button>
        </div>
      </div>
    </div>
  );
}
