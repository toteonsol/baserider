"use client";
/**
 * RIDE SETUP · pick the stock, set when it sells itself and the budget,
 * check the lights, "Approve and ride". One sheet between "Ride a stock" and
 * the road: the only Base Account approval of the ride happens here, so the
 * ride itself has no popups.
 */
import { STOCK_NAMES, isStock } from "@/lib/base/config";
import type { LiveBridge } from "@/lib/ride/useLiveBridge";
import type { RideFlow } from "@/lib/cup/useRideFlow";
import type { Challenge } from "@/lib/game/challenge";
import { usePools, tickerOf } from "@/lib/usePools";
import { setupLine, railLevels, fmtPx } from "@/lib/cup/rails";
import { RAIL_LIMITS } from "@/lib/ride/engine";
import { budgetLine, permissionAllowance } from "@/lib/ride/budget";
import { NO_POPUPS_LINE } from "@/lib/cup/gate";
import { readiness, type Fix } from "@/lib/money/readiness";
import { fmtUsdcDown } from "@/lib/money/amounts";
import { MAX_BUDGET_USD, MIN_BUDGET_USD, MIN_CLIP_USD, PAYMASTER_URL } from "@/lib/base/config";
import { useCup } from "@/lib/cup/useCup";
import { useDialog, dialogProps } from "@/lib/useDialog";
import { usd } from "@/lib/fmt";

