/**
 * Base (chain 8453) venue config. Coinbase tokenized stocks, swapped against
 * USDC through the LI.FI API. Tokens are identified by address, never by
 * symbol.
 */
export const BASE_CHAIN_ID = 8453;
export const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
export const USDC_DECIMALS = 6;
export const STOCK_DECIMALS = 8;
/** The LI.FI diamond on Base. Quotes pointing anywhere else are refused. */
export const LIFI_DIAMOND = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE" as const;

export const STOCKS = {
  TSLAc: "0xb2000000000000000000001e800a7f5189430cD0",
  GOOGLc: "0xb2000000000000000000002D0BA3164cc74f58B7",
  MSTRc: "0xb2000000000000000000004884b426556b92883d",
  NFLXc: "0xb20000000000000000000058B8c947e44011dFE6",
} as const;
export type Stock = keyof typeof STOCKS;
export const STOCK_NAMES = Object.keys(STOCKS) as Stock[];
export const isStock = (s: string): s is Stock => Object.prototype.hasOwnProperty.call(STOCKS, s);
export const DEFAULT_STOCK: Stock = "TSLAc";

/** Most USDC one buy can spend, in dollars. */
export const MAX_BUY_USD = 50;
/** Size of each buy: default and floor, in dollars (the cap is MAX_BUY_USD). */
export const DEFAULT_CLIP_USD = 2;
export const MIN_CLIP_USD = 1;
/** Ride budget: the most new USDC one ride may take from the rider's Base
 *  Account through its spend permission. Capped at the size cap. */
export const DEFAULT_BUDGET_USD = 10;
export const MIN_BUDGET_USD = 2;
export const MAX_BUDGET_USD = MAX_BUY_USD;

/** Coinbase's Spend Permission Manager on Base (github.com/coinbase/spend-permissions). */
export const SPEND_PERMISSION_MANAGER = "0xf85210B21cC50302F477BA56686d2019dC9b67Ad" as const;
/** Optional ERC-7677 paymaster (for example a CDP Paymaster URL). With one,
 *  the ride account's gas is sponsored; without one, it pays a few cents of ETH. */
export const PAYMASTER_URL = process.env.NEXT_PUBLIC_BASE_PAYMASTER_URL || "";
/** Slippage sent with every quote, and the most the app will ever accept. */
export const SLIPPAGE = 0.005;
export const MAX_SLIPPAGE = 0.01;
/** A quote this much worse than the pool price is refused. */
export const MAX_PRICE_GAP = 0.03;

export const BASE_RPC = process.env.NEXT_PUBLIC_BASE_RPC_URL || "https://mainnet.base.org";

export const txUrl = (hash: string) => `https://basescan.org/tx/${hash}`;
export const addressUrl = (a: string) => `https://basescan.org/address/${a}`;
export const shortHash = (h: string) => (h.length > 12 ? `${h.slice(0, 6)}…${h.slice(-4)}` : h);
