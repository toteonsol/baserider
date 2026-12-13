"use client";
/**
 * Money: what the rider holds on Base, what a ride still needs, and where
 * money can move. Nothing here is held by the app.
 *
 *   Ready to ride    the four things a live ride needs, each with its fix
 *   Base Account     the rider's money and identity: full address, Copy, QR,
 *                    exact balances (USDC to 6 decimals, truncated, never
 *                    rounded up), and why a little ETH matters
 *   Another wallet   Rabby, MetaMask: add USDC or ETH to the Base Account, or
 *                    send USDC back. MAX is computed from the exact balance,
 *                    so MAX never fails; every amount is checked first.
 *   Ride account     the Base Account's Sub Account that trades during a ride
 */
import { KeptRoads } from "./modes/KeptRoads";
import { useEffect, useRef, useState } from "react";
import { useWallet, stockUnits, type Holdings } from "@/lib/wallet/base";
import { DEFAULT_RAILS } from "@/lib/ride/engine";
import { GAS_TOPUP_ETH } from "@/lib/ride/budget";
import { PAYMASTER_URL, STOCKS, STOCK_NAMES, addressUrl } from "@/lib/base/config";
import { qty } from "@/lib/fmt";
import { fmtEthDown, fmtUsdcDown, fmtUnitsDown, maxSendable } from "@/lib/money/amounts";
import { readiness, ethReady, type Fix, type ReadyItem } from "@/lib/money/readiness";
import { useMoney, ETH_SEND_RESERVE } from "@/lib/money/useMoney";
import { ethForUsd, useEthUsd } from "@/lib/money/ethPrice";
import { AddressBox } from "./wallet/AddressBox";
import { LoginCard } from "./LoginCard";
import { Logbook } from "./Logbook";
import { ActionStatus } from "./ActionStatus";

type Move = "add-usdc" | "add-eth" | "send-back";

