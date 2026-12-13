"use client";
/**
 * The rider's wallets on Base. This app never holds a key.
 *
 *   Base Account   "Sign in with Base" (lib/wallet/baseAccount.ts): the
 *                  identity, the money, and the ride account (its Sub
 *                  Account) that sends a ride's swaps with no popups after one
 *                  up-front approval. Riding needs this.
 *   Another wallet "Use another wallet": an injected browser wallet (Rabby,
 *                  MetaMask). Used to fund the Base Account or receive a
 *                  withdrawal, and to sell leftovers. It cannot ride.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { createPublicClient, createWalletClient, custom, erc20Abi, formatUnits, getAddress, http, type Address, type EIP1193Provider } from "viem";
import { base } from "viem/chains";
import { BASE_RPC, STOCKS, STOCK_NAMES, STOCK_DECIMALS, USDC, USDC_DECIMALS, type Stock } from "@/lib/base/config";
import { baseProvider, findRideAccount, loadBaseAccount, restoredAccounts, signInWithBase, signOutBase } from "./baseAccount";
import { installPopupWatch, setPopupRetry, withPopup } from "./popup";

export const publicClient = createPublicClient({ chain: base, transport: http(BASE_RPC) });

type Injected = EIP1193Provider;
export const getProvider = (): Injected | null => (typeof window === "undefined" ? null : ((window as unknown as { ethereum?: Injected }).ethereum ?? null));

let baseOwner: string | null = null;
/** The provider that signs for `account`: Base Account's for the signed-in Base Account, else the injected wallet. */
export function providerFor(account: string): Injected | null {
  if (baseOwner && account.toLowerCase() === baseOwner.toLowerCase()) return (baseProvider() as unknown as Injected) ?? null;
  return getProvider();
}

/** A wallet client on Base for `account`, after switching the wallet to Base. */
export async function walletFor(account: Address) {
  const provider = providerFor(account);
  if (!provider) throw new Error("No wallet found for this address. Sign in again.");
  const client = createWalletClient({ account, chain: base, transport: custom(provider) });
  const accounts = await client.getAddresses();
  if (!accounts.some((a) => a.toLowerCase() === account.toLowerCase())) throw new Error("Your wallet switched accounts. Connect again.");
  if ((await client.getChainId()) !== base.id) {
    try {
      await client.switchChain({ id: base.id });
    } catch {
      await client.addChain({ chain: base });
      await client.switchChain({ id: base.id });
    }
  }
  if ((await client.getChainId()) !== base.id) throw new Error("Switch your wallet to Base first.");
  return client;
}

export const balanceOf = (token: Address, owner: Address) => publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] });

export interface Holdings {
  eth: number | null;
  usdc: number | null;
  /** USDC in smallest units */
  usdcUnits: bigint | null;
  /** ETH in wei */
  ethWei: bigint | null;
  stocks: Partial<Record<Stock, bigint>>;
}
const empty = (): Holdings => ({ eth: null, usdc: null, usdcUnits: null, ethWei: null, stocks: {} });

async function readHoldings(a: Address): Promise<Holdings> {
  const [e, u, ...s] = await Promise.all([
    publicClient.getBalance({ address: a }).catch(() => null),
    balanceOf(USDC, a).catch(() => null),
    ...STOCK_NAMES.map((n) => balanceOf(STOCKS[n] as Address, a).catch(() => null)),
  ]);
  const stocks: Partial<Record<Stock, bigint>> = {};
  STOCK_NAMES.forEach((n, i) => {
    if (s[i] !== null) stocks[n] = s[i] as bigint;
  });
  return { eth: e === null ? null : Number(formatUnits(e, 18)), usdc: u === null ? null : Number(formatUnits(u, USDC_DECIMALS)), usdcUnits: u, ethWei: e, stocks };
}

export type WalletKind = "base" | "injected";

