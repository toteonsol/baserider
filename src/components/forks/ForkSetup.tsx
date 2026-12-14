"use client";
/**
 * THE FORK RIDE SETUP · the stock, what each fork would do (the opening
 * buy, the fee lane, the dip buy, an optional gate), the budget and the one
 * Base Account approval. Every number shows back in plain words before the
 * approval.
 */
import { useState } from "react";
import { STOCK_NAMES, MAX_BUDGET_USD, MIN_BUDGET_USD } from "@/lib/base/config";
import { tickerOf, usePools } from "@/lib/usePools";
import { useDialog, dialogProps } from "@/lib/useDialog";
import { usd } from "@/lib/fmt";
import { rangeAround } from "@/lib/modes/range";
import type { ForkFlow } from "@/lib/forks/useForkFlow";
import { ExperimentalBadge } from "../modes/Experimental";

export function ForkSetup({ flow, onMoney }: { flow: ForkFlow; onMoney: () => void }) {
  const dlg = useDialog<HTMLDivElement>(true, () => flow.setSheet(false));
  const pools = usePools();
  const s = flow.settings;
  const t = tickerOf(s.stock);
  const pool = pools[s.stock];
  const mid = pool?.mid ?? 0;
  const lane = mid ? rangeAround(mid, s.width) : null;
  const [gateErr, setGateErr] = useState<string | null>(null);
  const step = flow.step;
  const stepLine =
    step === "gas" ? "Approve the gas top-up in your Coinbase window" : step === "permission" ? `Approve your ${usd(s.budgetUsd, 0)} ride budget in your Coinbase window` : step === "register" ? "Setting up your ride account, no popup" : null;
  const minBuy = flow.minBuy.min;
  const normal = flow.presets.find((p) => p.id === "normal")?.w ?? 0.01;
  const gateDists = [normal / 4, normal / 2].map((d) => Math.max(0.0015, d));
  const close = () => flow.setSheet(false);

  return (
    <div ref={dlg} {...dialogProps("Ride setup")} className="fixed inset-0 z-[82] flex items-end justify-center bg-ink/90 backdrop-blur-md sm:items-center sm:p-4" onClick={close}>
      <div className="max-h-[94dvh] w-full max-w-[640px] overflow-y-auto border-2 border-steel bg-ink-soft p-4 pb-[max(16px,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()} data-testid="fork-setup">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="display text-[20px] font-black uppercase text-bone">Ride a stock</div>
            <p className="mt-1 text-[13px] leading-snug text-flat">
              The drive is the game: dodge, collect, chain your speed. <b className="text-bone">Every fork is a real trade.</b> Steer into the branch you want; do nothing and you take the default, which never sells.
            </p>
          </div>
          <button onClick={close} className="display border-2 border-steel px-2.5 py-1 text-[11px] font-black uppercase text-flat hover:text-bone" aria-label="Close">
            Close
          </button>
        </div>

        <Label>Stock</Label>
        <div className="grid grid-cols-4 gap-1.5">
          {STOCK_NAMES.map((n) => (
            <button key={n} onClick={() => flow.update({ stock: n })} aria-pressed={s.stock === n} className={`border-2 px-2 py-2 text-left ${s.stock === n ? "border-[#4d8bff] bg-[#0052FF]/15" : "border-steel"}`}>
              <div className="display text-[13px] font-black text-bone">{tickerOf(n)}</div>
              <div className="font-telemetry text-[11px] text-flat">{pools[n] ? `$${pools[n]!.mid.toFixed(2)}` : "reading"}</div>
            </button>
          ))}
        </div>

        <Label>Opening fork · every ride starts here</Label>
        <div className="grid gap-1.5 min-[520px]:grid-cols-3" data-testid="opening-preview">
          <Branch title={`Buy ${usd(s.buyUsd, 0)} of ${t}`}>
            <div className="mt-1 flex flex-wrap gap-1">
              {[1, 2, 5].map((n) => (
                <Pill key={n} on={s.buyUsd === n} onClick={() => flow.update({ buyUsd: n })} disabled={minBuy != null && n < minBuy}>
                  {usd(n, 0)}
                </Pill>
              ))}
            </div>
          </Branch>
          <Branch title="Just drive">
            <p className="mt-1 text-[11px] leading-snug text-flat">No trade. The default.</p>
          </Branch>
          <Branch title={s.laneUsd ? `Fee lane ${usd(s.laneUsd, 0)}` : "Fee lane off"} badge>
            <div className="mt-1 flex flex-wrap gap-1">
              {[0, 5, 10].map((n) => (
                <Pill key={n} on={s.laneUsd === n} onClick={() => flow.update({ laneUsd: n })}>
                  {n ? usd(n, 0) : "Off"}
                </Pill>
              ))}
            </div>
          </Branch>
        </div>
        {minBuy != null && minBuy > 1 && <p className="mt-1 text-[11px] text-flat">Buys under {usd(minBuy, 0)} do not get a fair quote on {t} right now.</p>}
        {s.laneUsd > 0 && (
          <>
            <div className="mt-2 grid grid-cols-3 gap-1.5" data-testid="width-presets">
              {flow.presets.map((p) => (
                <button key={p.id} onClick={() => flow.update({ width: p.w })} aria-pressed={Math.abs(s.width - p.w) < 1e-9} className={`border-2 px-2 py-1.5 text-left ${Math.abs(s.width - p.w) < 1e-9 ? "border-[#ffd166] bg-[#ffd166]/10" : "border-steel"}`}>
                  <div className="display text-[12px] font-black uppercase text-bone">
                    {p.label} lane <span className="font-telemetry text-[11px] font-bold">±{(p.w * 100).toFixed(2)}%</span>
                  </div>
                  <div className="mt-0.5 text-[10.5px] leading-snug text-flat">{p.line.replace("road", "lane").replace("Road", "Lane")}</div>
                </button>
              ))}
            </div>
            {lane && (
              <p className="mt-1 text-[11.5px] leading-snug text-bone">
                Fee lane from <b>${lane.lo.toFixed(2)}</b> to <b>${lane.hi.toFixed(2)}</b>. While {t} stays in it, the road glows and fees tick. If it leaves, you get a fork: move the lane (for a cost) or exit with fees. Fees at this size are tiny next to the costs.
              </p>
            )}
          </>
        )}

        <Label>Dip fork · when {t} drops from its recent high</Label>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[12px] text-bone">Buy</span>
          {[1, 2].map((n) => (
            <Pill key={n} on={s.dipUsd === n} onClick={() => flow.update({ dipUsd: n })} disabled={minBuy != null && n < minBuy}>
              {usd(n, 0)} more
            </Pill>
          ))}
          <span className="text-[11px] text-flat-dim">or keep driving. The size of the drop follows how much {t} has been moving.</span>
        </div>

        <Label>Gate fork · optional, a price you set now</Label>
        <div className="flex flex-wrap gap-1.5" data-testid="gate-options">
          <Pill on={!s.gate} onClick={() => (setGateErr(null), flow.setGate(null))}>
            No gate
          </Pill>
          {mid > 0 &&
            (["buy", "sell"] as const).flatMap((side) =>
              gateDists.map((d) => {
                const px = Math.round(mid * (side === "buy" ? 1 - d : 1 + d) * 100) / 100;
                const on = s.gate?.side === side && Math.abs(s.gate.px - px) < 0.005;
                return (
                  <Pill key={side + d} on={on} onClick={() => setGateErr(flow.setGate({ side, px, usd: s.dipUsd }) ?? null)}>
                    {side === "buy" ? `Buy ${usd(s.dipUsd, 0)} at` : "Sell at"} ${px.toFixed(2)}
                  </Pill>
                );
              }),
            )}
        </div>
        {gateErr && <p className="mt-1 text-[11.5px] text-blood">{gateErr}</p>}
        <p className="mt-1 text-[11px] leading-snug text-flat">When the price reaches your gate during the ride, it arrives as a fork. Your gate is its default; steer away to skip it. A sell gate sells what the ride holds.</p>

        <Label>Profit fork</Label>
        <p className="text-[11.5px] leading-snug text-flat">When what you hold is worth more than it cost, after the costs of selling, you get Take profit or Let it ride. The default lets it ride.</p>

        <Label>Budget · ride length · autopilot</Label>
        <div className="flex flex-wrap items-center gap-1.5">
          {[5, 10, 20].map((n) => (
            <Pill key={n} on={s.budgetUsd === n} onClick={() => flow.update({ budgetUsd: n })}>
              {usd(n, 0)}
            </Pill>
          ))}
          <span className="mx-1 h-4 w-px bg-steel" aria-hidden />
          {[180, 300].map((n) => (
            <Pill key={n} on={s.durationSec === n} onClick={() => flow.update({ durationSec: n })}>
              {n / 60} min
            </Pill>
          ))}
          <span className="mx-1 h-4 w-px bg-steel" aria-hidden />
          <Pill on={s.autopilot} onClick={() => flow.update({ autopilot: !s.autopilot })}>
            Autopilot {s.autopilot ? "on" : "off"}
          </Pill>
        </div>
        <p className="mt-1 text-[11px] text-flat-dim">
          Budget {usd(MIN_BUDGET_USD, 0)} to {usd(MAX_BUDGET_USD, 0)}. Start small. Autopilot takes the default at every fork, so it never buys or sells by itself (except a gate you set).
        </p>

        <div className="mt-3 border border-hairline bg-ink px-3 py-2 text-[12px] leading-snug text-bone" data-testid="fork-summary">
          Up to {usd(s.budgetUsd, 0)} for this ride. Money moves only when you steer into a fork&apos;s branch: buying {usd(s.buyUsd, 0)} at the opening, {usd(s.dipUsd, 0)} at a dip
          {s.laneUsd ? `, or ${usd(s.laneUsd, 0)} into a fee lane (experimental)` : ""}
          {s.gate ? `, and your ${s.gate.side} gate at $${s.gate.px.toFixed(2)}, which is the default at its fork because you set it` : ""}. Each trade pays LI.FI&apos;s 0.25% and a fraction of a cent of network fee. At the end nothing sells by itself: you choose to keep or sell.
        </div>

        {flow.error && <p className="mt-2 text-[12.5px] text-blood" role="alert">{flow.error}</p>}
        {stepLine && <p className="mt-2 text-[12.5px] text-bone">{stepLine}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button onClick={() => void flow.approve()} disabled={!flow.canLive || !!step} className="display border-2 border-[#0052FF] bg-[#0052FF] px-5 py-2.5 text-[13px] font-black uppercase text-white disabled:opacity-50" data-testid="fork-approve">
            Approve and ride
          </button>
          {flow.qa && (
            <button onClick={flow.startQa} className="display border-2 border-steel px-4 py-2.5 text-[12px] font-black uppercase text-bone hover:border-[#4d8bff]" data-testid="fork-qa">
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

function Branch({ title, badge, children }: { title: string; badge?: boolean; children: React.ReactNode }) {
  return (
    <div className="border-2 border-steel bg-ink px-2 py-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="display text-[12px] font-black uppercase text-bone">{title}</span>
        {badge && <ExperimentalBadge />}
      </div>
      {children}
    </div>
  );
}

function Pill({ on, onClick, children, disabled }: { on: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-pressed={on}
      className={`display border-2 px-2.5 py-1.5 text-[11px] font-black uppercase disabled:opacity-35 ${on ? "border-[#4d8bff] bg-[#0052FF]/20 text-bone" : "border-steel text-flat hover:text-bone"}`}
    >
      {children}
    </button>
  );
}