export function MoneyScreen() {
  const w = useWallet();
  const m = useMoney();
  const [region, setRegion] = useState<{ checked: boolean; blocked: boolean }>({ checked: false, blocked: true });
  const [move, setMove] = useState<Move>("add-usdc");
  const moveRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fetch("/api/geo", { cache: "no-store" })
      .then((r) => r.json())
      .then((g: { blocked: boolean }) => setRegion({ checked: true, blocked: g.blocked !== false }))
      .catch(() => setRegion({ checked: true, blocked: true }));
  }, []);

  const isBase = w.kind === "base";
  const items = readiness({
    signedIn: isBase && !!w.sub,
    usdcUnits: isBase ? w.mine.usdcUnits : null,
    clipUsd: DEFAULT_RAILS.clipUsd,
    ethWei: isBase ? w.mine.ethWei : null,
    rideEthWei: w.ride.ethWei,
    paymaster: !!PAYMASTER_URL,
    region,
  });
  const fix = (f: Fix) => {
    if (f === "signin") return void w.signIn();
    if (f === "add-usdc" || f === "add-eth") {
      setMove(f);
      moveRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  if (!w.owner) {
    return (
      <div className="mx-auto w-full max-w-lg space-y-4 px-4 py-4">
        <Readiness items={items} onFix={fix} busy={!!w.busy} />
        <LoginCard />
        <HowItFlows />
        <Logbook owner={null} />
      </div>
    );
  }
  const owner = w.owner;
  const rideHas = (h: Holdings) => (h.usdcUnits ?? BigInt(0)) > BigInt(0) || STOCK_NAMES.some((n) => (h.stocks[n] ?? BigInt(0)) > BigInt(0));
  const ethOk = isBase ? ethReady({ paymaster: !!PAYMASTER_URL, ethWei: w.mine.ethWei, rideEthWei: w.ride.ethWei }) : null;

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-4 px-4 py-4 lg:grid-cols-2">
      <div className="space-y-4">
        <Readiness items={items} onFix={fix} busy={!!w.busy} />
        <KeptRoads />

        {!isBase && (
          <section className="card border-2 border-[#0052FF] px-5 py-4" data-testid="money-needs-base">
            <span className="label">Riding needs Base Account</span>
            <p className="mt-1 text-sm text-lavender/90">This wallet can add money to a Base Account and take it back. Sign in with Base to ride: sign in once, approve a budget, then ride with no popups.</p>
            <button className="btn btn-primary mt-3 w-full" disabled={!!w.busy} onClick={() => void w.signIn()}>
              {w.busy === "signing in" ? "Waiting for your Coinbase window..." : "Sign in with Base"}
            </button>
          </section>
        )}

        <section className="card px-5 py-4" data-testid="money-main">
          <div className="flex items-center justify-between">
            <span className="label">{isBase ? "Your Base Account" : "Your other wallet"} · Base network</span>
            <button className="label hover:text-lavender" onClick={w.disconnect}>
              Sign out
            </button>
          </div>
          <AddressBox address={owner} name={isBase ? "Base Account" : "wallet"} note={isBase ? "Send USDC or ETH on the Base network to this address from any wallet or exchange. Scan it with a phone wallet." : undefined} />
          <Balances h={isBase ? w.mine : { ...w.mine, eth: w.eth, usdc: w.usdc, stocks: w.stocks }} ethOk={ethOk} />
          {isBase && <EthWhy ok={ethOk} />}
          <button className="btn btn-ghost mt-3 w-full" onClick={() => void w.refresh()}>
            Refresh balances
          </button>
        </section>

        {isBase && (
          <div ref={moveRef} className="scroll-mt-20">
            <OtherWallet move={move} setMove={setMove} m={m} />
          </div>
        )}

        {isBase && w.sub && (
          <section className="card px-5 py-4" data-testid="money-ride-account">
            <span className="label">Ride account · part of your Base Account</span>
            <p className="mt-1 text-xs text-mute">
              It sends your ride&apos;s trades with no popups, inside the budget you approve for each ride. After each ride everything in it goes home to your Base Account and the
              ride&apos;s approval is revoked. A little ETH stays here for network fees.
            </p>
            <AddressBox address={w.sub} name="ride account" note="You do not need to send anything here: each ride sends what it needs. Scan only to check it." />
            <Balances h={w.ride} ethOk={null} />
            {rideHas(w.ride) && (
              <button className="btn btn-ghost mt-3 w-full" disabled={m.busy} onClick={() => void m.home()}>
                Move it home to your Base Account
              </button>
            )}
          </section>
        )}

        <section className="card px-5 py-4">
          <span className="label">Stock tokens in {isBase ? "your Base Account" : "this wallet"}</span>
          <div className="mt-2 space-y-2">
            {STOCK_NAMES.map((n) => {
              const have = stockUnits(w.stocks[n]);
              return (
                <div key={n} className="flex items-center justify-between gap-2">
                  <a href={addressUrl(STOCKS[n])} target="_blank" rel="noreferrer" className="display text-[13px] font-bold text-bone">
                    {n}
                  </a>
                  <span className="num ml-auto text-sm">{have == null ? "..." : qty(have, 6)}</span>
                  <button className="btn btn-ghost !px-3 !py-1.5" disabled={!have || region.blocked || m.busy} onClick={() => void m.sell(n)}>
                    Sell all
                  </button>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-mute">
            Sell all swaps your whole balance of that token to USDC, including any you held before riding. {isBase ? "Approve it in your Coinbase window." : "Your wallet asks you to confirm."} One token
            is not always one share.
          </p>
        </section>
        <ActionStatus s={m.st} onClear={() => m.setSt({ phase: "idle" })} />
      </div>

      <div className="space-y-4">
        <HowItFlows />
        <Logbook owner={owner} />
      </div>
    </div>
  );
}

/* ── READY TO RIDE ─────────────────────────────────────────────────────── */
function Readiness({ items, onFix, busy }: { items: ReadyItem[]; onFix: (f: Fix) => void; busy: boolean }) {
  const ready = items.every((i) => i.ok === true);
  const FIX: Record<Exclude<Fix, null>, string> = { signin: "Sign in with Base", "add-usdc": "Add USDC", "add-eth": "Add ETH" };
  return (
    <section className={`card border-2 px-5 py-4 ${ready ? "border-chart/60" : "border-[#0052FF]"}`} data-testid="money-ready">
      <div className="flex items-center justify-between">
        <span className="label">Ready to ride?</span>
        <span className={`text-[11px] font-bold uppercase tracking-wide ${ready ? "text-chart" : "text-[#8fb3ff]"}`}>{ready ? "All set" : `${items.filter((i) => i.ok === true).length} of ${items.length} done`}</span>
      </div>
      <ul className="mt-2 space-y-2">
        {items.map((it) => (
          <li key={it.key} className="flex items-start gap-2.5" data-testid={`ready-${it.key}`} data-ok={String(it.ok)}>
            <span
              className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center border-2 text-[11px] font-black ${
                it.ok === true ? "border-chart bg-chart/20 text-chart" : it.ok === false ? "border-amber text-amber" : "border-steel text-flat"
              }`}
              aria-label={it.ok === true ? "done" : it.ok === false ? "needs a fix" : "checking"}
            >
              {it.ok === true ? "✓" : it.ok === false ? "!" : ""}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-bold text-bone">{it.label}</div>
              <div className="text-[12px] leading-snug text-flat">{it.line}</div>
            </div>
            {it.fix && (
              <button onClick={() => onFix(it.fix)} disabled={busy && it.fix === "signin"} className="gp-btn display shrink-0 border-2 border-[#0052FF] bg-[#0052FF] px-3 py-1.5 text-[11px] font-black uppercase tracking-wide text-white disabled:opacity-60">
                {FIX[it.fix]}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ── BALANCES, EXACT ───────────────────────────────────────────────────── */
function Balances({ h, ethOk }: { h: Holdings; ethOk: boolean | null }) {
  const held = STOCK_NAMES.filter((n) => (h.stocks[n] ?? BigInt(0)) > BigInt(0));
  return (
    <>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <div className="label !text-[10px]">USDC</div>
          <div className="num text-[22px] font-semibold tabular-nums" data-testid="bal-usdc">
            {h.usdcUnits != null ? fmtUsdcDown(h.usdcUnits) : h.usdc != null ? h.usdc.toFixed(6) : "..."}
          </div>
        </div>
        <div>
          <div className="label !text-[10px]">ETH for network fees</div>
          <div className="num text-[22px] font-semibold tabular-nums" data-testid="bal-eth">
            {h.ethWei != null ? fmtEthDown(h.ethWei) : h.eth != null ? h.eth.toFixed(6) : "..."}
          </div>
          {ethOk != null && (
            <div className={`text-[11px] font-bold uppercase tracking-wide ${ethOk ? "text-chart" : "text-amber"}`} data-testid="eth-status">
              {ethOk ? "Enough" : "Too low"}
            </div>
          )}
        </div>
      </div>
      {held.length > 0 && <p className="num mt-2 text-xs text-lavender">{held.map((n) => `${qty(stockUnits(h.stocks[n]) ?? 0, 6)} ${n}`).join(" · ")}</p>}
    </>
  );
}

function EthWhy({ ok }: { ok: boolean | null }) {
  return (
    <div className="mt-3 border-l-2 border-[#0052FF] pl-3 text-[12.5px] leading-snug text-flat" data-testid="eth-why">
      <b className="text-bone">Why a little ETH?</b> Every trade on Base pays a small network fee in ETH, a fraction of a cent each. Your first ride sends about {GAS_TOPUP_ETH} ETH
      from your Base Account to your ride account to cover its fees, once.{" "}
      {ok === false ? <span className="text-amber">Add about $1 of ETH below and you are set for many rides.</span> : "About $1 of ETH covers many rides."}
    </div>
  );
}

/* ── ANOTHER WALLET ────────────────────────────────────────────────────── */
function OtherWallet({ move, setMove, m }: { move: Move; setMove: (v: Move) => void; m: ReturnType<typeof useMoney> }) {
  const w = useWallet();
  const ethUsd = useEthUsd();
  const [amt, setAmt] = useState<Record<Move, string>>({ "add-usdc": "", "add-eth": "", "send-back": "" });
  const name = w.funderName;
  const f = w.funderHoldings;
  const TABS: { k: Move; label: string }[] = [
    { k: "add-usdc", label: "Add USDC" },
    { k: "add-eth", label: "Add ETH" },
    { k: "send-back", label: "Send back" },
  ];
  // what MAX means for each move, from the exact balance
  const max =
    move === "add-usdc"
      ? f.usdcUnits != null
        ? fmtUnitsDown(f.usdcUnits, 6, 6)
        : null
      : move === "add-eth"
        ? f.ethWei != null
          ? fmtUnitsDown(maxSendable(f.ethWei, ETH_SEND_RESERVE), 18, 18).replace(/0+$/, "").replace(/\.$/, "")
          : null
        : w.mine.usdcUnits != null
          ? fmtUnitsDown(w.mine.usdcUnits, 6, 6)
          : null;
  const have =
    move === "add-usdc"
      ? `${name} holds ${f.usdcUnits != null ? fmtUsdcDown(f.usdcUnits) : "..."} USDC`
      : move === "add-eth"
        ? `${name} holds ${f.ethWei != null ? fmtEthDown(f.ethWei) : "..."} ETH`
        : `Your Base Account holds ${w.mine.usdcUnits != null ? fmtUsdcDown(w.mine.usdcUnits) : "..."} USDC`;
  const set = (v: string) => setAmt((a) => ({ ...a, [move]: v.replace(/[^0-9.]/g, "") }));
  const go = () => {
    const t = amt[move];
    if (move === "add-usdc") void m.addUsdc(t);
    else if (move === "add-eth") void m.addEth(t);
    else void m.sendBack(t);
  };
  const title =
    move === "add-usdc" ? "Add USDC from another wallet" : move === "add-eth" ? "Add ETH from another wallet" : "Send back to another wallet";
  const cta = move === "add-usdc" ? `Add USDC from ${name}` : move === "add-eth" ? `Add ETH from ${name}` : `Send USDC to ${name}`;

  return (
    <section className="card px-5 py-4" data-testid="money-other-wallet">
      <div className="flex items-center justify-between">
        <span className="label">Another wallet</span>
        {w.funder && (
          <button className="label hover:text-lavender" onClick={w.disconnectFunder}>
            Disconnect
          </button>
        )}
      </div>
      <div className="mt-2 grid grid-cols-3 gap-1" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.k}
            role="tab"
            aria-selected={move === t.k}
            onClick={() => setMove(t.k)}
            className={`display border-2 py-1.5 text-[11px] font-bold uppercase tracking-wide ${move === t.k ? "border-[#0052FF] bg-[#0052FF]/20 text-bone" : "border-steel text-flat hover:text-bone"}`}
            data-testid={`move-${t.k}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <h3 className="mt-3 text-[15px] font-bold text-bone">{title}</h3>
      {!w.funder ? (
        <>
          <p className="mt-1 text-xs text-mute">
            Connect Rabby, MetaMask or another browser wallet to move money in one step. Or, from any wallet or exchange, send {move === "add-eth" ? "ETH" : "USDC"} on the Base network to your
            Base Account address above (Copy or QR).
          </p>
          {w.hasWallet ? (
            <button className="btn btn-ghost mt-3 w-full" disabled={!!w.busy} onClick={() => void w.connect()} data-testid="connect-other">
              {w.busy === "connecting" ? "Waiting for your wallet..." : "Connect another wallet"}
            </button>
          ) : (
            <p className="mt-2 text-xs text-flat">No browser wallet on this page.</p>
          )}
        </>
      ) : (
        <>
          <p className="mt-1 text-xs text-mute">
            {move === "send-back"
              ? `From your Base Account to ${name}. Approve it in your Coinbase window.`
              : `From ${name} to your Base Account. ${name} asks you to confirm.`}{" "}
            {have}.
          </p>
          <label className="mt-3 block text-xs text-mute">
            Amount, {move === "add-eth" ? "ETH" : "USDC"}
            <div className="mt-1 flex">
              <input
                value={amt[move]}
                onChange={(e) => set(e.target.value)}
                inputMode="decimal"
                placeholder={move === "add-eth" ? ethForUsd(1, ethUsd) : "10"}
                className="num w-full min-w-0 border-2 border-r-0 border-steel bg-ink px-3 py-2 text-sm text-bone"
                data-testid="move-amount"
              />
              <button onClick={() => max && set(max)} disabled={!max || max === "0"} className="display border-2 border-steel px-3 text-[11px] font-black uppercase text-bone hover:border-[#4d8bff] disabled:opacity-50" data-testid="move-max">
                Max
              </button>
            </div>
          </label>
          {move === "add-eth" && (
            <button onClick={() => set(ethForUsd(1, ethUsd))} className="mt-1.5 text-[12px] font-bold text-[#8fb3ff] underline underline-offset-2" data-testid="eth-suggest">
              Use about $1: {ethForUsd(1, ethUsd)} ETH{ethUsd ? "" : " (price unavailable, a small safe amount)"}
            </button>
          )}
          {move === "add-eth" && <p className="mt-1 text-[11.5px] text-flat">MAX keeps a little ETH in {name} for this send&apos;s own network fee.</p>}
          <button className="btn btn-primary mt-3 w-full" disabled={m.busy || !amt[move]} onClick={go} data-testid="move-go">
            {cta}
          </button>
        </>
      )}
    </section>
  );
}

function HowItFlows() {
  return (
    <section className="card px-5 py-4 text-sm leading-relaxed">
      <div className="label mb-2">How the money flows</div>
      <ol className="list-decimal space-y-1 pl-5 text-lavender/90">
        <li>Sign in with Base. Hold some USDC and about $1 of ETH on Base in your Base Account.</li>
        <li>Before each ride, approve one budget in your Coinbase window. It ends when the ride ends.</li>
        <li>Your ride account trades within that budget with no popups: moving into the right lane (HOLD) buys, moving into either left lane (CASH) sells. There is no short.</li>
        <li>Each approval to the swap router is for the exact amount of that one swap.</li>
        <li>After the ride, everything in the ride account goes home to your Base Account and the budget is revoked.</li>
      </ol>
    </section>
  );
}
