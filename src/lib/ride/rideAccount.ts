"use client";
/**
 * THE RIDE ACCOUNT · set up before the road, closed after it.
 *
 *   openRide   "Approve and ride": the Base Account signs one spend
 *              permission (USDC, the ride budget, ends with the ride). If the
 *              ride account has no ETH for gas and no paymaster is set, the
 *              Base Account first sends it a little (a second window, only
 *              when needed). Then the ride account registers the permission
 *              on chain itself, with no window: that proves its signer, its
 *              gas and the permission all work before the road opens.
 *   closeRide  after the closing sell: the ride account sends every USDC and
 *              stock it holds home to the Base Account and revokes the
 *              permission, in one batch, with no window. If the revoke cannot
 *              go, the permission still ends by itself at its end time.
 *
 * Spend permissions: docs.cdp.coinbase.com/coinbase-wallet/improve-ux/spend-permissions
 */
import { encodeFunctionData, erc20Abi, parseEther, parseUnits, type Address, type Hex } from "viem";
import { base } from "viem/chains";
import { BASE_RPC, MIN_CLIP_USD, PAYMASTER_URL, STOCKS, STOCK_NAMES, USDC, USDC_DECIMALS } from "@/lib/base/config";
import { balanceOf, publicClient } from "@/lib/wallet/base";
import { baseProvider, sendRideCalls, type Call } from "@/lib/wallet/baseAccount";
import { withPopup } from "@/lib/wallet/popup";
import { fmtUsdcDown } from "@/lib/money/amounts";
import { GAS_TOPUP_ETH, MIN_RIDE_GAS_ETH, permissionAllowance, rideWindowSec } from "./budget";

const MIN_RIDE_GAS_WEI = parseEther(String(MIN_RIDE_GAS_ETH));
const GAS_TOPUP_WEI = parseEther(String(GAS_TOPUP_ETH));

/** The SDK's SpendPermission shape, kept as plain JSON. */
export interface Permission {
  createdAt?: number;
  permissionHash?: string;
  signature: string;
  chainId?: number;
  permission: { account: string; spender: string; token: string; allowance: string; period: number; start: number; end: number; salt: string; extraData: string };
}

export interface RideGrant {
  owner: Address;
  sub: Address;
  permission: Permission;
  /** the budget the permission allows, USDC smallest units */
  budget: bigint;
  /** set when the budget was capped below the rider's choice: by the Base Account's balance, or the $50 maximum */
  capped?: "balance" | "max" | null;
  /** unix ms when the permission ends */
  endsAt: number;
}

export type OpenStep = "gas" | "permission" | "register";

const K = (sub: string) => `br-grant-${sub.toLowerCase()}`;
function saveGrant(g: RideGrant | null, sub: string) {
  try {
    if (g) localStorage.setItem(K(sub), JSON.stringify({ ...g, budget: g.budget.toString() }));
    else localStorage.removeItem(K(sub));
  } catch {}
}
/** The last ride's grant for this ride account (so Money can close a ride a closed tab left open). */
export function loadGrant(sub: string): RideGrant | null {
  try {
    const raw = localStorage.getItem(K(sub));
    if (!raw) return null;
    const g = JSON.parse(raw) as RideGrant & { budget: string };
    return { ...g, budget: BigInt(g.budget) };
  } catch {
    return null;
  }
}

const sp = () => import("@base-org/account/spend-permission");

/** What the permission still lets the ride pull right now (0 once ended or revoked). */
export async function permissionLeft(g: RideGrant): Promise<bigint> {
  const { getPermissionStatus } = await sp();
  const s = await getPermissionStatus(g.permission as never, { rpcUrl: BASE_RPC } as never);
  return s.isActive ? s.remainingSpend : BigInt(0);
}

/** Calls that pull `amount` USDC from the Base Account into the ride account (registers the permission first if needed). */
export async function pullCalls(g: RideGrant, amount: bigint): Promise<Call[]> {
  const { prepareSpendCallData } = await sp();
  const calls = await prepareSpendCallData(g.permission as never, amount, undefined, { rpcUrl: BASE_RPC });
  return calls.map((c) => ({ to: c.to, data: c.data, value: BigInt(0) }));
}

