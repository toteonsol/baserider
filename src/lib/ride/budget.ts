/**
 * RIDE BUDGET · the pure arithmetic behind "set a budget, then ride with no
 * popups". Shared by the setup sheet, the live executor and verify:cup.
 *
 * The budget is the most new USDC one ride may take from the rider's Base
 * Account. It is the allowance of a spend permission that ends with the ride.
 * The ride account (the Base Account's Sub Account) pulls only what a buy
 * still needs: a sell puts its USDC back in the ride account, so the next buy
 * uses that first, and the budget only shrinks by what the ride loses or pays.
 */
import { MAX_BUDGET_USD, MAX_BUY_USD, MIN_BUDGET_USD, MIN_CLIP_USD, USDC_DECIMALS } from "@/lib/base/config";

/** Below this much ETH the ride account gets one gas top-up from the Base
 *  Account before a ride (only without a paymaster). What is left stays there
 *  for later rides. */
export const MIN_RIDE_GAS_ETH = 0.00004;
export const GAS_TOPUP_ETH = 0.0002;
/** Below this much ETH the ride account cannot pay for one more trade (a
 *  trade costs a fraction of a cent on Base), so the buy is refused up front. */
export const MIN_TRADE_GAS_ETH = 0.000005;

/**
 * THE APPROVAL AMOUNT · what the spend permission allows, in USDC units.
 *
 * It is the budget the rider chose, capped only by what the Base Account
 * holds right now and by the $50 maximum, and it says which cap applied so
 * the screens can say so. Asking a wallet to approve more than it holds makes
 * the wallet show its balance instead of the budget (the 4.999 USDC popup on
 * a $10 budget), and the ride then fails mid-road when it tries to pull the
 * rest. Exact bigint arithmetic, no floats.
 */
export function permissionAllowance(budgetUsd: number, balanceUnits: bigint | null): { units: bigint; capped: "balance" | "max" | null } {
  const unit = BigInt(10 ** USDC_DECIMALS);
  const asked = BigInt(Math.max(0, Math.round(budgetUsd * 100))) * (unit / BigInt(100));
  const max = BigInt(MAX_BUDGET_USD) * unit;
  let units = asked;
  let capped: "balance" | "max" | null = null;
  if (units > max) {
    units = max;
    capped = "max";
  }
  if (balanceUnits != null && balanceUnits < units) {
    units = balanceUnits > BigInt(0) ? balanceUnits : BigInt(0);
    capped = "balance";
  }
  return { units, capped };
}

/** Extra minutes after the ride timer for the closing sell and the sweep home. */
export const CLOSE_GRACE_SEC = 10 * 60;
/** The spend permission's window: the ride length plus the grace to close it. */
export const rideWindowSec = (durationSec: number) => Math.max(60, Math.round(durationSec)) + CLOSE_GRACE_SEC;

export const clampBudget = (usd: number) => Math.min(MAX_BUDGET_USD, Math.max(MIN_BUDGET_USD, Math.round(usd)));
export const clampClip = (usd: number) => Math.min(MAX_BUY_USD, Math.max(MIN_CLIP_USD, Math.round(usd)));

/** Whole buys of `clip` the budget covers before any sell puts USDC back. */
export const buysCovered = (budgetUsd: number, clipUsd: number) => (clipUsd > 0 ? Math.floor(budgetUsd / clipUsd + 1e-9) : 0);

/** "$10 budget = about 5 buys of $2" */
export function budgetLine(budgetUsd: number, clipUsd: number): string {
  const n = buysCovered(budgetUsd, clipUsd);
  if (n < 1) return `A $${budgetUsd} budget is less than one $${clipUsd} buy. Raise the budget or lower the size of each buy.`;
  return `$${budgetUsd} budget = about ${n} ${n === 1 ? "buy" : "buys"} of $${clipUsd}`;
}

/** USDC (smallest units) a buy must pull from the Base Account, after what the ride account already holds. */
export const pullFor = (need: bigint, rideUsdc: bigint): bigint => (need > rideUsdc ? need - rideUsdc : BigInt(0));

/**
 * The size of the next buy: the asked size, but never more than the ride
 * account's USDC plus what the permission still allows. Null when that is
 * under the floor (the budget is used up).
 */
export function nextBuyUnits(asked: bigint, rideUsdc: bigint, permissionLeft: bigint, floor: bigint): bigint | null {
  const room = rideUsdc + permissionLeft;
  const n = asked < room ? asked : room;
  return n >= floor && n > BigInt(0) ? n : null;
}

/**
 * Net change of one token for a rider in a transaction's Transfer logs.
 * `self` is every address that is the rider (the Base Account and its ride
 * account): a transfer between two of them is the rider moving their own
 * money (the spend permission pull, the sweep home) and nets to zero, so only
 * what crossed to or from the outside counts.
 */
export function netMoved(transfers: { token: string; from: string; to: string; value: bigint }[], token: string, self: string[]): bigint {
  const me = new Set(self.map((a) => a.toLowerCase()));
  const t = token.toLowerCase();
  let net = BigInt(0);
  for (const x of transfers) {
    if (x.token.toLowerCase() !== t) continue;
    const from = me.has(x.from.toLowerCase());
    const to = me.has(x.to.toLowerCase());
    if (from === to) continue;
    net += to ? x.value : -x.value;
  }
  return net;
}
