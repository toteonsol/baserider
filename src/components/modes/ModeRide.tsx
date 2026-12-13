"use client";
/**
 * A MODE RIDE · the road on the left (or on top on a phone), the mode's
 * panel beside it: what the ride holds, what it would get on exit, what
 * Smart Drive is doing and why, and the rider's controls. The end never
 * sells by itself: the rider chooses.
 */
import { useEffect, useState } from "react";
import { tickerOf } from "@/lib/usePools";
import { usd } from "@/lib/fmt";
import { exitLine, ilLine } from "@/lib/modes/range";
import { avgPrice, gateDistance, MILES_DEFAULT } from "@/lib/modes/drive";
import type { ModeFlow } from "@/lib/modes/useModeFlow";
import type { ModeRideState } from "@/lib/modes/useModeRide";
import { lpFeePoints } from "@/lib/modes/points";
import { TxLink } from "../TxLink";
import { ExperimentalNote, ExperimentalBadge } from "./Experimental";
import { ModeRoad } from "./ModeRoad";
import { CupPostBlock, useCupPost } from "../cup/CupPost";

const TITLE = { range: "Range Rider", miles: "Miles buy stock", gates: "Gates", convoy: "Convoy" } as const;

export function ModeRide({ flow }: { flow: ModeFlow }) {
  const s = flow.ride.state;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  // throttle on the keyboard for Miles
  useEffect(() => {
    if (s?.settings.mode !== "miles") return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp") flow.ride.setThrottle((flow.ride.state?.throttle ?? 0.4) + 0.1);
      if (e.key === "ArrowDown") flow.ride.setThrottle((flow.ride.state?.throttle ?? 0.4) - 0.1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [s?.settings.mode, flow.ride]);
  if (!s) return null;
  const t = tickerOf(s.settings.stock);
  const left = Math.max(0, s.endsAt - now);
  const riding = s.status === "riding" || s.status === "busy";

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-ink lg:flex-row" data-testid="mode-ride">
      <div className="relative h-[46dvh] min-h-[260px] shrink-0 lg:h-full lg:flex-1">
        <ModeRoad s={s} />
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2.5 pt-[max(10px,var(--safe-top))]">
          <div className="pointer-events-auto border-2 border-steel bg-ink/85 px-2.5 py-1.5">
            <div className="display text-[12px] font-black uppercase tracking-wide text-bone">
              {TITLE[s.settings.mode]} · {t}
            </div>
            <div className="mt-0.5 flex items-center gap-2">
              <ExperimentalBadge />
              <span className="font-telemetry text-[10.5px] text-flat">{flow.isQa ? "QA paper ride" : "live on Base"}</span>
            </div>
          </div>
          <div className="pointer-events-auto flex items-center gap-2">
            <span className="font-telemetry border-2 border-steel bg-ink/85 px-2 py-1.5 text-[13px] font-bold tabular-nums text-bone" data-testid="mode-clock">
              {Math.floor(left / 60000)}:{String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}
            </span>
            {riding && (
              <button onClick={() => flow.ride.end("You ended the ride.")} className="display border-2 border-blood bg-ink/85 px-3 py-1.5 text-[11px] font-black uppercase text-bone hover:bg-blood/20" data-testid="mode-end">
                End ride
              </button>
            )}
          </div>
        </div>
      </div>

      <aside className="min-h-0 flex-1 overflow-y-auto border-t-2 border-steel bg-ink-soft p-3 pb-[max(16px,var(--safe-bottom))] lg:w-[400px] lg:flex-none lg:border-l-2 lg:border-t-0">
        <ExperimentalNote className="mb-2" />
        {s.status === "opening" && <p className="text-[13px] text-bone">Opening the ride on Base, no popup. This takes a few seconds.</p>}
        {s.settings.mode === "range" && <RangePanel flow={flow} s={s} ticker={t} />}
        {s.settings.mode === "miles" && <MilesPanel flow={flow} s={s} ticker={t} />}
        {s.settings.mode === "gates" && <GatesPanel flow={flow} s={s} ticker={t} />}
        <Log s={s} paper={flow.isQa} />
      </aside>

      {(s.status === "choose" || s.status === "ending") && <EndChoice flow={flow} s={s} ticker={t} />}
      {s.status === "done" && <Result flow={flow} s={s} ticker={t} />}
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

function Toggle({ on, label, onClick, testid }: { on: boolean; label: string; onClick: () => void; testid?: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      data-testid={testid}
      className={`display flex items-center gap-2 border-2 px-2.5 py-1.5 text-[11px] font-black uppercase ${on ? "border-[#ffd166] bg-[#ffd166]/15 text-bone" : "border-steel text-flat"}`}
    >
      <span className={`h-2.5 w-2.5 ${on ? "bg-[#ffd166]" : "bg-steel"}`} aria-hidden /> {label} {on ? "on" : "off"}
    </button>
  );
}

function RangePanel({ flow, s, ticker }: { flow: ModeFlow; s: ModeRideState; ticker: string }) {
  const r = s.road;
  const ro = r?.ro;
  const busy = s.status === "busy";
  if (!r) return null;
  const onShare = r.onMs / Math.max(1, Date.now() - r.openedAt);
  return (
    <div data-testid="range-panel">
      <div className="grid grid-cols-2 gap-1.5">
        <Stat k="Fees earned" v={`$${(r.fees + r.feesCollected).toFixed(5)}`} tone="text-chart" />
        <Stat k="On the road" v={ro ? (ro.onRoad ? "yes" : "off") : "closed"} tone={ro?.onRoad ? "text-chart" : "text-blood"} />
        <Stat k="Position worth" v={ro ? usd(ro.value) : "n/a"} />
        <Stat k="Costs paid" v={`$${r.costs.toFixed(3)}`} />
        <Stat k="Net vs what went in" v={ro ? `${ro.net >= 0 ? "+" : "-"}$${Math.abs(ro.net).toFixed(3)}` : "n/a"} tone={ro && ro.net < 0 ? "text-blood" : "text-chart"} />
        <Stat k="Time on road" v={`${Math.round(onShare * 100)}%`} />
      </div>
      {ro && (
        <div className="mt-2 border border-hairline bg-ink px-2.5 py-2 text-[12px] leading-snug text-bone" data-testid="exit-readout">
          {exitLine(ro, ticker)}
          <div className="mt-1 text-flat">{ilLine(ro)}</div>
        </div>
      )}
      <div className="mt-2 border-2 border-[#ffd166]/60 bg-[#ffd166]/5 px-2.5 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="display text-[11px] font-black uppercase tracking-wide text-[#ffd166]">Smart Drive</span>
          <Toggle on={s.settings.autopilot} label="Autopilot" onClick={() => flow.ride.setDrive({ autopilot: !s.settings.autopilot })} testid="autopilot" />
        </div>
        <p className="mt-1 text-[12px] leading-snug text-bone" data-testid="smart-drive-line">
          {r.drive}
        </p>
        <p className="mt-1 text-[11px] leading-snug text-flat">
          The yellow line is where Smart Drive would center the road. Off the road for {s.settings.offRoadSec}s it will{" "}
          {s.settings.offRoad === "exit" ? "exit to USDC" : "recenter, only if that costs no more than the fees it is likely to earn"}
          {s.settings.autopilot ? "" : " once you tap"}. Max loss {usd(s.settings.maxLossUsd)} always exits.
        </p>
        {r.ask && (
          <div className="mt-2 flex flex-wrap gap-2" data-testid="drive-ask">
            <button disabled={busy} onClick={() => void (r.ask === "exit" ? flow.ride.exitToUsdc("You chose exit to USDC.") : flow.ride.recenter(s.ghost))} className="display border-2 border-[#ffd166] bg-[#ffd166] px-3 py-1.5 text-[11px] font-black uppercase text-ink disabled:opacity-50">
              {r.ask === "exit" ? "Exit to USDC now" : "Recenter now"}
            </button>
          </div>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button
            disabled={busy || !r.open}
            onClick={() => void flow.ride.recenter(s.ghost)}
            className="display border-2 border-steel px-2.5 py-1.5 text-[10.5px] font-black uppercase text-bone hover:border-[#ffd166] disabled:opacity-40"
            data-testid="steer-ghost"
          >
            Steer to the line
          </button>
          {(["exit", "recenter"] as const).map((o) => (
            <button
              key={o}
              onClick={() => flow.ride.setDrive({ offRoad: o })}
              aria-pressed={s.settings.offRoad === o}
              className={`display border-2 px-2.5 py-1.5 text-[10.5px] font-black uppercase ${s.settings.offRoad === o ? "border-[#4d8bff] bg-[#0052FF]/20 text-bone" : "border-steel text-flat"}`}
            >
              Off road: {o === "exit" ? "exit to USDC" : "recenter"}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-[10.5px] leading-snug text-flat-dim">Steer to the line closes this road and opens a new one around the line. It costs network fees and a swap fee, shown in the log.</p>
      </div>
    </div>
  );
}

function MilesPanel({ flow, s, ticker }: { flow: ModeFlow; s: ModeRideState; ticker: string }) {
  const m = s.miles;
  const avg = avgPrice(m);
  const value = s.held * s.px;
  return (
    <div data-testid="miles-panel">
      <div className="grid grid-cols-2 gap-1.5">
        <Stat k="Distance" v={`${Math.round(m.meters).toLocaleString("en-US")} m`} />
        <Stat k="Owed, next buy at $1" v={`$${m.owed.toFixed(2)}`} />
        <Stat k={`${ticker} bought`} v={m.bought ? m.bought.toPrecision(3) : "0"} tone="text-chart" />
        <Stat k="Average price" v={avg ? `$${avg.toFixed(2)}` : "n/a"} />
        <Stat k="Spent" v={usd(m.spent)} />
        <Stat k="Worth now" v={usd(value)} tone={value < m.spent ? "text-blood" : "text-chart"} />
      </div>
      <div className="mt-2 border-2 border-[#ffd166]/60 bg-[#ffd166]/5 px-2.5 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="display text-[11px] font-black uppercase tracking-wide text-[#ffd166]">Speed</span>
          <Toggle on={s.smartMiles} label="Smart Drive" onClick={() => flow.ride.setSmartMiles(!s.smartMiles)} testid="smart-miles" />
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(s.throttle * 100)}
          onChange={(e) => flow.ride.setThrottle(Number(e.target.value) / 100)}
          className="mt-2 w-full accent-[#4d8bff]"
          aria-label="Speed"
          data-testid="miles-throttle"
        />
        <p className="mt-1 text-[11.5px] leading-snug text-bone">
          {Math.round(10 + 30 * s.throttle)} m/s. Every {MILES_DEFAULT.metersPerStep} m owes ${MILES_DEFAULT.usdPerStep.toFixed(2)} of {ticker}. Buys go in batches of at least ${MILES_DEFAULT.minBuyUsd}, at most one every {MILES_DEFAULT.minGapSec}s, up to {usd(s.settings.budgetUsd, 0)}.
        </p>
        <p className="mt-1 text-[11px] leading-snug text-flat">
          Smart Drive slows down when the price runs above its recent line and speeds up below it, so more of the buying happens on dips. Up and down arrows work too. Max loss {usd(s.settings.maxLossUsd)} stops the buying.
        </p>
      </div>
    </div>
  );
}

function GatesPanel({ flow, s, ticker }: { flow: ModeFlow; s: ModeRideState; ticker: string }) {
  const [err, setErr] = useState<string | null>(null);
  const preset = flow.presets.find((p) => p.id === "normal")?.w ?? 0.01;
  const dists = [preset / 4, preset / 2, preset].map((d) => Math.max(0.0015, d));
  const place = (side: "buy" | "sell", d: number) => setErr(flow.ride.placeGate(side, s.px * (side === "buy" ? 1 - d : 1 + d)));
  const open = s.gates.filter((g) => g.status !== "cancelled");
  return (
    <div data-testid="gates-panel">
      <div className="grid grid-cols-3 gap-1.5">
        <Stat k={`${ticker} held`} v={s.held ? s.held.toPrecision(3) : "0"} />
        <Stat k="Spent" v={usd(s.spent)} />
        <Stat k="Received" v={usd(s.received)} />
      </div>
      <div className="mt-2 border-2 border-[#ffd166]/60 bg-[#ffd166]/5 px-2.5 py-2">
        <div className="display text-[11px] font-black uppercase tracking-wide text-[#ffd166]">Drop a gate on the road ahead</div>
        <p className="mt-0.5 text-[11px] leading-snug text-flat">Smart Drive spaces the choices by how much {ticker} has been moving. A buy gate buys {usd(s.settings.gateUsd, 0)}; a sell gate sells what this ride bought.</p>
        {(["buy", "sell"] as const).map((side) => (
          <div key={side} className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className={`display w-11 text-[10.5px] font-black uppercase ${side === "buy" ? "text-chart" : "text-blood"}`}>{side}</span>
            {dists.map((d) => (
              <button
                key={d}
                disabled={s.status !== "riding"}
                onClick={() => place(side, d)}
                className={`font-telemetry border-2 px-2 py-1 text-[11px] font-bold disabled:opacity-40 ${side === "buy" ? "border-chart/60 text-chart hover:bg-chart/10" : "border-blood/60 text-blood hover:bg-blood/10"}`}
                data-testid={`gate-${side}-${dists.indexOf(d)}`}
              >
                {side === "buy" ? "-" : "+"}
                {(d * 100).toFixed(2)}% · ${(s.px * (side === "buy" ? 1 - d : 1 + d)).toFixed(2)}
              </button>
            ))}
          </div>
        ))}
        {err && <p className="mt-1.5 text-[11.5px] text-blood">{err}</p>}
      </div>
      {open.length > 0 && (
        <ul className="mt-2 space-y-1" data-testid="gate-list">
          {open.map((g) => {
            const d = gateDistance(g.px, s.px);
            return (
              <li key={g.id} className="flex items-center justify-between gap-2 border border-hairline bg-ink px-2 py-1.5 text-[12px]">
                <span className={g.side === "buy" ? "text-chart" : "text-blood"}>
                  {g.side === "buy" ? "Buy" : "Sell"} at ${g.px.toFixed(2)}
                </span>
                <span className="font-telemetry text-[11px] text-flat">
                  {g.status === "open" ? `${d.usd >= 0 ? "+" : "-"}$${Math.abs(d.usd).toFixed(2)} · ${(Math.abs(d.pct) * 100).toFixed(2)}% · ${d.meters.toFixed(1)} m` : g.status}
                </span>
                {g.status === "open" ? (
                  <button onClick={() => flow.ride.cancelGate(g.id)} className="text-[11px] font-bold uppercase text-flat underline hover:text-bone">
                    Remove
                  </button>
                ) : g.tx ? (
                  <TxLink hash={g.tx} />
                ) : (
                  <span />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Log({ s, paper }: { s: ModeRideState; paper: boolean }) {
  if (!s.log.length) return null;
  const tone = { good: "text-chart", info: "text-bone", warn: "text-[#ffd166]", bad: "text-blood" } as const;
  return (
    <ol className="mt-3 space-y-1 border-t border-hairline pt-2" data-testid="mode-log">
      {[...s.log].reverse().slice(0, 8).map((l) => (
        <li key={l.at + l.text} className={`text-[11.5px] leading-snug ${tone[l.tone]}`}>
          {l.text} {l.tx && !paper && <TxLink hash={l.tx} />}
        </li>
      ))}
    </ol>
  );
}

function EndChoice({ flow, s, ticker }: { flow: ModeFlow; s: ModeRideState; ticker: string }) {
  const busy = s.status === "ending";
  const road = s.road?.open;
  const ro = s.road?.ro;
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-ink/85 p-4 backdrop-blur-sm" data-testid="mode-end-choice">
      <div className="w-full max-w-[520px] border-2 border-steel bg-ink-soft p-4">
        <div className="display text-[18px] font-black uppercase text-bone">The ride is over</div>
        <p className="mt-1 text-[13px] text-flat">
          {s.endReason} {!road && s.held <= 0 ? "Everything is in USDC now: nothing is left to keep or sell." : "You choose what happens to what is left."}
        </p>
        {road && ro && <p className="mt-2 border border-hairline bg-ink px-2.5 py-2 text-[12.5px] text-bone">{exitLine(ro, ticker)}</p>}
        {!road && s.held > 0 && (
          <p className="mt-2 border border-hairline bg-ink px-2.5 py-2 text-[12.5px] text-bone">
            This ride holds {s.held.toPrecision(3)} {ticker}, worth about {usd(s.held * s.px)} now.
          </p>
        )}
        <div className="mt-3 grid gap-2">
          {road ? (
            <>
              <Choice disabled={busy} onClick={() => void flow.ride.finish("keep")} title="Keep the road earning" line="It stays in your ride account and earns fees while the price is on it. Withdraw any time from You or Money." testid="choose-keep-road" />
              <Choice disabled={busy} onClick={() => void flow.ride.finish("close")} title="Close and collect" line={`USDC and ${ticker} come back, with the fees, and go home to your Base Account.`} testid="choose-close-road" />
              <Choice disabled={busy} onClick={() => void flow.ride.finish("sell")} title="Close and sell to USDC" line={`Also sells the ${ticker} it returns. One more swap and its costs.`} testid="choose-sell-road" />
            </>
          ) : s.held <= 0 ? (
            <Choice disabled={busy} onClick={() => void flow.ride.finish("keep")} title="See the result" line="Your USDC goes home to your Base Account." testid="choose-result" />
          ) : (
            <>
              <Choice disabled={busy} onClick={() => void flow.ride.finish("keep")} title="Keep holding" line={`Your ${ticker} goes home to your Base Account. No sale, no swap cost.`} testid="choose-keep" />
              <Choice disabled={busy || s.held <= 0} onClick={() => void flow.ride.finish("sell")} title="Sell" line={`Sells the ${ticker} this ride holds to USDC now.`} testid="choose-sell" />
            </>
          )}
        </div>
        {busy && <p className="mt-2 text-[12px] text-flat">Working on Base, no popup.</p>}
      </div>
    </div>
  );
}

function Choice({ title, line, onClick, disabled, testid }: { title: string; line: string; onClick: () => void; disabled?: boolean; testid?: string }) {
  return (
    <button onClick={onClick} disabled={disabled} data-testid={testid} className="border-2 border-steel bg-ink px-3 py-2.5 text-left hover:border-[#4d8bff] disabled:opacity-40">
      <div className="display text-[13px] font-black uppercase text-bone">{title}</div>
      <div className="mt-0.5 text-[12px] leading-snug text-flat">{line}</div>
    </button>
  );
}

function Result({ flow, s, ticker }: { flow: ModeFlow; s: ModeRideState; ticker: string }) {
  const fees = s.road ? s.road.feesCollected : 0;
  const post = useCupPost({
    live: !flow.isQa,
    qa: flow.isQa,
    stock: s.settings.stock,
    txHashes: s.swapTxs,
    lpTxHashes: s.lpTxs,
    clientPoints: s.points,
  });
  return (
    <div className="absolute inset-0 z-30 flex items-start justify-center overflow-y-auto bg-ink/90 p-4 backdrop-blur-sm sm:items-center" data-testid="mode-result">
      <div className="my-auto w-full max-w-[540px] border-2 border-steel bg-ink-soft p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="display text-[18px] font-black uppercase text-bone">{TITLE[s.settings.mode]} · {ticker}</div>
          <ExperimentalBadge />
        </div>
        <p className="mt-1 text-[13px] text-bone">{s.final?.line}</p>
        <div className="mt-3 grid grid-cols-2 gap-1.5">
          {s.settings.mode === "range" && <Stat k="Fees collected" v={`$${fees.toFixed(5)}`} tone="text-chart" />}
          {s.settings.mode === "range" && <Stat k="Recenters" v={String(s.road?.recenters ?? 0)} />}
          {s.settings.mode === "miles" && <Stat k="Average price" v={avgPrice(s.miles) ? `$${avgPrice(s.miles).toFixed(2)}` : "n/a"} />}
          {s.settings.mode === "miles" && <Stat k="Ride's average price" v={s.rideAvg ? `$${s.rideAvg.toFixed(2)}` : "n/a"} />}
          {s.settings.mode === "gates" && <Stat k="Gates filled" v={String(s.gates.filter((g) => g.status === "filled").length)} />}
          {s.settings.mode === "range" ? (
            <Stat k="Time on the road" v={s.final ? `${Math.round(100 * s.final.onRoadShare)}%` : "n/a"} />
          ) : (
            <Stat k="Spent on stock" v={usd(s.spent)} />
          )}
          <Stat k="Costs paid" v={`$${s.costs.toFixed(3)}`} />
          <Stat k="Decision points" v={String(s.points)} />
          {s.settings.mode === "range" && <Stat k="Fee points (server checks)" v={String(lpFeePoints(fees))} />}
        </div>
        {s.txs.length > 0 && !flow.isQa && (
          <div className="mt-3 flex flex-wrap gap-x-2 text-[12px] text-flat">
            Every move on BaseScan: {s.txs.map((h) => <TxLink key={h} hash={h} />)}
          </div>
        )}
        <p className="mt-2 text-[11.5px] leading-snug text-flat">
          Points here come from decisions and real fees, not from how much you trade. {flow.isQa ? "This was a QA paper ride: nothing was sent and nothing scores." : ""}
        </p>
        {flow.closing && <p className="mt-2 text-[12px] text-bone" data-testid="mode-closing">{flow.closing}</p>}
        <CupPostBlock post={post} />
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={flow.exit} className="display border-2 border-[#0052FF] bg-[#0052FF] px-4 py-2 text-[12px] font-black uppercase text-white" data-testid="mode-done">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
