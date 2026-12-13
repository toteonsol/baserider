"use client";
/**
 * A MODE'S SETUP · the stock, the mode's few choices with Smart Drive's
 * suggestion already picked, the budget, the risk limits, and the one Base
 * Account approval. Every number the rider sets is shown back in plain words
 * before the approval.
 */
import { STOCK_NAMES, MAX_BUDGET_USD, MIN_BUDGET_USD } from "@/lib/base/config";
import { tickerOf, usePools } from "@/lib/usePools";
import { useDialog, dialogProps } from "@/lib/useDialog";
import { usd } from "@/lib/fmt";
import { feesPerHour, rangeAround, valueOf } from "@/lib/modes/range";
import { POOLS } from "@/lib/modes/config";
import type { ModeFlow } from "@/lib/modes/useModeFlow";
import { ExperimentalNote } from "./Experimental";

const HEAD = {
  range: { title: "Range Rider", line: "The road's edges are a price range in the stock's pool. While the price stays on the road, your small position earns a share of every swap's fee." },
  miles: { title: "Miles buy stock", line: "Drive and the distance buys the stock a few cents at a time, batched into small buys. Speed sets the pace." },
  gates: { title: "Gates", line: "Drop a buy gate below the price or a sell gate above it. When the price reaches a gate during the ride, it fills." },
} as const;

