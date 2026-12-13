"use client";
/**
 * Money: what the rider holds on Base and where it can move. Nothing here is
 * held by the app.
 *
 *   Base Account     the rider's money and identity (Sign in with Base)
 *   Ride account     the Base Account's Sub Account that trades during a
 *                    ride; after each ride everything in it goes home. If a
 *                    closed tab left something there, "Move it home" sends it.
 *   Another wallet   Rabby, MetaMask: fund the Base Account or withdraw to it.
 *                    It cannot ride.
 */
import { useEffect, useState } from "react";
import { encodeFunctionData, erc20Abi, parseUnits, type Address } from "viem";
import { useWallet, stockUnits, walletFor, publicClient, type Holdings } from "@/lib/wallet/base";
import { STOCKS, STOCK_NAMES, USDC, USDC_DECIMALS, addressUrl, type Stock } from "@/lib/base/config";
import { swap } from "@/lib/base/swap";
import { sendHome } from "@/lib/ride/rideAccount";
import { usd, qty, short } from "@/lib/fmt";
import { LoginCard } from "./LoginCard";
import { Logbook } from "./Logbook";
import { ActionStatus, type ActionState } from "./ActionStatus";
import { logActivity } from "@/lib/activity";

export function MoneyScreen() {
  const w = useWallet();
  const [st, setSt] = useState<ActionState>({ phase: "idle" });
  const [blocked, setBlocked] = useState(true);
  useEffect(() => {
    fetch("/api/geo", { cache: "no-store" })
      .then((r) => r.json())
      .then((g: { blocked: boolean }) => setBlocked(g.blocked !== false))
      .catch(() => {});
  }, []);

  if (!w.owner) {
    return (
      <div className="mx-auto w-full max-w-lg space-y-4 px-4 py-4">
        <LoginCard />
        <HowItFlows />
        <Logbook owner={null} />
      </div>
    );
  }
  const owner = w.owner;
  const isBase = w.kind === "base";
  const busy = st.phase === "busy";

  const sell = async (stock: Stock) => {
    const amount = w.stocks[stock];
    if (!amount) return;
    setSt({ phase: "busy", step: isBase ? "Approve the sell in Base Account…" : "Confirm in your wallet…" });
    try {
      const r = await swap("sell", stock, amount, owner);
      logActivity({ owner, kind: "swap", route: "passkey", title: `Sold ${stock}`, side: "sell", amountIn: 0, out: r.usd, txs: [{ label: `sell ${stock}`, hash: r.hash }] });
      setSt({ phase: "done", title: `Sold ${stock}`, lines: [`Received ${usd(r.usd)} USDC.`], txs: [{ label: "swap", hash: r.hash }] });
    } catch (e) {
      setSt({ phase: "error", message: e instanceof Error ? e.message.split("\n")[0] : "It did not go through.", hint: "Nothing else was sent. Try again." });
    }
    void w.refresh();
  };

  const home = async () => {
    if (!w.sub) return;
    setSt({ phase: "busy", step: "Moving your ride account home, no popup…" });
    try {
      const r = await sendHome(owner, w.sub);
      if (r.status === "failed") throw new Error(r.error ?? "It did not go through.");
      setSt({
        phase: "done",
        title: "Ride account moved home",
        lines: [r.usdc > 0 ? `${usd(r.usdc)} USDC is back in your Base Account.` : "No USDC was in the ride account.", ...(r.stocks.length ? [`Stock sent home: ${r.stocks.map((x) => x.stock).join(", ")}.`] : [])],
        txs: r.tx ? [{ label: "move home", hash: r.tx }] : [],
      });
    } catch (e) {
      setSt({ phase: "error", message: e instanceof Error ? e.message.split("\n")[0] : "It did not go through.", hint: "It is still in your ride account. Try again in a minute." });
    }
    void w.refresh();
  };

  /** USDC between the other wallet and the Base Account; the sending wallet confirms. */
  const moveUsdc = async (from: Address, to: Address, amountUsd: number, label: string) => {
    if (!(amountUsd > 0)) return;
    setSt({ phase: "busy", step: from === owner ? "Approve the withdrawal in Base Account…" : "Confirm in your other wallet…" });
    try {
      const client = await walletFor(from);
      const hash = await client.sendTransaction({ to: USDC, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, parseUnits(amountUsd.toFixed(2), USDC_DECIMALS)] }) });
      const rc = await publicClient.waitForTransactionReceipt({ hash });
      if (rc.status !== "success") throw new Error("The transfer failed on chain. Only gas was spent.");
      setSt({ phase: "done", title: label, lines: [`${usd(amountUsd)} USDC sent to ${short(to)}.`], txs: [{ label: "transfer", hash }] });
    } catch (e) {
      setSt({ phase: "error", message: e instanceof Error ? e.message.split("\n")[0] : "It did not go through.", hint: "Nothing was sent." });
    }
    void w.refresh();
  };

  const rideHas = (h: Holdings) => (h.usdcUnits ?? BigInt(0)) > BigInt(0) || STOCK_NAMES.some((n) => (h.stocks[n] ?? BigInt(0)) > BigInt(0));

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-4 px-4 py-4 lg:grid-cols-2">
      <div className="space-y-4">
        {!isBase && (
          <section className="card border-2 border-[#0052FF] px-5 py-4" data-testid="money-needs-base">
            <span className="label">Riding needs Base Account</span>
            <p className="mt-1 text-sm text-lavender/90">
              This wallet can fund a Base Account and receive withdrawals. Sign in with Base to ride: sign in once, set a budget, then ride with no popups.
            </p>
            <button className="btn btn-primary mt-3 w-full" disabled={!!w.busy} onClick={() => void w.signIn()}>
              {w.busy === "signing in" ? "Waiting for Base Account…" : "Sign in with Base"}
            </button>
          </section>
        )}

        <section className="card px-5 py-4" data-testid="money-main">
          <div className="flex items-center justify-between">
            <span className="label">{isBase ? "Your Base Account" : "Your other wallet"} · Base</span>
            <button className="label hover:text-lavender" onClick={w.disconnect}>
              Sign out
            </button>
          </div>
          <a href={addressUrl(owner)} target="_blank" rel="noreferrer" className="num mt-1 block truncate text-sm text-lavender">
            {short(owner)} ↗
          </a>
          <Balances h={{ eth: w.eth, usdc: w.usdc, usdcUnits: null, stocks: w.stocks }} />
          <button className="btn btn-ghost mt-3 w-full" onClick={() => void w.refresh()}>
            Refresh
          </button>
        </section>

        {isBase && w.sub && (
          <section className="card px-5 py-4" data-testid="money-ride-account">
            <span className="label">Ride account · part of your Base Account</span>
            <a href={addressUrl(w.sub)} target="_blank" rel="noreferrer" className="num mt-1 block truncate text-sm text-lavender">
              {short(w.sub)} ↗
            </a>
            <p className="mt-1 text-xs text-mute">
              It sends your ride&apos;s trades with no popups, inside the budget you approve for each ride. After each ride everything in it goes home to your Base
              Account and the ride&apos;s permission is revoked. A little ETH stays for gas.
            </p>
            <Balances h={w.ride} />
            {rideHas(w.ride) && (
              <button className="btn btn-ghost mt-3 w-full" disabled={busy} onClick={() => void home()}>
                Move it home to your Base Account
              </button>
            )}
          </section>
        )}

        {isBase && <OtherWallet onMove={moveUsdc} busy={busy} />}

        <section className="card px-5 py-4">
          <span className="label">Stock tokens in {isBase ? "your Base Account" : "this wallet"}</span>
          <div className="mt-2 space-y-2">
            {STOCK_NAMES.map((n) => {
              const have = stockUnits(w.stocks[n]);
              return (
                <div key={n} className="flex items-center justify-between gap-2">
                  <a href={addressUrl(STOCKS[n])} target="_blank" rel="noreferrer" className="display text-[13px] font-bold text-bone">
                    {n} ↗
                  </a>
                  <span className="num ml-auto text-sm">{have == null ? "…" : qty(have, 6)}</span>
                  <button className="btn btn-ghost !px-3 !py-1.5" disabled={!have || blocked || busy} onClick={() => void sell(n)}>
                    Sell all
                  </button>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-mute">
            Sell all swaps your whole balance of that token to USDC, including any you held before riding. {isBase ? "Base Account asks you to approve it." : "Your wallet asks you to confirm."} One
            token is not always one share.
          </p>
          <ActionStatus s={st} onClear={() => setSt({ phase: "idle" })} />
        </section>
      </div>

      <div className="space-y-4">
        <HowItFlows />
        <Logbook owner={owner} />
      </div>
    </div>
  );
}

function Balances({ h }: { h: Holdings }) {
  const held = STOCK_NAMES.filter((n) => (h.stocks[n] ?? BigInt(0)) > BigInt(0));
  return (
    <>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <div className="label !text-[10px]">USDC</div>
          <div className="num text-2xl font-semibold">{h.usdc == null ? "…" : usd(h.usdc)}</div>
        </div>
        <div>
          <div className="label !text-[10px]">ETH for gas</div>
          <div className="num text-2xl font-semibold">{h.eth == null ? "…" : qty(h.eth, 5)}</div>
        </div>
      </div>
      {held.length > 0 && <p className="num mt-2 text-xs text-lavender">{held.map((n) => `${qty(stockUnits(h.stocks[n]) ?? 0, 6)} ${n}`).join(" · ")}</p>}
    </>
  );
}

/** Another wallet beside the Base Account: fund it, or withdraw to it. */
function OtherWallet({ onMove, busy }: { onMove: (from: Address, to: Address, amountUsd: number, label: string) => Promise<void>; busy: boolean }) {
  const w = useWallet();
  const [amt, setAmt] = useState("10");
  const n = Number(amt);
  const ok = Number.isFinite(n) && n > 0;
  return (
    <section className="card px-5 py-4" data-testid="money-other-wallet">
      <div className="flex items-center justify-between">
        <span className="label">Use another wallet</span>
        {w.funder && (
          <button className="label hover:text-lavender" onClick={w.disconnectFunder}>
            Disconnect
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-mute">Rabby, MetaMask or another browser wallet: fund your Base Account or withdraw to it. Riding needs Base Account.</p>
      {!w.funder ? (
        w.hasWallet ? (
          <button className="btn btn-ghost mt-3 w-full" disabled={!!w.busy} onClick={() => void w.connect()}>
            {w.busy === "connecting" ? "Waiting for your wallet…" : "Use another wallet"}
          </button>
        ) : (
          <p className="mt-2 text-xs text-flat">No browser wallet on this page. You can also send USDC on Base to your Base Account address from any wallet or exchange.</p>
        )
      ) : (
        <>
          <a href={addressUrl(w.funder)} target="_blank" rel="noreferrer" className="num mt-1 block truncate text-sm text-lavender">
            {short(w.funder)} ↗ · {w.funderHoldings.usdc == null ? "…" : usd(w.funderHoldings.usdc)} USDC
          </a>
          <label className="mt-3 block text-xs text-mute">
            Amount, USDC
            <input value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" className="num mt-1 w-full border-2 border-steel bg-ink px-3 py-2 text-sm text-bone" />
          </label>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button className="btn btn-ghost" disabled={busy || !ok || !w.owner} onClick={() => void onMove(w.funder!, w.owner!, n, "Base Account funded")}>
              Add to Base Account
            </button>
            <button className="btn btn-ghost" disabled={busy || !ok || !w.owner} onClick={() => void onMove(w.owner!, w.funder!, n, "Withdrawn")}>
              Withdraw to this wallet
            </button>
          </div>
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
        <li>Sign in with Base. Hold a little USDC and ETH on Base in your Base Account.</li>
        <li>Before each ride, approve one budget in Base Account. It ends when the ride ends.</li>
        <li>Your ride account trades within that budget with no popups: right lane buys, centre and left sell back to USDC. There is no short.</li>
        <li>Each approval to the swap router is for the exact amount of that one swap.</li>
        <li>After the ride, everything in the ride account goes home to your Base Account and the budget is revoked.</li>
      </ol>
    </section>
  );
}