export interface BaseWallet {
  /** an injected browser wallet is on this page */
  hasWallet: boolean;
  /** what `owner` is: a Base Account (can ride) or another wallet (fund and withdraw only) */
  kind: WalletKind | null;
  /** the rider's identity: the Base Account when signed in, else the other wallet */
  owner: Address | null;
  /** the Base Account's ride account (Sub Account) for this app */
  sub: Address | null;
  /** an injected wallet connected beside the Base Account, for funding and withdrawing */
  funder: Address | null;
  /** riding is possible: signed in with Base and the ride account is known */
  canRide: boolean;
  eth: number | null;
  usdc: number | null;
  /** the Base Account's exact balances: USDC units and ETH wei */
  mine: Holdings;
  stocks: Partial<Record<Stock, bigint>>;
  ride: Holdings;
  funderHoldings: Holdings;
  /** the other wallet's name, as it says it ("Rabby", "MetaMask"), for plain error lines */
  funderName: string;
  busy: string;
  error: string;
  /** Sign in with Base */
  signIn: () => Promise<void>;
  /** Use another wallet (injected) */
  connect: () => Promise<void>;
  disconnect: () => void;
  disconnectFunder: () => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<BaseWallet | null>(null);
const OWNER_KEY = "br-owner"; // the injected wallet
const BASE_KEY = "br-base"; // {owner, sub}

const errLine = (e: unknown) => {
  const m = (e as { shortMessage?: string })?.shortMessage || (e instanceof Error ? e.message : String(e));
  if ((e as { code?: number })?.code === 4001 || /reject|denied|declin|closed/i.test(m)) return "You closed it before it finished. Nothing changed.";
  return m.split("\n")[0].slice(0, 200);
};

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [hasWallet, setHasWallet] = useState(false);
  const [baseAcct, setBaseAcct] = useState<{ owner: Address; sub: Address | null } | null>(null);
  const [injected, setInjected] = useState<Address | null>(null);
  const [mine, setMine] = useState<Holdings>(empty);
  const [ride, setRide] = useState<Holdings>(empty);
  const [funderH, setFunderH] = useState<Holdings>(empty);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const owner = baseAcct?.owner ?? injected;
  const kind: WalletKind | null = baseAcct ? "base" : injected ? "injected" : null;
  const funder = baseAcct ? injected : null;
  baseOwner = baseAcct?.owner ?? null;

  useEffect(() => {
    installPopupWatch();
    // wallets inject a moment after load
    const look = () => setHasWallet(!!getProvider());
    look();
    const t = setTimeout(look, 800);
    try {
      const o = localStorage.getItem(OWNER_KEY);
      if (o) setInjected(getAddress(o));
      const b = localStorage.getItem(BASE_KEY);
      if (b) {
        const v = JSON.parse(b) as { owner: string; sub: string | null };
        setBaseAcct({ owner: getAddress(v.owner), sub: v.sub ? getAddress(v.sub) : null });
      }
    } catch {}
    // load the SDK now so the sign-in click opens its window straight away
    void loadBaseAccount()
      .then(async () => {
        const b = localStorage.getItem(BASE_KEY);
        if (!b) return;
        // the SDK keeps its own session in this browser: if it forgot it, sign in again
        const accts = (await restoredAccounts()).map((a) => a.toLowerCase());
        const v = JSON.parse(b) as { owner: string };
        if (!accts.includes(v.owner.toLowerCase())) {
          localStorage.removeItem(BASE_KEY);
          setBaseAcct(null);
        }
      })
      .catch(() => {});
    const p = getProvider();
    const changed = (accounts: Address[]) => {
      if (!localStorage.getItem(OWNER_KEY)) return;
      setInjected(accounts[0] ? getAddress(accounts[0]) : null);
      if (accounts[0]) localStorage.setItem(OWNER_KEY, accounts[0]);
      else localStorage.removeItem(OWNER_KEY);
    };
    p?.on?.("accountsChanged", changed);
    return () => {
      clearTimeout(t);
      p?.removeListener?.("accountsChanged", changed);
    };
  }, []);