export function RideSetup({
  flow,
  bridge,
  challenge,
  onTrade,
  onMoney,
}: {
  flow: RideFlow;
  bridge: LiveBridge;
  challenge: Challenge | null;
  onTrade: () => void;
  onMoney: () => void;
}) {
  const dlg = useDialog<HTMLDivElement>(true, flow.close);
  const pools = usePools();
  const cup = useCup();
  const stock = flow.stock;
  const t = tickerOf(stock);
  const r = bridge.rails;
  const set = (k: "takePct" | "stopPct" | "clipUsd", v: number) => bridge.setRails({ ...r, [k]: v });
  const pool = isStock(stock) ? pools[stock] : undefined;
  const lv = pool ? railLevels(pool.mid, r.takePct, r.stopPct) : null;
  const g = flow.gate;
  const w = bridge.wallet;
  const dare = challenge && challenge.stock === stock ? challenge : null;
  // the same checklist Money shows, each with its fix
  const items = readiness({
    signedIn: w.canRide,
    usdcUnits: w.canRide ? w.mine.usdcUnits : null,
    clipUsd: r.clipUsd,
    ethWei: w.canRide ? w.mine.ethWei : null,
    rideEthWei: w.ride.ethWei,
    paymaster: !!PAYMASTER_URL,
    region: bridge.region,
  });
  const fix = (f: Fix) => (f === "signin" ? void w.signIn() : f ? onMoney() : undefined);
  // what the approval will be: the budget, capped only by the balance and the $50 max
  const allow = w.mine.usdcUnits != null ? permissionAllowance(bridge.budgetUsd, w.mine.usdcUnits) : null;
  const allowText = allow?.capped === "balance" ? `${fmtUsdcDown(allow.units)} USDC` : usd(bridge.budgetUsd, 0);
  const mb = flow.minBuy;
  const step = bridge.armStep;
  const stepLine =
    step === "gas"
      ? "Approve the gas top-up in your Coinbase window (sent once to your ride account)"
      : step === "permission"
        ? `Approve your ${allowText} ride budget in your Coinbase window`
        : step === "register"
          ? "Setting up your ride account, no popup"
          : null;

  return (
    <div ref={dlg} {...dialogProps("Ride setup")} className="fixed inset-0 z-[82] flex items-end justify-center bg-ink/90 backdrop-blur-md sm:items-center sm:p-4" onClick={flow.close}>
      <div
        className="max-h-[94dvh] w-full max-w-[720px] overflow-y-auto border-2 border-steel bg-ink-soft pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
        data-testid="ride-setup"
      >
        <div className="h-[3px] w-full bg-[#0052FF]" aria-hidden />
        <div className="flex items-start justify-between gap-3 px-5 pt-4">
          <div>
            <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-[#4d8bff]">Live ride · Base Account</div>
            <h2 className="display mt-1 text-[24px] font-black uppercase leading-none text-bone">Ride a stock</h2>
          </div>
          <button onClick={flow.close} className="display border-2 border-steel px-3 py-1.5 text-[11px] font-bold uppercase text-flat hover:text-bone">
            Close
          </button>
        </div>

        {/* 1 · the stock */}
        <Step n={1} title="Pick a stock">
          <div className="grid grid-cols-2 border-2 border-steel min-[560px]:grid-cols-4" data-testid="setup-stocks">
            {STOCK_NAMES.map((s, i) => {
              const p = pools[s];
              const on = s === stock;
              return (
                <button
                  key={s}
                  disabled={bridge.armed}
                  onClick={() => flow.open(s)}
                  aria-pressed={on}
                  className={`px-3 py-2.5 text-left transition ${on ? "bg-[#0052FF]/20 outline outline-2 -outline-offset-2 outline-[#0052FF]" : "hover:bg-ink"} ${
                    i % 2 === 0 ? "border-r-2 border-hairline" : "min-[560px]:border-r-2 min-[560px]:border-hairline"
                  } ${i < 2 ? "border-b-2 border-hairline min-[560px]:border-b-0" : ""} min-[560px]:last:border-r-0`}
                >
                  <div className="display text-[15px] font-black text-bone">{tickerOf(s)}</div>
                  <div className="font-telemetry text-[12.5px] font-bold text-bone">{p ? `$${p.mid.toFixed(2)}` : "reading"}</div>
                  <div className="font-telemetry text-[11px] text-flat">
                    {p ? `${p.move24 >= 0 ? "+" : ""}${p.move24.toFixed(2)}% 24h` : "live pool"}
                    {(cup.bests[s] ?? 0) > 0 && <span className="ml-1.5">· best {(cup.bests[s] ?? 0).toLocaleString("en-US")}</span>}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="display border-2 border-[#0052FF] px-2 py-0.5 font-black uppercase text-bone">Ride</span>
            <span className="display border-2 border-steel px-2 py-0.5 font-bold uppercase text-flat-dim">Surfer · coming soon</span>
            <span className="display border-2 border-steel px-2 py-0.5 font-bold uppercase text-flat-dim">Pulse · coming soon</span>
          </div>
          {dare && (
            <p className="mt-2 border-l-2 border-[#0052FF] pl-2.5 text-[12.5px] text-bone" data-testid="setup-dare">
              Dare: beat {dare.name}&apos;s {dare.pts.toLocaleString("en-US")} Cup points on {t}.
            </p>
          )}
        </Step>

        {/* 2 · the rails */}
        <Step n={2} title="When it sells by itself">
          <p className="text-[13.5px] font-bold leading-snug text-bone" data-testid="setup-line">
            {setupLine(t, r.takePct, r.stopPct)}
          </p>
          {lv && (
            <p className="font-telemetry mt-1 text-[11.5px] text-flat">
              At today&apos;s {fmtPx(lv.entry)}: {lv.take != null ? `take profit ${fmtPx(lv.take)}, ` : ""}stop {fmtPx(lv.stop)}. Set from your real buy price once you buy.
            </p>
          )}
          <div className="mt-3 grid gap-3 min-[560px]:grid-cols-3">
            <Slider label="Take profit" v={r.takePct} min={0} max={10} step={0.5} fmt={(x) => (x ? `+${x}%` : "off")} on={(x) => set("takePct", x)} off={bridge.armed} />
            <Slider label="Stop" v={r.stopPct} min={1} max={10} step={0.5} fmt={(x) => `${x}% down`} on={(x) => set("stopPct", x)} off={bridge.armed} />
          </div>
          <p className="mt-2 text-[11.5px] leading-snug text-flat">
            Max loss {usd(r.lossLimitUsd, 0)}, ride length {r.durationSec / 60} min.{" "}
            <button onClick={onTrade} className="font-bold text-[#4d8bff] underline underline-offset-2">
              Change in Trade
            </button>
            . The rails sell by themselves, with no popups, while this page is open.
          </p>
        </Step>

        {/* 3 · the money */}
        <Step n={3} title="Ride budget">
          <div className="grid gap-3 min-[560px]:grid-cols-2">
            <Slider label="Size of each buy" v={r.clipUsd} min={MIN_CLIP_USD} max={RAIL_LIMITS.clipUsdMax} step={1} fmt={(x) => usd(x, 0)} on={(x) => set("clipUsd", x)} off={bridge.armed} />
            <Slider label="Ride budget" v={bridge.budgetUsd} min={MIN_BUDGET_USD} max={MAX_BUDGET_USD} step={1} fmt={(x) => usd(x, 0)} on={bridge.setBudget} off={bridge.armed} />
          </div>
          <p className="mt-2 text-[13.5px] font-bold leading-snug text-bone" data-testid="setup-budget">
            {budgetLine(bridge.budgetUsd, r.clipUsd)}
          </p>
          {allow?.capped === "balance" && (
            <p className="mt-1 text-[12.5px] font-bold leading-snug text-amber" data-testid="setup-capped">
              Your Base Account holds {fmtUsdcDown(allow.units)} USDC, so the approval will be {fmtUsdcDown(allow.units)} USDC, not {usd(bridge.budgetUsd, 0)}. Add USDC in Money for the full budget.
            </p>
          )}
          <p className="mt-1 text-[11.5px] leading-snug text-flat">
            The budget is the most this ride can take from your Base Account. A sell puts its USDC back into the ride, so the budget only shrinks by what the ride
            loses or pays in costs. It ends when the ride ends.
          </p>
          <p className="font-telemetry mt-1.5 text-[11.5px] text-flat" data-testid="setup-minbuy">
            {mb.checking
              ? `Checking the smallest fair ${t} buy right now…`
              : mb.min != null
                ? `Smallest buy on ${t} right now: ${usd(mb.min, 0)}${r.clipUsd < mb.min ? `. Raise the size of each buy to ${usd(mb.min, 0)}.` : "."}`
                : mb.note || `Buys start at ${usd(MIN_CLIP_USD, 0)}.`}
          </p>
        </Step>

        {/* 4 · the lights and the go */}
        <Step n={4} title="Approve and ride">
          <p className="mb-2 text-[13px] font-bold leading-snug text-bone" data-testid="setup-nopopups">
            {NO_POPUPS_LINE}
          </p>
          <ul className="grid gap-1.5 min-[560px]:grid-cols-2" data-testid="setup-lights">
            {items.map((it) => (
              <li
                key={it.key}
                className={`flex items-center gap-2 border-2 px-2.5 py-1.5 ${it.ok ? "border-[#0052FF]/70" : it.ok === false ? "border-amber/60" : "border-steel"}`}
                data-ok={String(it.ok)}
              >
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${it.ok ? "bg-[#4d8bff]" : it.ok === false ? "bg-amber" : "animate-pulse bg-steel"}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-bold text-bone">{it.label}</span>
                  {it.ok !== true && <span className="block text-[11px] leading-snug text-flat">{it.line}</span>}
                </span>
                {it.fix && (
                  <button onClick={() => fix(it.fix)} className="display shrink-0 border-2 border-[#0052FF] px-2 py-1 text-[10.5px] font-black uppercase text-bone hover:bg-[#0052FF]/20">
                    {it.fix === "signin" ? "Sign in" : it.fix === "add-usdc" ? "Add USDC" : "Add ETH"}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className={`mt-3 border-2 p-3 ${g.kind === "blocked" ? "border-blood/70" : g.kind === "ready" ? "border-[#0052FF]" : "border-steel"}`} data-testid="setup-gate">
            <div className="display text-[14px] font-black uppercase text-bone">{g.title}</div>
            <p className="mt-1 text-[12.5px] leading-snug text-flat">{g.line}</p>
            {stepLine && (
              <p className="mt-1.5 flex items-center gap-2 text-[12px] font-bold text-bone" data-testid="setup-step">
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#4d8bff]" aria-hidden />
                {stepLine}
              </p>
            )}
            {(w.error || bridge.armError) && <p className="mt-1.5 text-[12px] text-blood">{bridge.armError || w.error}</p>}
          </div>
          <p className="mt-2 text-[11.5px] leading-snug text-flat">
            Two meanings: the right lane is HOLD {t}, the left two lanes are CASH. Red cars never trade. Spot only, no short. Trades can lose money and every swap has costs. Not for US users.
          </p>
          {(g.kind === "signin" || g.kind === "needs-base") && (
            <p className="mt-1.5 text-[11.5px] leading-snug text-flat" data-testid="setup-other-wallet">
              Using Rabby or MetaMask? Use it in Money to fund your Base Account or withdraw. Riding needs Base Account.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2 pb-5">
            {g.cta && (
              <button
                onClick={flow.go}
                disabled={flow.pending || !!w.busy}
                className="gp-btn gp-btn-primary display flex-1 border-2 border-[#0052FF] bg-[#0052FF] px-5 py-3.5 text-[13px] font-black uppercase tracking-wide text-white disabled:opacity-50"
                data-testid="setup-go"
              >
                {flow.pending ? "Waiting for your Coinbase window" : g.cta}
              </button>
            )}
            {flow.qa && (
              <button onClick={flow.goQa} className="gp-btn display border-2 border-dashed border-steel px-4 py-3 text-[11.5px] font-bold uppercase text-flat hover:text-bone" data-testid="setup-qa">
                QA ride (localhost, paper fills)
              </button>
            )}
          </div>
        </Step>
      </div>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 border-t-2 border-hairline px-5 pt-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="display grid h-6 w-6 place-items-center border-2 border-[#0052FF] text-[12px] font-black text-bone">{n}</span>
        <span className="display text-[12px] font-black uppercase tracking-[0.12em] text-bone">{title}</span>
      </div>
      {children}
    </section>
  );
}

function Slider({ label, v, min, max, step, fmt, on, off }: { label: string; v: number; min: number; max: number; step: number; fmt: (x: number) => string; on: (x: number) => void; off: boolean }) {
  return (
    <label className="block">
      <div className="flex justify-between text-[12px]">
        <span className="text-flat">{label}</span>
        <span className="font-telemetry font-bold text-bone">{fmt(v)}</span>
      </div>
      <input type="range" disabled={off} min={min} max={max} step={step} value={v} onChange={(e) => on(Number(e.target.value))} className="mt-1.5 w-full accent-[#0052FF]" aria-label={label} />
    </label>
  );
}
