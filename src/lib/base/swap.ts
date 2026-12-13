"use client";
/**
 * Spot swaps on Base through LI.FI. Two senders, the same checks:
 *
 *   swapFromRideAccount  a live ride: the Base Account's ride account (Sub
 *                        Account) sends one atomic batch with no popup:
 *                        [pull the USDC this buy still needs through the ride's
 *                        spend permission] + [exact approval if needed] + swap
 *   swap                 Money: a wallet the rider confirms (sell leftovers)
 *
 * Both: quote (server, region checked) → quote checks → price check against
 * the live pool → exact approval only → simulate → send → read what actually
 * moved from the receipt.
 *
 * The ride account also: gives every call its own gas limit (gas.ts: a pool
 * hook on the route may hold gas in reserve, the "IG" revert of tx
 * 0xfb23…44ce), checks it holds the ETH prefund, re-runs the batch exactly
 * as the EntryPoint will with only that gas, and after sending reads the
 * batch's own result (UserOperationEvent): a reverted batch is reported with
 * its decoded reason (revert.ts), never as a swap whose amounts were unread.
 */
import { encodeFunctionData, erc20Abi, formatUnits, parseAbi, parseEther, parseEventLogs, type Address, type Hex, type TransactionReceipt } from "viem";
import { LIFI_DIAMOND, MAX_PRICE_GAP, MIN_CLIP_USD, PAYMASTER_URL, STOCKS, STOCK_DECIMALS, USDC, USDC_DECIMALS, type Stock } from "./config";
import { checkQuote, type Quote, type QuoteReq } from "./quote";
import { fetchPools } from "./market";
import { balanceOf, publicClient, walletFor } from "@/lib/wallet/base";
import { sendRideCalls, type Call } from "@/lib/wallet/baseAccount";
import { MIN_TRADE_GAS_ETH, netMoved, nextBuyUnits, pullFor } from "@/lib/ride/budget";
import { permissionLeft, pullCalls, type RideGrant } from "@/lib/ride/rideAccount";
import { batchGasPlan, intrinsicGas, parseGas, prefundWei, sumGas } from "./gas";
import { decodeRevert, ENTRY_POINT_V06, explainRevert, NOTHING_MOVED, OnchainRevert, revertMessage, userOpOutcome, type DecodedRevert } from "./revert";

export async function getQuote(q: QuoteReq): Promise<Quote> {
  const p = new URLSearchParams({ side: q.side, stock: q.stock, amount: q.amount.toString(), from: q.from });
  const r = await fetch(`/api/quote?${p}`, { cache: "no-store" });
  const body = await r.json();
  if (!r.ok) throw new Error(body?.error ?? "No quote right now.");
  return checkQuote(body as Quote, q);
}

/** How far a quote's price is from the live pool's, as a fraction (worse is positive). */
export async function priceGap(q: Quote, req: QuoteReq): Promise<number> {
  const pool = (await fetchPools())[req.stock];
  if (!pool) throw new Error("No live pool price to check the quote against. Nothing was sent.");
  const buy = req.side === "buy";
  const inUnits = Number(formatUnits(req.amount, buy ? USDC_DECIMALS : STOCK_DECIMALS));
  const outUnits = Number(formatUnits(BigInt(q.estimate.toAmount), buy ? STOCK_DECIMALS : USDC_DECIMALS));
  const px = buy ? inUnits / outUnits : outUnits / inUnits;
  return buy ? px / pool.mid - 1 : 1 - px / pool.mid;
}

export async function priceCheck(q: Quote, req: QuoteReq) {
  const gap = await priceGap(q, req);
  if (!(gap <= MAX_PRICE_GAP)) throw new Error(`Quote refused: ${(gap * 100).toFixed(1)}% worse than the pool price. Nothing was sent.`);
}

/** Transfers in a receipt, as plain rows. */
const transfers = (receipt: TransactionReceipt) =>
  parseEventLogs({ abi: erc20Abi, eventName: "Transfer", logs: receipt.logs }).map((l) => ({ token: l.address, from: l.args.from, to: l.args.to, value: l.args.value }));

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
  /** USDC pulled from the Base Account through the ride's permission (ride account only) */
  pulled?: bigint;
}

