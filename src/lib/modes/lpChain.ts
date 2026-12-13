"use client";
/**
 * RANGE RIDER ON CHAIN · a Slipstream position owned by the ride account.
 *
 *   openRoad    one batch from the ride account, no popup: [pull what the
 *               budget still needs] + [exact approval + LI.FI swap to the
 *               road's USDC/stock split] + [exact approvals to the position
 *               manager] + mint + [approvals back to zero]. The swap's
 *               guaranteed minimum is what the mint is offered, so the mint
 *               never asks for stock the swap might not deliver.
 *   closeRoad   decreaseLiquidity(all) + collect(all, to the ride account) +
 *               burn, in one batch. What comes back stays in the ride account
 *               until the ride sends it home.
 *   recenter    closeRoad, then openRoad with what the ride account holds.
 *
 * Every batch runs through runRideBatch (swap.ts): simulated first, each call
 * with its own gas limit, the ETH prefund checked, preflighted exactly as the
 * EntryPoint will run it. Nothing here holds a key: the ride account is the
 * Base Account's Sub Account and signs in this browser.
 *
 * The position NFT is owned by the ride account. Kept after a ride, it keeps
 * earning while the price is in its range; You and Money list it
 * (listRoads) with a Withdraw button (closeRoad + send home).
 */
import { encodeFunctionData, erc20Abi, formatUnits, maxUint128, parseAbi, parseEventLogs, parseUnits, type Address, type Hex, type TransactionReceipt } from "viem";
import { LIFI_DIAMOND, STOCKS, STOCK_DECIMALS, USDC, USDC_DECIMALS, isStock, type Stock } from "@/lib/base/config";
import { balanceOf, publicClient } from "@/lib/wallet/base";
import { getQuote, priceCheck, runRideBatch } from "@/lib/base/swap";
import type { Call } from "@/lib/wallet/baseAccount";
import { parseGas } from "@/lib/base/gas";
import { permissionLeft, pullCalls, type RideGrant } from "@/lib/ride/rideAccount";
import { POOLS, SLIPSTREAM_NFPM, TICK_SPACING } from "./config";
import { amountsFor, mintMins, pxFromSqrtX96, rebalancePlan, stockShare, type Range } from "./range";

const POOL_ABI = parseAbi([
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16, uint16, uint16, bool)",
  "function fee() view returns (uint24)",
  "function liquidity() view returns (uint128)",
]);
const NFPM_ABI = parseAbi([
  "struct MintParams { address token0; address token1; int24 tickSpacing; int24 tickLower; int24 tickUpper; uint256 amount0Desired; uint256 amount1Desired; uint256 amount0Min; uint256 amount1Min; address recipient; uint256 deadline; uint160 sqrtPriceX96; }",
  "struct DecreaseLiquidityParams { uint256 tokenId; uint128 liquidity; uint256 amount0Min; uint256 amount1Min; uint256 deadline; }",
  "struct CollectParams { uint256 tokenId; address recipient; uint128 amount0Max; uint128 amount1Max; }",
  "function mint(MintParams params) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)",
  "function decreaseLiquidity(DecreaseLiquidityParams params) payable returns (uint256 amount0, uint256 amount1)",
  "function collect(CollectParams params) payable returns (uint256 amount0, uint256 amount1)",
  "function burn(uint256 tokenId) payable",
  "function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, int24 tickSpacing, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
  "function balanceOf(address owner) view returns (uint256)",
  "function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)",
  "event IncreaseLiquidity(uint256 indexed tokenId, uint128 liquidity, uint256 amount0, uint256 amount1, int24 tickLower, int24 tickUpper)",
  "event DecreaseLiquidity(uint256 indexed tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)",
  "event Collect(uint256 indexed tokenId, address recipient, uint256 amount0, uint256 amount1)",
]);

export interface PoolNow {
  px: number;
  tick: number;
  /** the dynamic swap fee right now, as a fraction */
  fee: number;
  liquidity: bigint;
  at: number;
}

