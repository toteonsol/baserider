"use client";
/**
 * useMoney · the moves Money makes, with every amount exact (smallest units,
 * never a rounded float) and checked before any wallet is asked:
 *
 *   addUsdc(text)    another wallet sends USDC to the Base Account
 *   addEth(text)     another wallet sends ETH to the Base Account
 *   sendBack(text)   the Base Account sends USDC back to the other wallet
 *   sell(stock)      sell a whole stock token balance to USDC
 *   home()           move what a closed tab left in the ride account home
 *
 * A refusal comes back in words, named for the wallet that refused it
 * ("Rabby says this would fail: the amount is above your balance of ...").
 * The other wallet is simulated first, so most failures never reach a popup.
 */
import { useCallback, useState } from "react";
import { encodeFunctionData, erc20Abi, type Address } from "viem";
import { useWallet, walletFor, publicClient } from "@/lib/wallet/base";
import { USDC, USDC_DECIMALS, type Stock } from "@/lib/base/config";
import { swap } from "@/lib/base/swap";
import { sendHome } from "@/lib/ride/rideAccount";
import { withPopup } from "@/lib/wallet/popup";
import { logActivity } from "@/lib/activity";
import { usd } from "@/lib/fmt";
import type { ActionState } from "@/components/ActionStatus";
import { checkSend, fmtEthDown, fmtUsdcDown, walletSays } from "./amounts";

/** ETH kept back when sending ETH, for the send's own network fee. */
export const ETH_SEND_RESERVE = BigInt(30_000_000_000_000); // 0.00003 ETH

const msgOf = (e: unknown) => (e as { shortMessage?: string })?.shortMessage || (e instanceof Error ? e.message : String(e));

export function useMoney() {
  const w = useWallet();
  const [st, setSt] = useState<ActionState>({ phase: "idle" });
  const busy = st.phase === "busy";

  const usdcTo = (to: Address, units: bigint) => encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, units] });

  /** Check a typed amount; on failure the status says why and nothing is asked. */
  const check = (text: string, balance: bigint | null, symbol: "USDC" | "ETH", reserve?: bigint) => {
    const r = checkSend({ text, balance, decimals: symbol === "USDC" ? USDC_DECIMALS : 18, symbol, reserve });
    if (!r.ok) setSt({ phase: "error", message: r.error, hint: "Nothing was sent." });
    return r.ok ? r.units : null;
  };

  const addUsdc = useCallback(
    async (text: string) => {
      const from = w.funder;
      const to = w.owner;
      if (!from || !to) return;
      const bal = w.funderHoldings.usdcUnits;
      const units = check(text, bal, "USDC");
      if (units == null) return;
      const name = w.funderName;
      const ctx = { balance: bal, decimals: USDC_DECIMALS, symbol: "USDC" };
      try {
        await publicClient.call({ account: from, to: USDC, data: usdcTo(to, units) });
      } catch (e) {
        return setSt({ phase: "error", message: walletSays(name, msgOf(e), ctx), hint: "Nothing was sent." });
      }
      setSt({ phase: "busy", step: `Confirm in ${name}...` });
      try {
        const client = await walletFor(from);
        const hash = await client.sendTransaction({ to: USDC, data: usdcTo(to, units) });
        const rc = await publicClient.waitForTransactionReceipt({ hash });
        if (rc.status !== "success") throw new Error("The transfer failed on chain. Only the network fee was spent.");
        setSt({ phase: "done", title: "USDC added to your Base Account", lines: [`${fmtUsdcDown(units)} USDC arrived from ${name}.`], txs: [{ label: "transfer", hash }] });
      } catch (e) {
        setSt({ phase: "error", message: walletSays(name, msgOf(e), ctx), hint: "Nothing was sent." });
      }
      void w.refresh();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [w],
  );

  const addEth = useCallback(
    async (text: string) => {
      const from = w.funder;
      const to = w.owner;
      if (!from || !to) return;
      const bal = w.funderHoldings.ethWei;
      const units = check(text, bal, "ETH", ETH_SEND_RESERVE);
      if (units == null) return;
      const name = w.funderName;
      const ctx = { balance: bal, decimals: 18, symbol: "ETH" };
      setSt({ phase: "busy", step: `Confirm in ${name}...` });
      try {
        const client = await walletFor(from);
        const hash = await client.sendTransaction({ to, value: units });
        const rc = await publicClient.waitForTransactionReceipt({ hash });
        if (rc.status !== "success") throw new Error("The transfer failed on chain. Only the network fee was spent.");
        setSt({ phase: "done", title: "ETH added to your Base Account", lines: [`${fmtEthDown(units)} ETH arrived from ${name}. That covers network fees for many rides.`], txs: [{ label: "transfer", hash }] });
      } catch (e) {
        setSt({ phase: "error", message: walletSays(name, msgOf(e), ctx), hint: "Nothing was sent." });
      }
      void w.refresh();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [w],
  );

  const sendBack = useCallback(
    async (text: string) => {
      const from = w.owner;
      const to = w.funder;
      if (!from || !to) return;
      const bal = w.mine.usdcUnits;
      const units = check(text, bal, "USDC");
      if (units == null) return;
      const ctx = { balance: bal, decimals: USDC_DECIMALS, symbol: "USDC" };
      setSt({ phase: "busy", step: "Approve the send in your Coinbase window..." });
      try {
        const hash = await withPopup("approve", async () => {
          const client = await walletFor(from);
          return client.sendTransaction({ to: USDC, data: usdcTo(to, units) });
        }, { retry: false });
        const rc = await publicClient.waitForTransactionReceipt({ hash });
        if (rc.status !== "success") throw new Error("The transfer failed on chain. Only the network fee was spent.");
        setSt({ phase: "done", title: `Sent back to ${w.funderName}`, lines: [`${fmtUsdcDown(units)} USDC sent from your Base Account.`], txs: [{ label: "transfer", hash }] });
      } catch (e) {
        setSt({ phase: "error", message: walletSays("Base Account", msgOf(e), ctx), hint: "Nothing was sent." });
      }
      void w.refresh();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [w],
  );

  const sell = useCallback(
    async (stock: Stock) => {
      const owner = w.owner;
      const amount = w.stocks[stock];
      if (!owner || !amount) return;
      const isBase = w.kind === "base";
      setSt({ phase: "busy", step: isBase ? "Approve the sell in your Coinbase window..." : "Confirm in your wallet..." });
      try {
        const r = await (isBase ? withPopup("approve", () => swap("sell", stock, amount, owner), { retry: false }) : swap("sell", stock, amount, owner));
        logActivity({ owner, kind: "swap", route: "passkey", title: `Sold ${stock}`, side: "sell", amountIn: 0, out: r.usd, txs: [{ label: `sell ${stock}`, hash: r.hash }] });
        setSt({ phase: "done", title: `Sold ${stock}`, lines: [`Received ${usd(r.usd)} USDC.`], txs: [{ label: "swap", hash: r.hash }] });
      } catch (e) {
        setSt({ phase: "error", message: msgOf(e).split("\n")[0], hint: "Nothing else was sent. Try again." });
      }
      void w.refresh();
    },
    [w],
  );

  const home = useCallback(async () => {
    const owner = w.owner;
    if (!owner || !w.sub) return;
    setSt({ phase: "busy", step: "Moving your ride account home, no popup..." });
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
      setSt({ phase: "error", message: msgOf(e).split("\n")[0], hint: "It is still in your ride account. Try again in a minute." });
    }
    void w.refresh();
  }, [w]);

  return { st, setSt, busy, addUsdc, addEth, sendBack, sell, home };
}
