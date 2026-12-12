"use client";
/**
 * The cockpit: pick a stock, pick who drives, set the rails, check the lights,
 * go live into a world.
 */
import { useEffect, useState } from "react";
import type { LiveBridge } from "@/lib/ride/useLiveBridge";
import { RAIL_LIMITS, netPnl } from "@/lib/ride/engine";
import { fetchPools, type Pool } from "@/lib/base/market";
import { STOCK_NAMES, LIFI_DIAMOND, MAX_BUY_USD, SLIPPAGE, addressUrl } from "@/lib/base/config";
import { PoolCard } from "./PoolCard";
import { PitWall } from "./PitWall";
import { TxLink } from "./TxLink";
import { signedUsd, usd } from "@/lib/fmt";

export const MARKETS = STOCK_NAMES;

export function TradeCockpit({
  bridge,
  asset,
  setAsset,
  onRide,
  onMoney,
}: {
  bridge: LiveBridge;
  asset: string;
  setAsset: (a: string) => void;
  /** open the world picker (armed or not) */
  onRide: () => void;
  onMoney: () => void;
}) {
  const b = bridge;
  const [pools, setPools] = useState<Partial<Record<string, Pool>>>({});
  useEffect(() => {
    let dead = false;
    const read = () => fetchPools().then((p) => !dead && setPools(p));
    read();
    const t = setInterval(read, 10_000);
    return () => {
      dead = true;
      clearInterval(t);
    };
  }, []);

  const r = b.rails;
  const set = (k: keyof typeof r, v: number) => b.setRails({ ...r, [k]: v });
  const s = b.state;
  const net = s ? netPnl(s, b.feed.mid) : 0;
  const lastTx = s?.fills.filter((f) => f.txid).at(-1)?.txid;
  const lights = [
    { ok: b.ready.wallet, t: "wallet connected", fix: "connect" },
    { ok: b.ready.gas, t: "ETH for gas", fix: "check wallet" },
    { ok: b.ready.usdc, t: `USDC ≥ ${usd(r.clipUsd)}`, fix: "check wallet" },
  ];

  async function goLive() {
    await b.arm();
    onRide();
  }

  return (
    <div className="mx-auto grid w-full max-w-[1100px] gap-4 px-4 pb-28 pt-2 lg:grid-cols-[1fr_340px] lg:pb-8">
      <div className="space-y-4">
        <div>
          <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-papaya">Go live · tokenized stocks on Base</div>
          <h1 className="display mt-1 text-[26px] font-black uppercase leading-none text-bone min-[900px]:text-[34px]">Pick a stock. Go live.</h1>
          <p className="mt-2 text-[13px] text-flat">
            Live, your lane trades: the right lane buys a small, capped amount of the stock with USDC on Base, centre and left sell it back.
            This is spot trading, so there is no short. Your own wallet confirms every swap. Not available to US users.
          </p>
        </div>

        <div className="grid grid-cols-2 border-2 border-steel min-[560px]:grid-cols-4">
          {MARKETS.map((m, i) => (
            <button
              key={m}
              disabled={b.armed}
              onClick={() => setAsset(m)}
              className={`px-3 py-3 text-left transition ${i < MARKETS.length - 1 ? "border-b-2 border-hairline min-[560px]:border-b-0 min-[560px]:border-r-2" : ""} ${
                asset === m ? "bg-papaya/15" : "hover:bg-ink-soft"
              } disabled:opacity-60`}
            >
              <div className={`display text-[15px] font-black ${asset === m ? "text-papaya" : "text-bone"}`}>{m.replace(/c$/, "")}</div>
              <div className="font-telemetry text-[12.5px] font-bold text-bone">{pools[m] ? `$${pools[m]!.mid.toFixed(2)}` : "reading"}</div>
              {pools[m] && (
                <div className={`font-telemetry text-[11px] font-bold ${pools[m]!.move24 >= 0 ? "text-chart" : "text-blood"}`}>
                  {pools[m]!.move24 >= 0 ? "+" : ""}
                  {pools[m]!.move24.toFixed(2)}% 24h
                </div>
              )}
            </button>
          ))}
        </div>

        <div className="border-2 border-steel bg-ink-soft px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="display text-[13px] font-black uppercase text-papaya">Your wallet</div>
              <div className="text-[11.5px] leading-snug text-flat">
                {b.wallet.owner
                  ? `${b.wallet.owner.slice(0, 6)}…${b.wallet.owner.slice(-4)} · ${b.wallet.usdc == null ? "reading" : usd(b.wallet.usdc)} USDC on Base`
                  : "not connected · riding needs no wallet"}
              </div>
            </div>
            <button
              onClick={() => (!b.wallet.owner && b.wallet.hasWallet ? void b.wallet.connect() : onMoney())}
              className={`display border-2 px-3 py-1.5 text-[11px] font-bold uppercase ${b.wallet.owner ? "border-steel text-flat hover:text-bone" : "border-[#0052FF] bg-[#0052FF] text-white"}`}
            >
              {b.wallet.owner ? "money" : "Connect wallet"}
            </button>
          </div>
          <p className="mt-2 text-[11px] text-flat">
            Swaps are routed by LI.FI through{" "}
            <a href={addressUrl(LIFI_DIAMOND)} target="_blank" rel="noreferrer" className="text-sky underline underline-offset-2">
              its router on Base
            </a>
            . The app refuses any other address, caps each buy at ${MAX_BUY_USD}, asks for {SLIPPAGE * 100}% slippage and approves only the exact amount.
          </p>
        </div>

        <div className="grid grid-cols-2 border-2 border-steel">
          {(
            [
              ["turbo", "You drive", "steer the world · a lane change asks for a swap"],
              ["passenger", "Passenger", "follows the pool's price and flow · you still confirm each swap"],
            ] as const
          ).map(([k, t, d], i) => (
            <button
              key={k}
              disabled={b.armed}
              onClick={() => b.setMode(k)}
              className={`px-4 py-3 text-left ${i === 0 ? "border-r-2 border-steel" : ""} ${b.mode === k ? "bg-papaya/15" : "hover:bg-ink-soft"} disabled:opacity-60`}
            >
              <div className={`display text-[13px] font-black uppercase ${b.mode === k ? "text-papaya" : "text-bone"}`}>{t}</div>
              <div className="text-[11.5px] leading-snug text-flat">{d}</div>
            </button>
          ))}
        </div>

        <div className="border-2 border-steel bg-ink-soft">
          <div className="border-b-2 border-steel px-4 py-2.5">
            <span className="display text-[11px] font-bold uppercase tracking-[0.14em] text-flat">Safety rails</span>
          </div>
          <div className="grid gap-4 px-4 py-4 min-[640px]:grid-cols-2">
            <Slider label="Size of each buy" v={r.clipUsd} min={1} max={RAIL_LIMITS.clipUsdMax} step={1} fmt={(x) => usd(x, 0)} on={(x) => set("clipUsd", x)} off={b.armed} />
            <Slider label="Stop (price falls)" v={r.stopPct} min={1} max={10} step={0.5} fmt={(x) => `${x.toFixed(1)}%`} on={(x) => set("stopPct", x)} off={b.armed} />
            <Slider label="Take profit (price rises) · 0 = off" v={r.takePct} min={0} max={10} step={0.5} fmt={(x) => (x ? `${x.toFixed(1)}%` : "off")} on={(x) => set("takePct", x)} off={b.armed} />
            <Slider label="Max loss, then it ends" v={r.lossLimitUsd} min={1} max={RAIL_LIMITS.lossLimitMax} step={1} fmt={(x) => usd(x, 0)} on={(x) => set("lossLimitUsd", x)} off={b.armed} />
            <Slider label="Ride length" v={r.durationSec} min={60} max={600} step={60} fmt={(x) => `${x / 60} min`} on={(x) => set("durationSec", x)} off={b.armed} />
          </div>
          <p className="border-t border-hairline px-4 py-2.5 text-[11.5px] text-flat">
            Rails work while this page is open, and they can only ask: a sell happens when you confirm it. The loss limit does not guarantee a
            price.
          </p>
        </div>

        {!b.armed ? (
          <div className="border-2 border-steel bg-ink-soft p-4">
            <div className="grid grid-cols-1 gap-2 min-[560px]:grid-cols-3">
              {lights.map((l) => (
                <button key={l.t} onClick={l.ok ? undefined : onMoney} className={`border-2 px-3 py-2 text-left ${l.ok ? "border-chart/50" : "border-steel hover:border-papaya"}`}>
                  <div className="flex items-center gap-2">
                    <span className={`h-2.5 w-2.5 rounded-full ${l.ok ? "bg-chart" : "bg-steel"}`} />
                    <span className="text-[12px] font-bold text-bone">{l.t}</span>
                  </div>
                  {!l.ok && <div className="mt-0.5 text-[10.5px] uppercase tracking-wide text-papaya">{l.fix} →</div>}
                </button>
              ))}
            </div>
            {b.region.checked && b.region.blocked && <p className="mt-3 text-[12.5px] text-blood">Live trading is not available in your region. Practice is open to everyone.</p>}
            {b.armError && <p className="mt-3 text-[12.5px] text-blood">{b.armError}</p>}
            <div className="mt-4 grid gap-2 min-[560px]:grid-cols-2">
              <button
                onClick={() => void goLive()}
                disabled={!b.canArm}
                className="gp-btn gp-btn-primary display border-2 border-papaya bg-papaya px-4 py-3.5 text-[13px] font-black uppercase tracking-wide text-bone disabled:opacity-40"
              >
                ● go live · pick a world
              </button>
              <button onClick={onRide} className="gp-btn display border-2 border-steel px-4 py-3.5 text-[12px] font-bold uppercase tracking-wide text-flat hover:border-papaya hover:text-papaya">
                ▶ ride first, no wallet
              </button>
            </div>
            <p className="mt-3 text-[11px] text-flat-dim">Live trading is not available to users in the United States.</p>
          </div>
        ) : (
          <div className="border-2 border-chart bg-ink-soft">
            <div className="flex items-center justify-between border-b-2 border-chart/40 px-4 py-2.5">
              <span className="display flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-chart">
                <span className="h-2 w-2 animate-pulse rounded-full bg-chart" /> live · {asset} · {b.mode === "passenger" ? "Passenger" : "you drive"}
              </span>
              <span className="font-telemetry text-[12px] text-flat">{s?.fills.length ?? 0} swaps</span>
            </div>
            <div className="grid grid-cols-3">
              <Big k="net" v={signedUsd(net)} tone={net > 0 ? "text-chart" : net < 0 ? "text-blood" : "text-bone"} />
              <Big k="volume" v={usd(s?.volume ?? 0, 0)} />
              <Big k="gas (est.)" v={usd(s?.fees ?? 0)} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline px-4 py-2.5 text-[12px]">
              <span className="text-flat">{s?.busy ? "confirm in your wallet…" : s?.lastError || (s?.size ? `holding ${s.size.toFixed(6)} ${asset}` : "flat")}</span>
              {lastTx && (
                <span>
                  last tx <TxLink hash={lastTx} />
                </span>
              )}
            </div>
            <div className="mx-4 mb-3">
              <button disabled={!s?.band || s.busy} onClick={b.closeNow} className="gp-btn display w-full border-2 border-steel px-3 py-2.5 text-[11px] font-black uppercase text-bone hover:border-papaya disabled:opacity-40">
                sell to USDC now
              </button>
            </div>
            <div className="mx-4 mb-3 grid gap-3 min-[560px]:grid-cols-2">
              <Slider label="Stop · live" v={r.stopPct} min={1} max={10} step={0.5} fmt={(x) => `${x.toFixed(1)}%`} on={(x) => b.tuneRails({ stopPct: x })} off={false} />
              <Slider label="Take profit · live" v={r.takePct} min={0} max={10} step={0.5} fmt={(x) => (x ? `${x.toFixed(1)}%` : "off")} on={(x) => b.tuneRails({ takePct: x })} off={false} />
            </div>
            <div className="grid grid-cols-2 gap-2 p-4 pt-0">
              <button onClick={onRide} className="gp-btn gp-btn-primary display border-2 border-papaya bg-papaya px-4 py-3 text-[12px] font-black uppercase text-bone">
                ▶ back into a world
              </button>
              <button onClick={() => void b.disarm()} className="gp-btn display border-2 border-blood px-4 py-3 text-[12px] font-black uppercase text-blood">
                sell + stop
              </button>
            </div>
          </div>
        )}
      </div>

      <aside className="space-y-4">
        <PitWall bridge={b} asset={asset} onSwitch={(a) => { if (!b.armed) setAsset(a); else void b.disarm().then(() => setAsset(a)); }} />
        {b.mode === "passenger" && <Signal v={b.signal.signal} trend={b.signal.trend} flow={b.signal.flow} />}
        <PoolCard pool={b.feed.market} asset={asset} />
      </aside>
    </div>
  );
}