  const refresh = useCallback(async () => {
    const jobs: Promise<void>[] = [];
    if (owner) jobs.push(readHoldings(owner).then(setMine));
    else setMine(empty());
    if (baseAcct?.sub) jobs.push(readHoldings(baseAcct.sub).then(setRide));
    else setRide(empty());
    if (baseAcct && injected) jobs.push(readHoldings(injected).then(setFunderH));
    else setFunderH(empty());
    await Promise.all(jobs);
  }, [owner, baseAcct, injected]);

  useEffect(() => {
    if (!owner) return;
    void refresh();
    const t = setInterval(() => void refresh(), 20_000);
    return () => clearInterval(t);
  }, [owner, refresh]);

  const signIn = useCallback(async () => {
    setBusy("signing in");
    setError("");
    try {
      // the Coinbase window (email code or passkey): the panel keeps the rider oriented while it is open
      const { s, sub } = await withPopup("signin", async () => {
        const s = await signInWithBase();
        return { s, sub: s.sub ?? (await findRideAccount(s.owner, true)) };
      });
      // the sign-in message is checked here too (ERC-6492 aware): a wrong signature is refused
      if (s.message && s.signature) {
        const ok = await publicClient.verifyMessage({ address: s.owner, message: s.message, signature: s.signature }).catch(() => null);
        if (ok === false) throw new Error("The sign-in signature did not check out. Try again.");
      }
      setMine(empty());
      setRide(empty());
      setBaseAcct({ owner: s.owner, sub });
      localStorage.setItem(BASE_KEY, JSON.stringify({ owner: s.owner, sub }));
    } catch (e) {
      setError(errLine(e));
    } finally {
      setBusy("");
    }
  }, []);

  // "Start over" in the Coinbase window panel opens a fresh sign-in
  useEffect(() => {
    setPopupRetry("signin", () => void signIn());
    return () => setPopupRetry("signin", null);
  }, [signIn]);

  const connect = useCallback(async () => {
    const provider = getProvider();
    if (!provider) return setError("No browser wallet found on this page.");
    setBusy("connecting");
    setError("");
    try {
      const client = createWalletClient({ chain: base, transport: custom(provider) });
      const [a] = await client.requestAddresses();
      setInjected(getAddress(a));
      localStorage.setItem(OWNER_KEY, a);
    } catch (e) {
      setError(errLine(e));
    } finally {
      setBusy("");
    }
  }, []);

  const disconnectFunder = useCallback(() => {
    setInjected(null);
    setFunderH(empty());
    try {
      localStorage.removeItem(OWNER_KEY);
    } catch {}
  }, []);

  const disconnect = useCallback(() => {
    setBaseAcct(null);
    setInjected(null);
    setMine(empty());
    setRide(empty());
    setFunderH(empty());
    void signOutBase();
    try {
      localStorage.removeItem(OWNER_KEY);
      localStorage.removeItem(BASE_KEY);
    } catch {}
  }, []);

  const value = useMemo<BaseWallet>(
    () => ({
      hasWallet,
      kind,
      owner,
      sub: baseAcct?.sub ?? null,
      funder,
      canRide: !!baseAcct?.sub,
      eth: mine.eth,
      usdc: mine.usdc,
      mine,
      stocks: mine.stocks,
      ride,
      funderHoldings: funderH,
      funderName: walletName(),
      busy,
      error,
      signIn,
      connect,
      disconnect,
      disconnectFunder,
      refresh,
    }),
    [hasWallet, kind, owner, baseAcct, funder, mine, ride, funderH, busy, error, signIn, connect, disconnect, disconnectFunder, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): BaseWallet {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet outside WalletProvider");
  return v;
}

/** The injected wallet's own name, for lines like "Rabby says this would fail". */
export function walletName(): string {
  const p = getProvider() as unknown as Record<string, unknown> | null;
  if (!p) return "Your wallet";
  if (p.isRabby) return "Rabby";
  if (p.isCoinbaseWallet) return "Coinbase Wallet";
  if (p.isPhantom) return "Phantom";
  if (p.isMetaMask) return "MetaMask";
  return "Your wallet";
}

export const stockUnits = (u: bigint | undefined) => (u === undefined ? null : Number(formatUnits(u, STOCK_DECIMALS)));
