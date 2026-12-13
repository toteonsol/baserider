/**
 * GAS FOR A RIDE ACCOUNT BATCH · pure, tested in verify:revert.
 *
 * Why this exists: a $2 TSLAc buy (tx 0xfb23…44ce) reverted with "IG". The
 * route went through an Aerodrome Slipstream pool whose swap hook
 * (DynamicSwapFeeHook) checks `gasleft() > 250,000` after the swap, so it can
 * record the trade with a fixed 250k gas budget. That gas is held, not spent.
 * The bundler sized the batch from gas *used* (~623k, plus its margin:
 * 945,080), so the hook found 249,617 left and reverted the whole batch. The
 * same batch passes from 954,611 up at the block before.
 *
 * So the ride account no longer lets the bundler guess. Each call carries its
 * own gas limit (Base Account's per-call `gasLimitOverride` capability,
 * summed by the wallet into the batch's call gas):
 *
 *   swap call   the larger of LI.FI's own gasLimit for the route and the
 *               simulated gas used x1.5 plus POOL_RESERVE_GAS
 *   other calls simulated gas used x1.3 plus 30k, at least 60k
 *
 * Unused gas is not charged (EntryPoint v0.6 bills gas used), it only raises
 * the ETH the ride account must hold up front (prefundWei), which the send
 * checks before anything goes.
 */
import type { Hex } from "viem";

/** Gas a pool hook may hold in reserve (Slipstream's 250k record budget) plus the 1/64 lost at each of ~8 nested calls, rounded up. */
export const POOL_RESERVE_GAS = BigInt(400_000);
export const MIN_CALL_GAS = BigInt(60_000);
/** A router's own gas limit is trusted up to this. */
export const MAX_ROUTER_GAS = BigInt(2_500_000);
/** Verification and pre-verification gas a Base Account user operation adds on top of its call gas (generous: the failed op used 87,501 and 163,122). */
export const OP_OVERHEAD_GAS = BigInt(400_000);

const mulDiv = (a: bigint, n: number, d: number) => (a * BigInt(n)) / BigInt(d);
const max = (a: bigint, b: bigint) => (a > b ? a : b);
const min = (a: bigint, b: bigint) => (a < b ? a : b);

/**
 * Per-call gas limits for a batch.
 *   used            gas each call used in the simulation, in order
 *   swapIndex       which call is the swap (-1 for none)
 *   routerGasLimit  the router's own limit for the swap (LI.FI transactionRequest.gasLimit)
 */
export function batchGasPlan(used: bigint[], swapIndex: number, routerGasLimit?: bigint | null): bigint[] {
  return used.map((u, i) => {
    if (i === swapIndex) {
      const own = mulDiv(u, 3, 2) + POOL_RESERVE_GAS;
      const router = routerGasLimit && routerGasLimit > BigInt(0) ? min(routerGasLimit, MAX_ROUTER_GAS) : BigInt(0);
      return max(own, router);
    }
    return max(MIN_CALL_GAS, mulDiv(u, 13, 10) + BigInt(30_000));
  });
}

export const sumGas = (g: bigint[]) => g.reduce((a, b) => a + b, BigInt(0));

/** ETH (wei) the ride account must hold before the op is accepted: every gas limit at the max fee. */
export const prefundWei = (callGas: bigint, maxFeePerGas: bigint) => (callGas + OP_OVERHEAD_GAS) * maxFeePerGas;

/** A transaction's intrinsic gas for `data` (21,000 plus 16 per non-zero byte and 4 per zero byte). */
export function intrinsicGas(data: Hex): bigint {
  let g = BigInt(21_000);
  for (let i = 2; i + 1 < data.length; i += 2) g += data.slice(i, i + 2) === "00" ? BigInt(4) : BigInt(16);
  return g;
}

/** A router's gasLimit field ("0x12f9fa" or "1243642") as a bigint, or null. */
export function parseGas(v: string | number | null | undefined): bigint | null {
  if (v == null || v === "") return null;
  try {
    const n = BigInt(v);
    return n > BigInt(0) ? n : null;
  } catch {
    return null;
  }
}
