"use client";
/**
 * The rider's own EVM browser wallet on Base. This app never holds a key:
 * every approval and every swap is confirmed in the wallet.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { createPublicClient, createWalletClient, custom, erc20Abi, formatUnits, getAddress, http, type Address, type EIP1193Provider } from "viem";
import { base } from "viem/chains";
import { BASE_RPC, STOCKS, STOCK_DECIMALS, STOCK_NAMES, USDC, USDC_DECIMALS, type Stock } from "@/lib/base/config";

export const publicClient = createPublicClient({ chain: base, transport: http(BASE_RPC) });

type Injected = EIP1193Provider;
export const getProvider = (): Injected | null => (typeof window === "undefined" ? null : ((window as unknown as { ethereum?: Injected }).ethereum ?? null));

/** A wallet client on Base for `account`, after switching the wallet to Base. */
export async function walletFor(account: Address) {
  const provider = getProvider();
  if (!provider) throw new Error("No browser wallet found.");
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

export interface BaseWallet {
  hasWallet: boolean;
  owner: Address | null;
  eth: number | null;
  usdc: number | null;
  stocks: Partial<Record<Stock, bigint>>;
  busy: string;
  error: string;
  connect: () => Promise<void>;
  disconnect: () => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<BaseWallet | null>(null);
const OWNER_KEY = "br-owner";

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [hasWallet, setHasWallet] = useState(false);
  const [owner, setOwner] = useState<Address | null>(null);
  const [eth, setEth] = useState<number | null>(null);
  const [usdc, setUsdc] = useState<number | null>(null);
  const [stocks, setStocks] = useState<Partial<Record<Stock, bigint>>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const clear = useCallback(() => {
    setEth(null);
    setUsdc(null);
    setStocks({});
  }, []);

  useEffect(() => {
    // wallets inject a moment after load
    const look = () => setHasWallet(!!getProvider());
    look();
    const t = setTimeout(look, 800);
    try {
      const o = localStorage.getItem(OWNER_KEY);
      if (o) setOwner(getAddress(o));
    } catch {}
    const p = getProvider();
    const changed = (accounts: Address[]) => {
      if (!localStorage.getItem(OWNER_KEY)) return;
      clear();
      setOwner(accounts[0] ? getAddress(accounts[0]) : null);
      if (accounts[0]) localStorage.setItem(OWNER_KEY, accounts[0]);
      else localStorage.removeItem(OWNER_KEY);
    };
    p?.on?.("accountsChanged", changed);
    return () => {
      clearTimeout(t);
      p?.removeListener?.("accountsChanged", changed);
    };
  }, [clear]);

  const refresh = useCallback(async () => {
    if (!owner) return;
    const [e, u, ...s] = await Promise.all([
      publicClient.getBalance({ address: owner }).catch(() => null),
      balanceOf(USDC, owner).catch(() => null),
      ...STOCK_NAMES.map((n) => balanceOf(STOCKS[n] as Address, owner).catch(() => null)),
    ]);
    if (e !== null) setEth(Number(formatUnits(e, 18)));
    if (u !== null) setUsdc(Number(formatUnits(u, USDC_DECIMALS)));
    setStocks((cur) => {
      const next = { ...cur };
      STOCK_NAMES.forEach((n, i) => {
        if (s[i] !== null) next[n] = s[i] as bigint;
      });
      return next;
    });
  }, [owner]);

  useEffect(() => {
    if (!owner) return;
    void refresh();
    const t = setInterval(() => void refresh(), 20_000);
    return () => clearInterval(t);
  }, [owner, refresh]);

  const connect = useCallback(async () => {
    const provider = getProvider();
    if (!provider) return setError("No browser wallet found.");
    setBusy("connecting");
    setError("");
    try {
      const client = createWalletClient({ chain: base, transport: custom(provider) });
      const [a] = await client.requestAddresses();
      clear();
      setOwner(getAddress(a));
      localStorage.setItem(OWNER_KEY, a);
    } catch (e) {
      setError(e instanceof Error ? e.message.split("\n")[0].slice(0, 200) : String(e));
    } finally {
      setBusy("");
    }
  }, [clear]);

  const disconnect = useCallback(() => {
    setOwner(null);
    clear();
    try {
      localStorage.removeItem(OWNER_KEY);
    } catch {}
  }, [clear]);

  const value = useMemo(
    () => ({ hasWallet, owner, eth, usdc, stocks, busy, error, connect, disconnect, refresh }),
    [hasWallet, owner, eth, usdc, stocks, busy, error, connect, disconnect, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): BaseWallet {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet outside WalletProvider");
  return v;
}

export const stockUnits = (u: bigint | undefined) => (u === undefined ? null : Number(formatUnits(u, STOCK_DECIMALS)));
