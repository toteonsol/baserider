/**
 * THE RIDE GATE · every ride is live from the rider's own Base Account, so
 * before the road opens one question is answered: what stands between this
 * rider and a live ride right now, and what is the one thing to do about it.
 * Pure: the screens render whatever this returns.
 *
 * Riding needs Base Account ("Sign in with Base"): sign in once, set a
 * budget, approve it once, then every lane change trades with no popups.
 * Another wallet (Rabby, MetaMask) can fund and withdraw, not ride.
 */
import { GAS_TOPUP_ETH, MIN_RIDE_GAS_ETH, permissionAllowance } from "@/lib/ride/budget";
import { fmtUsdcDown } from "@/lib/money/amounts";

export type GateKind = "checking" | "blocked" | "signin" | "needs-base" | "funds" | "size" | "price" | "ready" | "live";
export type GateAction = "signin" | "money" | "arm" | null;

export interface GateInput {
  /** what the signed-in wallet is: a Base Account, another wallet, or none */
  kind: "base" | "injected" | null;
  owner: string | null;
  /** the Base Account's ride account (Sub Account) */
  sub: string | null;
  connecting: boolean;
  region: { checked: boolean; blocked: boolean; country: string | null };
  /** the Base Account's ETH and USDC */
  eth: number | null;
  usdc: number | null;
  /** the Base Account's exact USDC, smallest units (sets the approval amount) */
  usdcUnits?: bigint | null;
  /** the ride account's ETH (gas), null while reading */
  rideEth: number | null;
  /** a paymaster sponsors the ride account's gas */
  paymaster: boolean;
  /** size of each buy, USDC */
  clipUsd: number;
  /** the ride budget, USDC */
  budgetUsd: number;
  /** the smallest buy that gets a fair quote on this stock right now (null: unknown) */
  minBuy: number | null;
  ticker: string;
  /** the ridden stock's live pool price is in */
  priceReady: boolean;
  armed: boolean;
}

export interface Gate {
  kind: GateKind;
  title: string;
  line: string;
  action: GateAction;
  cta: string | null;
}

/** The one line that explains riding with Base Account, used on setup and Learn. */
export const NO_POPUPS_LINE = "Sign in once, set a budget, then ride with no popups. Your lane trades within that budget.";

/** The ride account needs a gas top-up before this ride. */
export const needsGasTopUp = (g: Pick<GateInput, "paymaster" | "rideEth">) => !g.paymaster && g.rideEth != null && g.rideEth < MIN_RIDE_GAS_ETH;

export function rideGate(g: GateInput): Gate {
  if (g.armed) return { kind: "live", title: "Riding live", line: "No popups. Your lane trades within your budget.", action: null, cta: null };
  if (!g.region.checked) return { kind: "checking", title: "Checking your region", line: "Live riding is not offered everywhere. One moment.", action: null, cta: null };
  if (g.region.blocked)
    return {
      kind: "blocked",
      title: "Live riding isn't available in your region",
      line: g.region.country
        ? "Tokenized stocks on Base are not offered where you are, so rides stay closed. You can still read the board and the rules."
        : "We couldn't confirm where you are, so live riding stays off. You can still read the board and the rules.",
      action: null,
      cta: null,
    };
  const cta = g.connecting ? "Waiting for Base Account" : "Sign in with Base";
  if (g.kind === "injected")
    return {
      kind: "needs-base",
      title: "Riding needs Base Account",
      line: `The wallet you connected can fund your Base Account and receive withdrawals in Money. To ride, sign in with Base: one passkey, no extension.`,
      action: "signin",
      cta,
    };
  if (!g.owner || g.kind !== "base")
    return { kind: "signin", title: "Sign in with Base to ride", line: "One passkey sign-in, no extension or seed phrase. Base Rider never holds your keys or funds.", action: "signin", cta };
  if (!g.sub) return { kind: "signin", title: "Set up your ride account", line: "Sign in with Base again to create the ride account that trades for this app.", action: "signin", cta };
  if (g.clipUsd > g.budgetUsd)
    return { kind: "size", title: "Each buy is bigger than the budget", line: `Lower the size of each buy to $${g.budgetUsd} or less, or raise the budget.`, action: null, cta: null };
  if (g.minBuy != null && g.clipUsd < g.minBuy)
    return {
      kind: "size",
      title: `${g.ticker} needs at least $${g.minBuy} a buy right now`,
      line: `Smaller ${g.ticker} quotes are refused by the price check at the moment. Raise the size of each buy to $${g.minBuy}, or pick another stock.`,
      action: null,
      cta: null,
    };
  if (g.eth == null || g.usdc == null) return { kind: "funds", title: "Reading your Base Account", line: "Checking your USDC and ETH on Base.", action: null, cta: null };
  if (g.usdc < g.clipUsd)
    return {
      kind: "funds",
      title: "Add USDC to your Base Account",
      line: `Each buy uses $${g.clipUsd} of USDC and your Base Account has $${g.usdc.toFixed(2)}. Add USDC on Base in Money, or lower the size of each buy.`,
      action: "money",
      cta: "Open Money",
    };
  const topUp = needsGasTopUp(g);
  if (topUp && g.eth < GAS_TOPUP_ETH + 0.00001)
    return {
      kind: "funds",
      title: "Add a little ETH for gas",
      line: `Your ride account needs ${GAS_TOPUP_ETH} ETH for gas, sent once from your Base Account. Add a little ETH on Base to your Base Account in Money.`,
      action: "money",
      cta: "Open Money",
    };
  if (!g.priceReady) return { kind: "price", title: "Reading the live price", line: "Waiting for the stock's pool price on Base.", action: null, cta: null };
  // the approval is the budget, capped only by the balance (and the $50 max)
  const units = g.usdcUnits ?? BigInt(Math.floor(g.usdc * 1e6));
  const a = permissionAllowance(g.budgetUsd, units);
  const amount = a.capped === "balance" ? `${fmtUsdcDown(a.units)} USDC` : `$${g.budgetUsd} USDC`;
  const short = a.capped === "balance" ? ` Your Base Account holds ${fmtUsdcDown(a.units)} USDC, so the approval is that, not $${g.budgetUsd}.` : "";
  return {
    kind: "ready",
    title: "Ready to ride",
    line: `Approve once in your Coinbase window: a ${amount} budget that ends with this ride${topUp ? `, plus ${GAS_TOPUP_ETH} ETH for gas sent once to your ride account` : ""}. Then every lane change trades with no popups.${short}`,
    action: "arm",
    cta: "Approve and ride",
  };
}
