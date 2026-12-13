"use client";
/**
 * KEPT ROADS · Range Rider positions a ride kept open. They belong to the
 * ride account (the Base Account's Sub Account) and keep earning while the
 * price is on the road. Withdraw takes one apart (decrease, collect, burn)
 * and sends the USDC and stock home to the Base Account, with no popup. Its
 * fees can then go on the Cup board.
 */
import { useCallback, useEffect, useState } from "react";
import { encodeFunctionData, erc20Abi, type Address } from "viem";
import { useWallet } from "@/lib/wallet/base";
import { closeRoad, listRoads, pendingFees, readPool, type Road } from "@/lib/modes/lpChain";
import { amountsFor, pxFromTick } from "@/lib/modes/range";
import { STOCKS, USDC } from "@/lib/base/config";
import { balanceOf } from "@/lib/wallet/base";
import type { Call } from "@/lib/wallet/baseAccount";
import { runRideBatch } from "@/lib/base/swap";
import { tickerOf } from "@/lib/usePools";
import { usd } from "@/lib/fmt";
import { TxLink } from "../TxLink";
import { ExperimentalBadge } from "./Experimental";
import { queueRide, ownerWallet, rideAccountWallet } from "@/lib/cup/store";

interface Row extends Road {
  px: number;
  value: number;
  fees: number;
  onRoad: boolean;
  lo: number;
  hi: number;
}

export function KeptRoads() {
  const w = useWallet();
  const sub = w.sub;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; tx?: string } | null>(null);

  const load = useCallback(async () => {
    if (!sub) return setRows([]);
    try {
      const roads = await listRoads(sub);
      const out: Row[] = [];
      for (const r of roads) {
        const [p, f] = await Promise.all([readPool(r.stock), pendingFees(sub, r.tokenId).catch(() => ({ usdc: 0, stock: 0 }))]);
        const a = amountsFor(Number(r.liquidity), r, p.px);
        const lo = pxFromTick(r.tickUpper);
        const hi = pxFromTick(r.tickLower);
        out.push({ ...r, px: p.px, value: a.a0 / 1e6 + (a.a1 / 1e8) * p.px, fees: f.usdc + f.stock * p.px, onRoad: p.px > lo && p.px < hi, lo, hi });
      }
      setRows(out);
    } catch {
      setRows([]);
    }
  }, [sub]);
  useEffect(() => {
    void load();
  }, [load]);

  const withdraw = async (r: Row) => {
    if (!sub || !w.owner) return;
    setBusy(r.tokenId.toString());
    setNote(null);
    try {
      const c = await closeRoad({ sub, tokenId: r.tokenId, stock: r.stock });
      // send what came back home: USDC and the stock
      const owner = w.owner as Address;
      const [u, s] = await Promise.all([balanceOf(USDC, sub), balanceOf(STOCKS[r.stock] as Address, sub)]);
      const home: Call[] = [];
      if (u > BigInt(0)) home.push({ to: USDC, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [owner, u] }) });
      if (s > BigInt(0)) home.push({ to: STOCKS[r.stock] as Address, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [owner, s] }) });
      if (home.length) await runRideBatch(sub, home, { what: "Sending it home" });
      const o = ownerWallet();
      const sa = rideAccountWallet();
      if (o) queueRide({ owner: o, ...(sa ? { sub: sa } : {}), stock: r.stock, txHashes: [], lpTxHashes: [c.hash], clientPoints: 0 });
      setNote({ text: `Withdrawn: ${c.got0.toFixed(2)} USDC and ${c.got1.toPrecision(3)} ${tickerOf(r.stock)}, with $${(c.fee0 + c.fee1 * r.px).toFixed(5)} in fees, sent home to your Base Account. Its fees wait on the Cup panel for your signature.`, tx: c.hash });
      void w.refresh();
      void load();
    } catch (e) {
      setNote({ text: `Withdraw did not go through: ${(e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 220)}` });
    } finally {
      setBusy(null);
    }
  };

  if (!sub || !rows || !rows.length) return null;
  return (
    <section className="mt-4 border-2 border-steel bg-ink-soft p-3" data-testid="kept-roads">
      <div className="flex items-center justify-between gap-2">
        <h3 className="display text-[14px] font-black uppercase text-bone">Your Range Rider roads</h3>
        <ExperimentalBadge />
      </div>
      <p className="mt-0.5 text-[12px] text-flat">Kept open after a ride. They earn fees while the price is on the road, and earn nothing off it.</p>
      <ul className="mt-2 grid gap-1.5">
        {rows.map((r) => (
          <li key={r.tokenId.toString()} className="flex flex-wrap items-center justify-between gap-2 border border-hairline bg-ink px-2.5 py-2 text-[12.5px]">
            <span className="text-bone">
              <b>{tickerOf(r.stock)}</b> ${r.lo.toFixed(2)} to ${r.hi.toFixed(2)} · <span className={r.onRoad ? "text-chart" : "text-blood"}>{r.onRoad ? "on the road" : "off the road"}</span>
            </span>
            <span className="font-telemetry text-flat">
              worth {usd(r.value)} · fees ${r.fees.toFixed(5)}
            </span>
            <button
              disabled={!!busy}
              onClick={() => void withdraw(r)}
              className="display border-2 border-[#0052FF] bg-[#0052FF] px-3 py-1.5 text-[11px] font-black uppercase text-white disabled:opacity-50"
              data-testid="road-withdraw"
            >
              {busy === r.tokenId.toString() ? "Withdrawing" : "Withdraw"}
            </button>
          </li>
        ))}
      </ul>
      {note && (
        <p className="mt-2 text-[12px] text-bone">
          {note.text} {note.tx && <TxLink hash={note.tx} />}
        </p>
      )}
    </section>
  );
}
