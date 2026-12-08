"use client";
/**
 * One spot swap, signed by the rider's own wallet:
 *   quote (server, region checked) → checks → exact approval if needed →
 *   simulate → send → read what actually moved from the receipt.
 */
import { encodeFunctionData, erc20Abi, formatUnits, parseEventLogs, type Address, type Hex, type TransactionReceipt } from "viem";
import { LIFI_DIAMOND, MAX_PRICE_GAP, STOCKS, STOCK_DECIMALS, USDC, USDC_DECIMALS, type Stock } from "./config";
import { checkQuote, type Quote, type QuoteReq } from "./quote";
import { fetchPools } from "./market";
import { publicClient, walletFor } from "@/lib/wallet/base";

export async function getQuote(q: QuoteReq): Promise<Quote> {
  const p = new URLSearchParams({ side: q.side, stock: q.stock, amount: q.amount.toString(), from: q.from });
  const r = await fetch(`/api/quote?${p}`, { cache: "no-store" });
  const body = await r.json();
  if (!r.ok) throw new Error(body?.error ?? "No quote right now.");
  return checkQuote(body as Quote, q);
}

/** What `owner` gained (or paid) of `token` in this transaction. */
function moved(receipt: TransactionReceipt, token: string, owner: string): bigint {
  const me = owner.toLowerCase();
  let net = BigInt(0);
  for (const l of parseEventLogs({ abi: erc20Abi, eventName: "Transfer", logs: receipt.logs })) {
    if (l.address.toLowerCase() !== token.toLowerCase()) continue;
    if (l.args.to.toLowerCase() === me) net += l.args.value;
    if (l.args.from.toLowerCase() === me) net -= l.args.value;
  }
  return net;
}

export interface SwapResult {
  hash: Hex;
  /** stock units bought or sold */
  stockUnits: bigint;
  /** USDC spent or received, in dollars */
  usd: number;
  /** dollars per token actually paid or received */
  px: number;
  /** LI.FI's gas estimate in dollars */
  gasUsd: number;
}

export async function swap(side: "buy" | "sell", stock: Stock, amount: bigint, owner: Address): Promise<SwapResult> {
  const req: QuoteReq = { side, stock, amount, from: owner };
  const sellToken = (side === "buy" ? USDC : STOCKS[stock]) as Address;
  const wallet = await walletFor(owner);

  const priceCheck = async (q: Quote) => {
    const pool = (await fetchPools())[stock];
    if (!pool) throw new Error("No live pool price to check the quote against. Nothing was sent.");
    const inUnits = Number(formatUnits(amount, side === "buy" ? USDC_DECIMALS : STOCK_DECIMALS));
    const outUnits = Number(formatUnits(BigInt(q.estimate.toAmount), side === "buy" ? STOCK_DECIMALS : USDC_DECIMALS));
    const px = side === "buy" ? inUnits / outUnits : outUnits / inUnits;
    const gap = side === "buy" ? px / pool.mid - 1 : 1 - px / pool.mid;
    if (!(gap <= MAX_PRICE_GAP)) throw new Error(`Quote refused: ${(gap * 100).toFixed(1)}% worse than the pool price. Nothing was sent.`);
  };

  let quote = await getQuote(req);
  await priceCheck(quote);

  const allowance = await publicClient.readContract({ address: sellToken, abi: erc20Abi, functionName: "allowance", args: [owner, LIFI_DIAMOND] });
  if (allowance < amount) {
    // exactly this swap's amount, never unlimited
    const data = encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [LIFI_DIAMOND, amount] });
    const approveHash = await wallet.sendTransaction({ to: sellToken, data });
    const ok = await publicClient.waitForTransactionReceipt({ hash: approveHash });
    if (ok.status !== "success") throw new Error("The approval failed on chain. No swap was sent.");
    quote = await getQuote(req); // prices move while an approval confirms
    await priceCheck(quote);
  }

  const t = quote.transactionRequest;
  const tx = { to: t.to as Address, data: t.data as Hex, value: BigInt(0) };
  // a paused token, a blocked address or a stale price reverts here, before signing
  try {
    await publicClient.call({ account: owner, ...tx });
  } catch {
    throw new Error("This swap would fail on chain right now (balance, price move, or a token restriction). Nothing was sent.");
  }
  const hash = await wallet.sendTransaction({ ...tx, gas: t.gasLimit ? BigInt(t.gasLimit) : undefined });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("The swap reverted on chain. Only gas was spent.");

  const stockMoved = moved(receipt, STOCKS[stock], owner);
  const usdcMoved = moved(receipt, USDC, owner);
  const stockUnits = stockMoved < BigInt(0) ? -stockMoved : stockMoved;
  const usd = Math.abs(Number(formatUnits(usdcMoved, USDC_DECIMALS)));
  if (stockUnits === BigInt(0) || !usd) throw new Error(`The swap confirmed but its amounts could not be read. Check it on BaseScan: ${hash}`);
  return {
    hash,
    stockUnits,
    usd,
    px: usd / Number(formatUnits(stockUnits, STOCK_DECIMALS)),
    gasUsd: (quote.estimate.gasCosts ?? []).reduce((a, g) => a + (Number(g.amountUSD) || 0), 0),
  };
}