function readResult(receipt: TransactionReceipt, hash: Hex, stock: Stock, self: string[], quote: Quote): SwapResult {
  // a bundle transaction confirms even when the batch inside it reverted: read the batch's own result first
  for (const who of self) {
    const op = userOpOutcome(receipt.logs, who);
    if (op && !op.success) {
      const reason = op.reason ?? decodeRevert("0x");
      throw new OnchainRevert(reason, explainRevert(reason), hash);
    }
  }
  const t = transfers(receipt);
  const stockMoved = netMoved(t, STOCKS[stock], self);
  const usdcMoved = netMoved(t, USDC, self);
  const stockUnits = stockMoved < BigInt(0) ? -stockMoved : stockMoved;
  const usd = Math.abs(Number(formatUnits(usdcMoved, USDC_DECIMALS)));
  if (stockUnits === BigInt(0) || !usd) throw new Error(`The swap landed but moved no ${stock} or USDC for this account. Check it on BaseScan. tx ${hash}`);
  return {
    hash,
    stockUnits,
    usd,
    px: usd / Number(formatUnits(stockUnits, STOCK_DECIMALS)),
    gasUsd: (quote.estimate.gasCosts ?? []).reduce((a, g) => a + (Number(g.amountUSD) || 0), 0),
  };
}

/** A wallet the rider confirms: approval (exact), then the swap. Used by Money. */
export async function swap(side: "buy" | "sell", stock: Stock, amount: bigint, owner: Address): Promise<SwapResult> {
  const req: QuoteReq = { side, stock, amount, from: owner };
  const sellToken = (side === "buy" ? USDC : STOCKS[stock]) as Address;
  const wallet = await walletFor(owner);

  let quote = await getQuote(req);
  await priceCheck(quote, req);

  const allowance = await publicClient.readContract({ address: sellToken, abi: erc20Abi, functionName: "allowance", args: [owner, LIFI_DIAMOND] });
  if (allowance < amount) {
    // exactly this swap's amount, never unlimited
    const data = encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [LIFI_DIAMOND, amount] });
    const approveHash = await wallet.sendTransaction({ to: sellToken, data });
    const ok = await publicClient.waitForTransactionReceipt({ hash: approveHash });
    if (ok.status !== "success") throw new Error("The approval failed on chain. No swap was sent.");
    quote = await getQuote(req); // prices move while an approval confirms
    await priceCheck(quote, req);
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
  return readResult(receipt, hash, stock, [owner], quote);
}

/**
 * A live ride's swap, sent by the ride account with no popup.
 *   buy   `amount` USDC, pulling from the Base Account only what the ride
 *         account lacks, within what the permission still allows
 *   sell  `amount` stock units
 * Every check the wallet path has stays: quote checks, the price check,
 * exact approval, the size cap (checkQuote), and a simulation of the whole
 * batch before anything is sent.
 */
export async function swapFromRideAccount(side: "buy" | "sell", stock: Stock, amount: bigint, g: RideGrant): Promise<SwapResult> {
  const sub = g.sub;
  const calls: Call[] = [];
  let pulled = BigInt(0);
  // without a paymaster the ride account pays a fraction of a cent of ETH per trade
  if (!PAYMASTER_URL && (await publicClient.getBalance({ address: sub })) < parseEther(String(MIN_TRADE_GAS_ETH)))
    throw new Error("Not enough ETH for network fees in your ride account. Nothing was sent.");
  if (side === "buy") {
    const have = await balanceOf(USDC, sub);
    if (pullFor(amount, have) > BigInt(0)) {
      const left = await permissionLeft(g);
      const n = nextBuyUnits(amount, have, left, BigInt(MIN_CLIP_USD) * BigInt(10 ** USDC_DECIMALS));
      if (n === null) throw new Error(`Ride budget used up: $${Number(formatUnits(have + left, USDC_DECIMALS)).toFixed(2)} left, under the $${MIN_CLIP_USD} floor.`);
      amount = n; // the last buy of a budget is what is left
      pulled = pullFor(amount, have);
      if (pulled > BigInt(0)) calls.push(...(await pullCalls(g, pulled)));
    }
  }
  const req: QuoteReq = { side, stock, amount, from: sub };
  const sellToken = (side === "buy" ? USDC : STOCKS[stock]) as Address;
  const quote = await getQuote(req);
  await priceCheck(quote, req);

  const allowance = await publicClient.readContract({ address: sellToken, abi: erc20Abi, functionName: "allowance", args: [sub, LIFI_DIAMOND] });
  if (allowance < amount) calls.push({ to: sellToken, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [LIFI_DIAMOND, amount] }) }); // exact, never unlimited
  const t = quote.transactionRequest;
  calls.push({ to: t.to as Address, data: t.data as Hex, value: BigInt(0) });
  const swapIndex = calls.length - 1;

  const { hash, receipt } = await runRideBatch(sub, calls, { swapIndex, routerGas: parseGas(t.gasLimit) });
  return { ...readResult(receipt, hash, stock, [sub, g.owner], quote), pulled };
}