function Big({ k, v, tone = "text-bone" }: { k: string; v: string; tone?: string }) {
  return (
    <div className="border-r border-hairline px-3 py-3 text-center last:border-r-0">
      <div className="display text-[10px] font-bold uppercase tracking-[0.14em] text-flat">{k}</div>
      <div className={`display mt-1 text-[20px] font-bold tabular-nums ${tone}`}>{v}</div>
    </div>
  );
}

function Signal({ v, trend, flow }: { v: number; trend: number; flow: number }) {
  return (
    <div className="border-2 border-steel bg-ink-soft px-4 py-3">
      <div className="display text-[10.5px] font-bold uppercase tracking-[0.14em] text-flat">Passenger · live signal</div>
      <div className="relative mt-3 h-2 bg-gradient-to-r from-blood via-steel to-chart">
        <div className="absolute -top-1 h-4 w-1.5 -translate-x-1/2 bg-bone" style={{ left: `${((v + 1) / 2) * 100}%` }} />
      </div>
      <div className="font-telemetry mt-2 flex justify-between text-[11px] text-flat">
        <span>flat</span>
        <span>trend {trend.toFixed(2)} · flow {flow.toFixed(2)}</span>
        <span>buy</span>
      </div>
    </div>
  );
}

function Slider({ label, v, min, max, step, fmt, on, off }: { label: string; v: number; min: number; max: number; step: number; fmt: (x: number) => string; on: (x: number) => void; off: boolean }) {
  return (
    <label className="block">
      <div className="flex justify-between text-[12px]">
        <span className="text-flat">{label}</span>
        <span className="font-telemetry font-bold text-bone">{fmt(v)}</span>
      </div>
      <input type="range" disabled={off} min={min} max={max} step={step} value={v} onChange={(e) => on(Number(e.target.value))} className="mt-1.5 w-full accent-[var(--papaya)]" />
    </label>
  );
}