export async function openRide({
  owner,
  sub,
  budgetUsd,
  durationSec,
  onStep,
}: {
  owner: Address;
  sub: Address;
  budgetUsd: number;
  durationSec: number;
  onStep: (s: OpenStep) => void;
}): Promise<RideGrant> {
  const p = baseProvider();
  if (!p) throw new Error("Sign in with Base again: this page lost your Base Account session.");

  // 1 · gas for the ride account, only when it has none and nothing sponsors it
  if (!PAYMASTER_URL && (await publicClient.getBalance({ address: sub })) < MIN_RIDE_GAS_WEI) {
    onStep("gas");
    const hash = (await withPopup("approve", () =>
      p.request({
        method: "eth_sendTransaction",
        params: [{ from: owner, to: sub, value: `0x${GAS_TOPUP_WEI.toString(16)}`, data: "0x" }],
      }),
    )) as Hex;
    const rc = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
    if (rc.status !== "success") throw new Error("The gas top-up failed on chain. Nothing else was sent.");
  }

  // 2 · the spend permission: USDC, the budget the rider chose, capped only by
  // what the Base Account holds right now (read after any gas top-up) and the
  // $50 maximum. The wallet then shows exactly this number.
  const held = await balanceOf(USDC, owner).catch(() => null);
  const { units: budget, capped } = permissionAllowance(budgetUsd, held);
  if (budget < parseUnits(String(MIN_CLIP_USD), USDC_DECIMALS))
    throw new Error(`Your Base Account holds ${fmtUsdcDown(held ?? BigInt(0))} USDC, less than one $${MIN_CLIP_USD} buy. Add USDC in Money first. Nothing was approved.`);
  onStep("permission");
  const { requestSpendPermission, prepareSpendCallData } = await sp();
  const now = Date.now();
  const endsAt = now + rideWindowSec(durationSec) * 1000;
  const permission = (await withPopup("approve", () =>
    requestSpendPermission({
      account: owner,
      spender: sub,
      token: USDC,
      chainId: base.id,
      allowance: budget,
      periodInDays: 1,
      start: new Date(now - 60_000),
      end: new Date(endsAt),
      provider: p as never,
    }),
  )) as unknown as Permission;
  const grant: RideGrant = { owner, sub, permission, budget, endsAt, capped };
  saveGrant(grant, sub);

  // 3 · the ride account registers it on chain (approveWithSignature, the
  // first of the calls the SDK prepares for an unregistered permission). No
  // money moves; it proves the ride account can send without a window.
  onStep("register");
  const calls = await prepareSpendCallData(permission as never, budget, undefined, { rpcUrl: BASE_RPC });
  if (calls.length === 2) await sendRideCalls(sub, [{ to: calls[0].to, data: calls[0].data }], 120_000);
  return grant;
}

export interface RideClose {
  status: "closing" | "done" | "failed";
  /** USDC sent home, in dollars */
  usdc: number;
  /** stocks sent home (a sell that did not go through) */
  stocks: { stock: string; units: bigint }[];
  tx: Hex | null;
  revoked: boolean;
  endsAt: number;
  error?: string;
}

/** Money's "Move it home": everything in the ride account goes to the Base Account, and the last ride's permission is revoked if it is still on record. */
export async function sendHome(owner: Address, sub: Address): Promise<RideClose> {
  const g = loadGrant(sub);
  return closeRide(g && g.owner.toLowerCase() === owner.toLowerCase() ? g : { owner, sub, permission: null, budget: BigInt(0), endsAt: 0 });
}

/** Send everything the ride account holds home and revoke the permission. No window. */
export async function closeRide(g: Omit<RideGrant, "permission"> & { permission: Permission | null }): Promise<RideClose> {
  const out: RideClose = { status: "done", usdc: 0, stocks: [], tx: null, revoked: false, endsAt: g.endsAt };
  const [u, ...s] = await Promise.all([balanceOf(USDC, g.sub), ...STOCK_NAMES.map((n) => balanceOf(STOCKS[n] as Address, g.sub))]);
  const home: Call[] = [];
  if (u > BigInt(0)) home.push({ to: USDC, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [g.owner, u] }) });
  STOCK_NAMES.forEach((n, i) => {
    if (s[i] > BigInt(0)) {
      home.push({ to: STOCKS[n] as Address, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [g.owner, s[i]] }) });
      out.stocks.push({ stock: n, units: s[i] });
    }
  });
  out.usdc = Number(u) / 10 ** USDC_DECIMALS;
  let revokeCall: Call | null = null;
  if (g.permission) {
    const { prepareRevokeCallData } = await sp();
    const revoke = await prepareRevokeCallData(g.permission as never);
    revokeCall = { to: revoke.to, data: revoke.data };
  }
  if (!home.length && !revokeCall) return out;
  try {
    out.tx = await sendRideCalls(g.sub, revokeCall ? [...home, revokeCall] : home);
    out.revoked = !!revokeCall;
  } catch (e) {
    // the revoke is the optional half: send the money home on its own
    if (!home.length) {
      out.error = errLine(e);
      return out;
    }
    try {
      out.tx = await sendRideCalls(g.sub, home);
    } catch (e2) {
      out.status = "failed";
      out.error = errLine(e2);
      return out;
    }
  }
  if (out.revoked) saveGrant(null, g.sub);
  return out;
}

export const errLine = (e: unknown) => ((e as { shortMessage?: string })?.shortMessage || (e instanceof Error ? e.message : String(e))).split("\n")[0].slice(0, 220);
