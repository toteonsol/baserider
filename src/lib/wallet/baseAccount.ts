"use client";
/**
 * BASE ACCOUNT · "Sign in with Base" and the rider's ride account.
 *
 * Base Account (@base-org/account) is a passkey smart wallet. When the rider
 * signs in, the SDK also creates (or finds) a Sub Account for this app: the
 * ride account. Its signer is a non-extractable key kept in this browser, so
 * the app can send the ride account's swaps with no popup. The ride account
 * only spends what the rider's Base Account lets it: one spend permission per
 * ride, in USDC, limited to the ride budget and the ride window.
 *
 * Config (docs.cdp.coinbase.com/coinbase-wallet/improve-ux/sub-accounts):
 *   creation: 'on-connect'   the ride account is made in the sign-in popup
 *   defaultAccount: 'universal'   the Base Account stays the identity
 *   funding: 'manual'        no automatic funding popups mid-ride: the app
 *                            pulls USDC itself with the explicit permission,
 *                            and anything it cannot do fails instead of asking
 *
 * Nothing here holds the rider's Base Account key; every Base Account action
 * (sign in, the permission, a gas top-up) opens Base Account's own window.
 */
import { createPublicClient, getAddress, http, numberToHex, type Address, type Hex } from "viem";
import { base } from "viem/chains";
import { BASE_RPC, PAYMASTER_URL } from "@/lib/base/config";
import { decodeRevert, explainRevert, OnchainRevert, userOpOutcome } from "@/lib/base/revert";

const rpc = createPublicClient({ chain: base, transport: http(BASE_RPC) });

type Req = { method: string; params?: unknown };
export interface Eip1193 {
  request: (a: Req) => Promise<unknown>;
  on?: (e: string, f: (...a: unknown[]) => void) => void;
  removeListener?: (e: string, f: (...a: unknown[]) => void) => void;
  disconnect?: () => Promise<void>;
}

type Sdk = { getProvider: () => Eip1193 };
let sdk: Sdk | null = null;
let loading: Promise<Sdk> | null = null;

/** Load the SDK once (client only). Called on page load so the sign-in click opens its popup straight away. */
export function loadBaseAccount(): Promise<Sdk> {
  if (sdk) return Promise.resolve(sdk);
  return (loading ??= import("@base-org/account").then(({ createBaseAccountSDK }) => {
    sdk = createBaseAccountSDK({
      appName: "Base Rider",
      appLogoUrl: `${location.origin}/icons/192`,
      appChainIds: [base.id],
      preference: { telemetry: false },
      subAccounts: { creation: "on-connect", defaultAccount: "universal", funding: "manual" },
      ...(PAYMASTER_URL ? { paymasterUrls: { [base.id]: PAYMASTER_URL } } : {}),
    }) as unknown as Sdk;
    return sdk;
  }));
}

export const baseProvider = (): Eip1193 | null => sdk?.getProvider() ?? null;

export interface BaseSession {
  owner: Address;
  sub: Address | null;
}

const isUnsupported = (e: unknown) => {
  const c = (e as { code?: number })?.code;
  const m = (e as { message?: string })?.message ?? "";
  return c === 4200 || c === -32601 || /not supported|method_not_supported|unsupported/i.test(m);
};

/** Sign in with Base: one Base Account window that connects, signs a sign-in message and creates the ride account. */
export async function signInWithBase(): Promise<BaseSession & { message?: string; signature?: Hex }> {
  const s = await loadBaseAccount();
  const p = s.getProvider();
  const nonce = crypto.randomUUID().replace(/-/g, "");
  let owner: Address;
  let message: string | undefined;
  let signature: Hex | undefined;
  try {
    const r = (await p.request({
      method: "wallet_connect",
      params: [{ version: "1", capabilities: { signInWithEthereum: { nonce, chainId: numberToHex(base.id) } } }],
    })) as { accounts: { address: string; capabilities?: { signInWithEthereum?: { message: string; signature: Hex } } }[] };
    owner = getAddress(r.accounts[0].address);
    message = r.accounts[0].capabilities?.signInWithEthereum?.message;
    signature = r.accounts[0].capabilities?.signInWithEthereum?.signature;
  } catch (e) {
    if (!isUnsupported(e)) throw e;
    const [a] = (await p.request({ method: "eth_requestAccounts" })) as string[];
    owner = getAddress(a);
  }
  const sub = await findRideAccount(owner, true);
  return { owner, sub, message, signature };
}

/** The ride account (Sub Account) for this app, or null. `create` adds one when missing (a Base Account window). */
export async function findRideAccount(owner: Address, create = false): Promise<Address | null> {
  const p = (await loadBaseAccount()).getProvider();
  try {
    const r = (await p.request({ method: "wallet_getSubAccounts", params: [{ account: owner, domain: location.origin }] })) as { subAccounts?: { address: string }[] };
    const a = r.subAccounts?.[0]?.address;
    if (a) return getAddress(a);
  } catch {}
  if (!create) return null;
  const r = (await p.request({ method: "wallet_addSubAccount", params: [{ account: { type: "create" } }] })) as { address: string };
  return getAddress(r.address);
}

