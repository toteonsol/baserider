/**
 * THE RIDE GATE · every ride is a live ride from the rider's own wallet, so
 * before the road opens one question is answered: what stands between this
 * rider and a live ride right now, and what is the one thing to do about it.
 * Pure: the screens render whatever this returns.
 */

export type GateKind = "checking" | "blocked" | "no-wallet" | "connect" | "funds" | "price" | "ready" | "live";
export type GateAction = "connect" | "money" | "arm" | null;

export interface GateInput {
  hasWallet: boolean;
  owner: string | null;
  connecting: boolean;
  region: { checked: boolean; blocked: boolean; country: string | null };
  eth: number | null;
  usdc: number | null;
  /** size of each buy, USDC */
  clipUsd: number;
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

/** ETH the app wants on hand for gas before it opens a live ride. Same floor as the live bridge. */
export const MIN_GAS_ETH = 0.00005;

export function rideGate(g: GateInput): Gate {
  if (g.armed) return { kind: "live", title: "You're live", line: "Your lane is your position. Your wallet confirms every swap.", action: null, cta: null };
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
  if (!g.owner) {
    if (!g.hasWallet)
      return {
        kind: "no-wallet",
        title: "Connect your wallet to ride",
        line: "Open Base Rider in a browser with a wallet that supports Base, such as Coinbase Wallet, then connect it here.",
        action: "connect",
        cta: "Connect wallet",
      };
    return {
      kind: "connect",
      title: "Connect your wallet to ride",
      line: "Every ride trades from your own wallet with USDC on Base. The app never holds your keys or funds.",
      action: "connect",
      cta: g.connecting ? "Waiting for your wallet" : "Connect wallet",
    };
  }
  const needGas = g.eth != null && g.eth < MIN_GAS_ETH;
  const needUsdc = g.usdc != null && g.usdc < g.clipUsd;
  if (g.eth == null || g.usdc == null)
    return { kind: "funds", title: "Reading your wallet", line: "Checking your USDC and ETH on Base.", action: null, cta: null };
  if (needGas || needUsdc)
    return {
      kind: "funds",
      title: needUsdc ? `Add USDC on Base` : "Add a little ETH for gas",
      line: needUsdc
        ? `Each buy uses $${g.clipUsd} of USDC and you have $${g.usdc.toFixed(2)}. Add USDC on Base, or lower the size of each buy.`
        : "Swaps on Base need a little ETH for gas. A few cents is plenty.",
      action: "money",
      cta: "Open Money",
    };
  if (!g.priceReady) return { kind: "price", title: "Reading the live price", line: "Waiting for the stock's pool price on Base.", action: null, cta: null };
  return { kind: "ready", title: "Ready to ride live", line: "Your lane is your position. Your wallet confirms every swap.", action: "arm", cta: "Ride live" };
}
