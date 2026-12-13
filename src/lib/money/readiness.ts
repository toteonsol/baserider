/**
 * READY TO RIDE? · the four things a live ride needs, in the order a new
 * rider fixes them, each with the one button that fixes it. Pure: Money and
 * the setup sheet render whatever this returns.
 */
import { parseEther } from "viem";
import { GAS_TOPUP_ETH, MIN_RIDE_GAS_ETH } from "@/lib/ride/budget";
import { fmtUsdcDown, fmtEthDown } from "./amounts";

export type Fix = "signin" | "add-usdc" | "add-eth" | null;

export interface ReadyItem {
  key: "signin" | "usdc" | "eth" | "region";
  label: string;
  /** true ready, false needs a fix, null still reading */
  ok: boolean | null;
  line: string;
  fix: Fix;
}

export interface ReadyInput {
  signedIn: boolean;
  /** the Base Account's USDC, smallest units */
  usdcUnits: bigint | null;
  /** the size of each buy, dollars */
  clipUsd: number;
  /** the Base Account's ETH, wei */
  ethWei: bigint | null;
  /** the ride account's ETH, wei */
  rideEthWei: bigint | null;
  paymaster: boolean;
  region: { checked: boolean; blocked: boolean };
}

/** ETH the Base Account needs before a first ride: the top-up it sends the ride account, plus its own fee. */
export const ETH_NEEDED_WEI = parseEther(String(GAS_TOPUP_ETH)) + parseEther("0.00001");
const RIDE_GAS_WEI = parseEther(String(MIN_RIDE_GAS_ETH));

/** Is there enough ETH for this ride's network fees? */
export function ethReady(i: Pick<ReadyInput, "paymaster" | "ethWei" | "rideEthWei">): boolean | null {
  if (i.paymaster) return true;
  if (i.rideEthWei != null && i.rideEthWei >= RIDE_GAS_WEI) return true;
  if (i.ethWei == null) return null;
  return i.ethWei >= ETH_NEEDED_WEI;
}

export function readiness(i: ReadyInput): ReadyItem[] {
  const clipUnits = BigInt(Math.round(i.clipUsd * 100)) * BigInt(10_000);
  const out: ReadyItem[] = [];
  out.push(
    i.signedIn
      ? { key: "signin", label: "Signed in with Base", ok: true, line: "Your Base Account and its ride account are ready.", fix: null }
      : { key: "signin", label: "Sign in with Base", ok: false, line: "One sign-in with your email code or passkey. No extension, no seed phrase.", fix: "signin" },
  );
  if (!i.signedIn) out.push({ key: "usdc", label: "USDC on your Base Account", ok: null, line: "Shows once you sign in.", fix: null });
  else if (i.usdcUnits == null) out.push({ key: "usdc", label: "USDC on your Base Account", ok: null, line: "Reading your balance.", fix: null });
  else if (i.usdcUnits >= clipUnits) {
    const n = clipUnits > BigInt(0) ? Number(i.usdcUnits / clipUnits) : 0;
    out.push({ key: "usdc", label: "USDC on your Base Account", ok: true, line: `${fmtUsdcDown(i.usdcUnits)} USDC, enough for ${n} ${n === 1 ? "buy" : "buys"} of $${i.clipUsd}.`, fix: null });
  } else
    out.push({
      key: "usdc",
      label: "USDC on your Base Account",
      ok: false,
      line: `${fmtUsdcDown(i.usdcUnits)} USDC. Each buy is $${i.clipUsd}, so add USDC on Base from another wallet.`,
      fix: "add-usdc",
    });
  const e = i.signedIn ? ethReady(i) : null;
  out.push(
    !i.signedIn
      ? { key: "eth", label: "ETH for network fees", ok: null, line: "Shows once you sign in.", fix: null }
      : e === null
        ? { key: "eth", label: "ETH for network fees", ok: null, line: "Reading your balance.", fix: null }
        : e
          ? { key: "eth", label: "ETH for network fees", ok: true, line: i.paymaster ? "Network fees are covered for you." : "Enough for this ride's network fees.", fix: null }
          : {
              key: "eth",
              label: "ETH for network fees",
              ok: false,
              line: `${fmtEthDown(i.ethWei ?? BigInt(0))} ETH. The first ride sends about ${GAS_TOPUP_ETH} ETH to your ride account for fees.`,
              fix: "add-eth",
            },
  );
  out.push(
    !i.region.checked
      ? { key: "region", label: "Region", ok: null, line: "Checking where you are.", fix: null }
      : i.region.blocked
        ? { key: "region", label: "Region", ok: false, line: "Live riding isn't available in your region. You can still read the board and the rules.", fix: null }
        : { key: "region", label: "Region", ok: true, line: "Live riding is open where you are.", fix: null },
  );
  return out;
}