export function ModeSetup({ flow, onMoney }: { flow: ModeFlow; onMoney: () => void }) {
  const dlg = useDialog<HTMLDivElement>(true, () => flow.setSheet(null));
  const pools = usePools();
  const s = flow.settings;
  if (s.mode === ("convoy" as never)) return null;
  const h = HEAD[s.mode];
  const pool = pools[s.stock];
  const road = pool ? rangeAround(pool.mid, s.width) : null;
  const step = flow.step;
  const stepLine =
    step === "gas" ? "Approve the gas top-up in your Coinbase window" : step === "permission" ? `Approve your ${usd(s.budgetUsd, 0)} ride budget in your Coinbase window` : step === "register" ? "Setting up your ride account, no popup" : null;
  // a plain estimate from the pool's own fee rate: no promise
  const feeHour = road && pool ? estimateFeesPerHour(s.stock, s.budgetUsd, s.width, pool.mid) : null;

  return (
    <div ref={dlg} {...dialogProps(`${h.title} setup`)} className="fixed inset-0 z-[82] flex items-end justify-center bg-ink/90 backdrop-blur-md sm:items-center sm:p-4" onClick={() => flow.setSheet(null)}>
      <div className="max-h-[94dvh] w-full max-w-[640px] overflow-y-auto border-2 border-steel bg-ink-soft p-4 pb-[max(16px,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()} data-testid="mode-setup">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="display text-[20px] font-black uppercase text-bone">{h.title}</div>
            <p className="mt-1 text-[13px] leading-snug text-flat">{h.line}</p>
          </div>
          <button onClick={() => flow.setSheet(null)} className="display border-2 border-steel px-2.5 py-1 text-[11px] font-black uppercase text-flat hover:text-bone" aria-label="Close">
            Close
          </button>
        </div>
        <ExperimentalNote className="mt-2" />

        <Label>Stock</Label>
        <div className="grid grid-cols-4 gap-1.5">
          {STOCK_NAMES.map((n) => (
            <button
              key={n}
              onClick={() => flow.update({ stock: n })}
              aria-pressed={s.stock === n}
              className={`border-2 px-2 py-2 text-left ${s.stock === n ? "border-[#4d8bff] bg-[#0052FF]/15" : "border-steel"}`}
            >
              <div className="display text-[13px] font-black text-bone">{tickerOf(n)}</div>
              <div className="font-telemetry text-[11px] text-flat">{pools[n] ? `$${pools[n]!.mid.toFixed(2)}` : "reading"}</div>
            </button>
          ))}
        </div>

        {s.mode === "range" && (
          <>
            <Label>Road width · Smart Drive suggests from recent moves</Label>
            <div className="grid grid-cols-3 gap-1.5" data-testid="width-presets">
              {flow.presets.map((p) => (
                <button key={p.id} onClick={() => flow.update({ width: p.w })} aria-pressed={Math.abs(s.width - p.w) < 1e-9} className={`border-2 px-2 py-2 text-left ${Math.abs(s.width - p.w) < 1e-9 ? "border-[#ffd166] bg-[#ffd166]/10" : "border-steel"}`}>
                  <div className="display text-[13px] font-black uppercase text-bone">{p.label}</div>
                  <div className="font-telemetry text-[11px] text-bone">±{(p.w * 100).toFixed(2)}%</div>
                  <div className="mt-0.5 text-[10.5px] leading-snug text-flat">{p.line}</div>
                </button>
              ))}
            </div>
            {road && (
              <p className="mt-1.5 text-[12px] text-bone">
                Road from <b>${road.lo.toFixed(2)}</b> to <b>${road.hi.toFixed(2)}</b> around ${pool!.mid.toFixed(2)}.
              </p>
            )}
            <Label>Off the road</Label>
            <div className="flex flex-wrap gap-1.5">
              {(["exit", "recenter"] as const).map((o) => (
                <Pill key={o} on={s.offRoad === o} onClick={() => flow.update({ offRoad: o })}>
                  {o === "exit" ? "Exit to USDC" : "Recenter if worth it"}
                </Pill>
              ))}
              {[15, 30, 60].map((n) => (
                <Pill key={n} on={s.offRoadSec === n} onClick={() => flow.update({ offRoadSec: n })}>
                  after {n}s
                </Pill>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Pill on={s.autopilot} onClick={() => flow.update({ autopilot: !s.autopilot })}>
                Smart Drive autopilot {s.autopilot ? "on" : "off"}
              </Pill>
            </div>
            <p className="mt-1 text-[11.5px] leading-snug text-flat">
              With autopilot on, Smart Drive does your off-road choice for you. A recenter only goes when the last one was at least {s.minIntervalSec}s ago and it costs no more than the fees the new road is likely to earn before the ride ends. At this size that is rare: it says so and holds.
            </p>
          </>
        )}

        {s.mode === "gates" && (
          <>
            <Label>Each buy gate buys</Label>
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 5].map((n) => (
                <Pill key={n} on={s.gateUsd === n} onClick={() => flow.update({ gateUsd: n })}>
                  {usd(n, 0)}
                </Pill>
              ))}
            </div>
          </>
        )}

        <Label>Budget for this ride</Label>
        <div className="flex flex-wrap items-center gap-1.5">
          {[5, 10, 20].map((n) => (
            <Pill key={n} on={s.budgetUsd === n} onClick={() => flow.update({ budgetUsd: n })}>
              {usd(n, 0)}
            </Pill>
          ))}
          <span className="text-[11px] text-flat-dim">
            {usd(MIN_BUDGET_USD, 0)} to {usd(MAX_BUDGET_USD, 0)}. Start small.
          </span>
        </div>
        <Label>Max loss · the ride exits or stops buying here</Label>
        <div className="flex flex-wrap gap-1.5">
          {[0.5, 1, 2].map((n) => (
            <Pill key={n} on={s.maxLossUsd === n} onClick={() => flow.update({ maxLossUsd: n })}>
              {usd(n)}
            </Pill>
          ))}
        </div>
        <Label>Ride length</Label>
        <div className="flex flex-wrap gap-1.5">
          {[180, 300, 600].map((n) => (
            <Pill key={n} on={s.durationSec === n} onClick={() => flow.update({ durationSec: n })}>
              {n / 60} min
            </Pill>
          ))}
        </div>

        <div className="mt-3 border border-hairline bg-ink px-3 py-2 text-[12px] leading-snug text-bone" data-testid="mode-summary">
          {s.mode === "range" && (
            <>
              Up to {usd(s.budgetUsd, 0)} goes into the {tickerOf(s.stock)} pool as USDC and {tickerOf(s.stock)}. You pay network fees and LI.FI&apos;s 0.25% swap fee to open, and a little more to close.
              {feeHour != null && (
                <> At last week&apos;s pool activity, a road this size earns roughly ${feeHour.toFixed(5)} an hour while on it. That is far less than the costs for a short ride: keeping the road open longer is how fees add up, and nothing is promised.</>
              )}{" "}
              Off the road it holds only one of the two, and price moves can leave you with less than you put in.
            </>
          )}
          {s.mode === "miles" && <>Up to {usd(s.budgetUsd, 0)} of {tickerOf(s.stock)}, bought in batches of at least $1 as you drive. Each buy pays LI.FI&apos;s 0.25% and about a third of a cent of network fee.</>}
          {s.mode === "gates" && <>Buy gates spend {usd(s.gateUsd, 0)} each, up to {usd(s.budgetUsd, 0)} in all. Sell gates sell only what this ride bought. Gates fill only while the ride is open.</>}{" "}
          At the end nothing sells by itself: you choose to keep or sell.
        </div>

        {flow.error && <p className="mt-2 text-[12.5px] text-blood" role="alert">{flow.error}</p>}
        {stepLine && <p className="mt-2 text-[12.5px] text-bone">{stepLine}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            onClick={() => void flow.approve()}
            disabled={!flow.canLive || !!step}
            className="display border-2 border-[#0052FF] bg-[#0052FF] px-5 py-2.5 text-[13px] font-black uppercase text-white disabled:opacity-50"
            data-testid="mode-approve"
          >
            Approve and ride
          </button>
          {flow.qa && (
            <button onClick={flow.startQa} className="display border-2 border-steel px-4 py-2.5 text-[12px] font-black uppercase text-bone hover:border-[#4d8bff]" data-testid="mode-qa">
              QA paper ride
            </button>
          )}
          {!flow.canLive && flow.why && (
            <span className="text-[12px] text-flat">
              {flow.why}{" "}
              {/sign in|region/i.test(flow.why) ? null : (
                <button onClick={onMoney} className="underline">
                  Money
                </button>
              )}
            </span>
          )}
        </div>
        <p className="mt-2 text-[11px] leading-snug text-flat-dim">One Base Account approval: your budget as a spend permission that ends with the ride. Then no popups. Not advice. Not for US users.</p>
      </div>
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="display mb-1 mt-3 text-[10.5px] font-bold uppercase tracking-[0.14em] text-flat">{children}</div>;
}

function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on} className={`display border-2 px-2.5 py-1.5 text-[11px] font-black uppercase ${on ? "border-[#4d8bff] bg-[#0052FF]/20 text-bone" : "border-steel text-flat hover:text-bone"}`}>
      {children}
    </button>
  );
}

/** Dollars an hour a road of this budget and width would have earned at the pool's last-week fee rate, while on the road. */
function estimateFeesPerHour(stock: keyof typeof POOLS, budget: number, w: number, px: number): number {
  const r = rangeAround(px, w);
  const L = (budget / valueOf(1e12, r, px)) * 1e12;
  return feesPerHour(L, POOLS[stock].feePerLDay);
}