export async function readPool(stock: Stock): Promise<PoolNow> {
  const pool = POOLS[stock].pool;
  const [s0, fee, liquidity] = await Promise.all([
    publicClient.readContract({ address: pool, abi: POOL_ABI, functionName: "slot0" }),
    publicClient.readContract({ address: pool, abi: POOL_ABI, functionName: "fee" }).catch(() => 0),
    publicClient.readContract({ address: pool, abi: POOL_ABI, functionName: "liquidity" }),
  ]);
  return { px: pxFromSqrtX96(s0[0]), tick: s0[1], fee: Number(fee) / 1e6, liquidity, at: Date.now() };
}

export interface Road {
  tokenId: bigint;
  stock: Stock;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
}

/** Positions the ride account holds in the four stock pools (Enumerable on the position manager). */
export async function listRoads(sub: Address): Promise<Road[]> {
  const n = await publicClient.readContract({ address: SLIPSTREAM_NFPM, abi: NFPM_ABI, functionName: "balanceOf", args: [sub] });
  const ids = await Promise.all(
    Array.from({ length: Math.min(Number(n), 20) }, (_, i) => publicClient.readContract({ address: SLIPSTREAM_NFPM, abi: NFPM_ABI, functionName: "tokenOfOwnerByIndex", args: [sub, BigInt(i)] })),
  );
  const out: Road[] = [];
  for (const id of ids) {
    const p = await publicClient.readContract({ address: SLIPSTREAM_NFPM, abi: NFPM_ABI, functionName: "positions", args: [id] });
    const stock = (Object.keys(STOCKS) as Stock[]).find((k) => STOCKS[k].toLowerCase() === p[3].toLowerCase());
    if (!stock || p[2].toLowerCase() !== USDC.toLowerCase() || p[4] !== TICK_SPACING) continue;
    out.push({ tokenId: id, stock, tickLower: p[5], tickUpper: p[6], liquidity: p[7] });
  }
  return out;
}

/** Fees the position has earned and not yet collected, whole tokens: collect, called (not sent) as the ride account. */
export async function pendingFees(sub: Address, tokenId: bigint): Promise<{ usdc: number; stock: number }> {
  const { result } = await publicClient.simulateContract({
    account: sub,
    address: SLIPSTREAM_NFPM,
    abi: NFPM_ABI,
    functionName: "collect",
    args: [{ tokenId, recipient: sub, amount0Max: maxUint128, amount1Max: maxUint128 }],
  });
  return { usdc: Number(formatUnits(result[0], USDC_DECIMALS)), stock: Number(formatUnits(result[1], STOCK_DECIMALS)) };
}

export interface Opened {
  tokenId: bigint;
  liquidity: bigint;
  /** what the position took, whole tokens */
  in0: number;
  in1: number;
  hash: Hex;
  /** USDC pulled from the Base Account through the ride's permission, smallest units */
  pulled: bigint;
  /** dollars swapped to fit the road (LI.FI's fee applies to this) */
  swapUsd: number;
  /** LI.FI's estimate of the swap's network fee, dollars */
  gasUsd: number;
}

const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 600);
const approve = (token: Address, spender: Address, amount: bigint): Call => ({ to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, amount] }) });

/**
 * Open a road around the pool price.
 *   budget   USDC (smallest units) the road may use in all: what the ride
 *            account already holds first, then the permission
 *   grant    the ride's permission; null for a recenter that uses only what
 *            the ride account holds
 */