/**
 * One batch from the ride account, with every check a ride swap has:
 *   1  simulate the whole batch as the ride account; a refusal names the call's own reason
 *   2  give every call its own gas limit (a pool hook may hold gas in reserve: gas.ts)
 *   3  check the ride account holds the ETH prefund (without a paymaster)
 *   4  re-run it exactly as the EntryPoint will, with only that gas
 *   5  send with no popup, wait for the receipt, and read the batch's own result
 * Used by ride swaps and by the experimental modes (Range Rider's open,
 * recenter and close). `what` names the move in a refusal.
 */
export async function runRideBatch(
  sub: Address,
  calls: Call[],
  { swapIndex = -1, routerGas = null, what = "This swap" }: { swapIndex?: number; routerGas?: bigint | null; what?: string } = {},
): Promise<{ hash: Hex; receipt: TransactionReceipt }> {
  let used: bigint[];
  try {
    const sim = await publicClient.simulateCalls({ account: sub, calls: calls.map((c) => ({ to: c.to, data: c.data, value: c.value ?? BigInt(0) })) });
    const bad = sim.results.find((r) => r.status !== "success");
    if (bad) throw wouldFail(decodeRevert((bad as { data?: Hex }).data), what);
    used = sim.results.map((r) => r.gasUsed ?? BigInt(0));
  } catch (e) {
    if (e instanceof WouldFail) throw e;
    throw new Error(`${what} would fail on chain right now (budget, price move, or a token restriction). Nothing was sent.`);
  }
  const limits = batchGasPlan(used, swapIndex, routerGas);
  calls.forEach((c, i) => (c.gas = limits[i]));
  const callGas = sumGas(limits);
  if (!PAYMASTER_URL) {
    const [fees, eth] = await Promise.all([publicClient.estimateFeesPerGas().catch(() => null), publicClient.getBalance({ address: sub })]);
    // the bundler bids above the RPC's own estimate (the failed op: 9.2M wei/gas against a 6M wei/gas price)
    if (fees?.maxFeePerGas && eth < prefundWei(callGas, (fees.maxFeePerGas * BigInt(3)) / BigInt(2))) throw new Error("Not enough ETH for network fees in your ride account. Nothing was sent.");
  }
  await preflightWithGas(sub, calls, callGas, what);
  const hash = await sendRideCalls(sub, calls); // throws OnchainRevert, decoded, if the batch reverts
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 60_000 });
  if (receipt.status !== "success") throw new Error(`The batch reverted on chain. Only the network fee was spent. tx ${hash}`);
  return { hash, receipt };
}

/** A pre-send refusal with the call's decoded reason. */
class WouldFail extends Error {}
function wouldFail(d: DecodedRevert, what = "This swap"): WouldFail {
  const e = explainRevert(d);
  return new WouldFail(revertMessage(d, { ...e, line: e.line.replace(NOTHING_MOVED, "Nothing was sent.") }, null, `${what} would fail on chain right now`));
}

const SMART_WALLET = parseAbi(["function executeBatch((address target, uint256 value, bytes data)[] calls)"]);

/** The revert bytes inside a viem call error, if any. */
function revertData(e: unknown): Hex | null {
  let x: unknown = e;
  for (let i = 0; i < 8 && x; i++) {
    const d = (x as { data?: unknown }).data;
    if (typeof d === "string" && /^0x[0-9a-fA-F]*$/.test(d)) return d as Hex;
    if (d && typeof (d as { data?: unknown }).data === "string") return (d as { data: Hex }).data;
    x = (x as { cause?: unknown }).cause;
  }
  return null;
}

/**
 * Run the batch as the EntryPoint runs it (executeBatch on the ride account,
 * called by EntryPoint v0.6) with exactly the call gas it will get. Skipped
 * when the ride account is not deployed yet (its first batch deploys it).
 */
async function preflightWithGas(sub: Address, calls: Call[], callGas: bigint, what = "This swap") {
  const code = await publicClient.getCode({ address: sub }).catch(() => null);
  if (!code || code === "0x") return;
  const data = encodeFunctionData({
    abi: SMART_WALLET,
    functionName: "executeBatch",
    args: [calls.map((c) => ({ target: c.to, value: c.value ?? BigInt(0), data: c.data ?? "0x" }))],
  });
  try {
    await publicClient.call({ account: ENTRY_POINT_V06, to: sub, data, gas: callGas + intrinsicGas(data) });
  } catch (e) {
    const raw = revertData(e);
    if (raw == null) return; // the node could not run it (not a revert): the send's own checks still apply
    throw wouldFail(decodeRevert(raw), what);
  }
}