/** The accounts the SDK restored from this browser, without any window. */
export async function restoredAccounts(): Promise<Address[]> {
  const p = (await loadBaseAccount()).getProvider();
  try {
    return ((await p.request({ method: "eth_accounts" })) as string[]).map((a) => getAddress(a));
  } catch {
    return [];
  }
}

export async function signOutBase() {
  try {
    await baseProvider()?.disconnect?.();
  } catch {}
}

/* ── the ride account sends calls: no window ── */
export interface Call {
  to: Address;
  data?: Hex;
  value?: bigint;
  /** this call's gas limit (Base Account's per-call gasLimitOverride); unset lets the wallet estimate */
  gas?: bigint;
}

/**
 * What a mined batch really did. The bundle transaction succeeds even when
 * the batch inside it reverts, so read the EntryPoint's UserOperationEvent
 * for this sender: success false throws OnchainRevert with the decoded
 * reason (UserOperationRevertReason). A receipt we cannot read is not
 * called a success or a failure here; the caller still checks what moved.
 */
async function assertBatchLanded(sub: Address, hash: Hex, id: string) {
  const rc = await rpc.waitForTransactionReceipt({ hash, timeout: 60_000 }).catch(() => null);
  if (!rc) return;
  const out = userOpOutcome(rc.logs, sub, id);
  if (out && !out.success) {
    const reason = out.reason ?? decodeRevert("0x");
    throw new OnchainRevert(reason, explainRevert(reason), hash);
  }
  if (!out && rc.status !== "success") {
    const reason = decodeRevert("0x");
    throw new OnchainRevert(reason, explainRevert(reason), hash);
  }
}

const withTimeout = <T,>(p: Promise<T>, ms: number, why: string): Promise<T> =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(why)), ms))]);

/**
 * One atomic batch from the ride account (EIP-5792 wallet_sendCalls), then
 * wait until it is mined. Returns the transaction hash. Never waits forever:
 * no answer in time is an error, so the ride goes flat instead of hanging.
 */
export async function sendRideCalls(sub: Address, calls: Call[], timeoutMs = 90_000): Promise<Hex> {
  const p = baseProvider();
  if (!p) throw new Error("Sign in with Base again: this page lost your Base Account session.");
  const started = Date.now();
  const res = await withTimeout(
    p.request({
      method: "wallet_sendCalls",
      params: [
        {
          version: "2.0.0",
          chainId: numberToHex(base.id),
          from: sub,
          atomicRequired: true,
          calls: calls.map((c) => ({
            to: c.to,
            data: c.data ?? "0x",
            value: numberToHex(c.value ?? BigInt(0)),
            ...(c.gas ? { capabilities: { gasLimitOverride: { value: numberToHex(c.gas) } } } : {}),
          })),
          ...(PAYMASTER_URL ? { capabilities: { paymasterService: { url: PAYMASTER_URL } } } : {}),
        },
      ],
    }),
    45_000,
    "No answer from your ride account in 45 seconds. Nothing more was sent.",
  );
  const id = typeof res === "string" ? res : (res as { id?: string })?.id;
  if (!id) throw new Error("Your ride account did not return a batch id. Nothing more was sent.");
  // poll the batch until it lands (EIP-5792: 100 pending, 200 confirmed, 4xx/5xx failed)
  while (Date.now() - started < timeoutMs) {
    await new Promise((r) => setTimeout(r, 1200));
    type Status = { status?: number | string; receipts?: { transactionHash?: Hex; status?: string }[] };
    let st: Status | null;
    try {
      st = (await p.request({ method: "wallet_getCallsStatus", params: [id] })) as Status;
    } catch {
      continue;
    }
    const s = st?.status;
    const hash = st?.receipts?.[0]?.transactionHash;
    if (s === 200 || s === "CONFIRMED" || s === "success") {
      if (hash) {
        await assertBatchLanded(sub, hash, id);
        if (st?.receipts?.[0]?.status === "0x0") throw new Error(`The batch reverted on chain. Only the network fee was spent. tx ${hash}`);
        return hash;
      }
    }
    if (typeof s === "number" && s >= 400) {
      if (hash) await assertBatchLanded(sub, hash, id); // throws with the decoded reason when there is one
      throw new Error(s === 500 || s === 600 ? `The batch reverted on chain. Only the network fee was spent.${hash ? ` tx ${hash}` : ""}` : "Base did not take the batch. Nothing was sent.");
    }
    if (s === "failure") throw new Error("The batch failed. Nothing was swapped.");
  }
  throw new Error("The swap did not confirm in time. Check your ride account on BaseScan before riding again.");
}