export async function openRoad({ stock, range, budget, grant, sub }: { stock: Stock; range: Range; budget: bigint; grant: RideGrant | null; sub: Address }): Promise<Opened> {
  const pool = await readPool(stock);
  if (!(pool.px > range.lo && pool.px < range.hi)) throw new Error("The price is already off this road. Pick the road again around the price. Nothing was sent.");
  const stockAddr = STOCKS[stock] as Address;
  const calls: Call[] = [];
  let usdcHave = await balanceOf(USDC, sub);
  const stockHave = await balanceOf(stockAddr, sub);
  let pulled = BigInt(0);
  // the budget: use what the ride account holds, pull only the rest, within the permission
  if (grant && usdcHave < budget) {
    const left = await permissionLeft(grant);
    const need = budget - usdcHave;
    pulled = need < left ? need : left;
    if (pulled > BigInt(0)) calls.push(...(await pullCalls(grant, pulled)));
    usdcHave += pulled;
  }
  const usdcUse = usdcHave < budget || !grant ? usdcHave : budget;
  if (usdcUse + stockHave === BigInt(0)) throw new Error("Nothing to put on the road: the ride account holds no USDC or stock. Nothing was sent.");

  // the split the road needs at this price, and the swap that makes it
  const share = stockShare(range, pool.px);
  const usdcNum = Number(formatUnits(usdcUse, USDC_DECIMALS));
  const stockNum = Number(formatUnits(stockHave, STOCK_DECIMALS));
  const plan = rebalancePlan(usdcNum, stockNum, pool.px, share);
  let a0 = usdcUse;
  let a1 = stockHave;
  let swapIndex = -1;
  let routerGas: bigint | null = null;
  let swapUsd = 0;
  let gasUsd = 0;
  if (plan.side !== "none") {
    const buy = plan.side === "buy";
    const amount = buy ? parseUnits(plan.usd.toFixed(USDC_DECIMALS), USDC_DECIMALS) : parseUnits(plan.stock.toFixed(STOCK_DECIMALS), STOCK_DECIMALS);
    const req = { side: plan.side, stock, amount: buy ? (amount < usdcUse ? amount : usdcUse) : amount < stockHave ? amount : stockHave, from: sub } as const;
    const quote = await getQuote(req);
    await priceCheck(quote, req);
    const sellToken = (buy ? USDC : stockAddr) as Address;
    calls.push(approve(sellToken, LIFI_DIAMOND, req.amount)); // exact
    const t = quote.transactionRequest;
    calls.push({ to: t.to as Address, data: t.data as Hex, value: BigInt(0) });
    swapIndex = calls.length - 1;
    routerGas = parseGas(t.gasLimit);
    const outMin = BigInt(quote.estimate.toAmountMin);
    if (buy) {
      a0 = usdcUse - req.amount;
      a1 = stockHave + outMin;
    } else {
      a0 = usdcUse + outMin;
      a1 = stockHave - req.amount;
    }
    swapUsd = plan.usd;
    gasUsd = (quote.estimate.gasCosts ?? []).reduce((a, g) => a + (Number(g.amountUSD) || 0), 0);
  }

  const mins = mintMins(Number(a0), Number(a1), range, pool.px, 0.003);
  calls.push(approve(USDC, SLIPSTREAM_NFPM, a0), approve(stockAddr, SLIPSTREAM_NFPM, a1));
  calls.push({
    to: SLIPSTREAM_NFPM,
    data: encodeFunctionData({
      abi: NFPM_ABI,
      functionName: "mint",
      args: [
        {
          token0: USDC,
          token1: stockAddr,
          tickSpacing: TICK_SPACING,
          tickLower: range.tickLower,
          tickUpper: range.tickUpper,
          amount0Desired: a0,
          amount1Desired: a1,
          amount0Min: BigInt(mins.min0),
          amount1Min: BigInt(mins.min1),
          recipient: sub,
          deadline: deadline(),
          sqrtPriceX96: BigInt(0), // never create a pool: the pool exists
        },
      ],
    }),
  });
  // whatever the mint did not take, its approval goes back to zero
  calls.push(approve(USDC, SLIPSTREAM_NFPM, BigInt(0)), approve(stockAddr, SLIPSTREAM_NFPM, BigInt(0)));

  const { hash, receipt } = await runRideBatch(sub, calls, { swapIndex, routerGas, what: "Opening the road" });
  const inc = nfpmEvents(receipt, "IncreaseLiquidity")[0] as { args: { tokenId: bigint; liquidity: bigint; amount0: bigint; amount1: bigint } } | undefined;
  if (!inc) throw new Error(`The batch landed but no position was made. Check it on BaseScan. tx ${hash}`);
  return {
    tokenId: inc.args.tokenId,
    liquidity: inc.args.liquidity,
    in0: Number(formatUnits(inc.args.amount0, USDC_DECIMALS)),
    in1: Number(formatUnits(inc.args.amount1, STOCK_DECIMALS)),
    hash,
    pulled,
    swapUsd,
    gasUsd,
  };
}

export interface Closed {
  hash: Hex;
  /** everything collected, whole tokens (principal + fees) */
  got0: number;
  got1: number;
  /** of that, fees */
  fee0: number;
  fee1: number;
}

/** Take the whole position apart: decrease all, collect all to the ride account, burn the NFT. */
export async function closeRoad({ sub, tokenId, stock, slip = 0.01 }: { sub: Address; tokenId: bigint; stock: Stock; slip?: number }): Promise<Closed> {
  const p = await publicClient.readContract({ address: SLIPSTREAM_NFPM, abi: NFPM_ABI, functionName: "positions", args: [tokenId] });
  const L = p[7];
  const calls: Call[] = [];
  if (L > BigInt(0)) {
    // minimums: what the position holds if the price moves by `slip` either way, less 2%
    const pool = await readPool(stock);
    const r = { tickLower: p[5], tickUpper: p[6] };
    const pts = [pool.px * (1 - slip), pool.px, pool.px * (1 + slip)].map((x) => amountsFor(Number(L), r, x));
    const min0 = Math.floor(Math.min(...pts.map((x) => x.a0)) * 0.98);
    const min1 = Math.floor(Math.min(...pts.map((x) => x.a1)) * 0.98);
    calls.push({
      to: SLIPSTREAM_NFPM,
      data: encodeFunctionData({ abi: NFPM_ABI, functionName: "decreaseLiquidity", args: [{ tokenId, liquidity: L, amount0Min: BigInt(Math.max(0, min0)), amount1Min: BigInt(Math.max(0, min1)), deadline: deadline() }] }),
    });
  }
  calls.push({ to: SLIPSTREAM_NFPM, data: encodeFunctionData({ abi: NFPM_ABI, functionName: "collect", args: [{ tokenId, recipient: sub, amount0Max: maxUint128, amount1Max: maxUint128 }] }) });
  calls.push({ to: SLIPSTREAM_NFPM, data: encodeFunctionData({ abi: NFPM_ABI, functionName: "burn", args: [tokenId] }) });
  const { hash, receipt } = await runRideBatch(sub, calls, { what: "Closing the road" });
  const dec = nfpmEvents(receipt, "DecreaseLiquidity") as unknown as { args: { amount0: bigint; amount1: bigint } }[];
  const col = nfpmEvents(receipt, "Collect") as unknown as { args: { amount0: bigint; amount1: bigint } }[];
  const sum = (xs: { args: { amount0: bigint; amount1: bigint } }[], k: "amount0" | "amount1") => xs.reduce((a, x) => a + x.args[k], BigInt(0));
  const got0 = sum(col, "amount0");
  const got1 = sum(col, "amount1");
  const f0 = got0 - sum(dec, "amount0");
  const f1 = got1 - sum(dec, "amount1");
  return {
    hash,
    got0: Number(formatUnits(got0, USDC_DECIMALS)),
    got1: Number(formatUnits(got1, STOCK_DECIMALS)),
    fee0: Number(formatUnits(f0 > BigInt(0) ? f0 : BigInt(0), USDC_DECIMALS)),
    fee1: Number(formatUnits(f1 > BigInt(0) ? f1 : BigInt(0), STOCK_DECIMALS)),
  };
}

function nfpmEvents(receipt: TransactionReceipt, eventName: "IncreaseLiquidity" | "DecreaseLiquidity" | "Collect") {
  return parseEventLogs({ abi: NFPM_ABI, eventName, logs: receipt.logs.filter((l) => l.address.toLowerCase() === SLIPSTREAM_NFPM.toLowerCase()) });
}

export const stockOfRoad = (s: string): Stock | null => (isStock(s) ? s : null);
