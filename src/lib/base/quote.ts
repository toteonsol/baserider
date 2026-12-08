/**
 * Quote rules. The server fetches from LI.FI and runs these checks; the
 * browser runs them again on what it receives before anything is signed.
 */
import { BASE_CHAIN_ID, LIFI_DIAMOND, MAX_BUY_USD, MAX_SLIPPAGE, SLIPPAGE, STOCKS, USDC, USDC_DECIMALS, type Stock } from "./config";

export interface QuoteReq {
  side: "buy" | "sell";
  stock: Stock;
  /** smallest units of the token being sold (USDC for buy, stock for sell) */
  amount: bigint;
  from: string;
}

export interface Quote {
  action: { fromToken: { address: string }; toToken: { address: string }; fromAmount: string; fromChainId: number; toChainId: number; slippage: number; toAddress?: string; fromAddress?: string };
  estimate: { approvalAddress: string; toAmount: string; toAmountMin: string; gasCosts?: { amountUSD?: string }[] };
  transactionRequest: { to: string; data: string; value?: string; chainId: number; from: string; gasLimit?: string };
  tool?: string;
}

export const MAX_BUY_UNITS = BigInt(MAX_BUY_USD) * BigInt(10 ** USDC_DECIMALS);

export function quoteUrl(q: QuoteReq): string {
  const buy = q.side === "buy";
  const p = new URLSearchParams({
    fromChain: String(BASE_CHAIN_ID),
    toChain: String(BASE_CHAIN_ID),
    fromToken: buy ? USDC : STOCKS[q.stock],
    toToken: buy ? STOCKS[q.stock] : USDC,
    fromAmount: q.amount.toString(),
    fromAddress: q.from,
    slippage: String(SLIPPAGE),
  });
  return `https://li.quest/v1/quote?${p}`;
}

const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** Throws with a plain reason if the quote is not exactly what was asked for. */
export function checkQuote(quote: Quote, q: QuoteReq): Quote {
  const bad = (why: string): never => {
    throw new Error(`Quote refused: ${why}. Nothing was sent.`);
  };
  const a = quote?.action;
  const e = quote?.estimate;
  const t = quote?.transactionRequest;
  if (!a || !e || !t) bad("incomplete answer");
  const buy = q.side === "buy";
  if (q.amount <= BigInt(0)) bad("empty amount");
  if (buy && q.amount > MAX_BUY_UNITS) bad(`over the $${MAX_BUY_USD} size cap`);
  if (!same(t.to, LIFI_DIAMOND)) bad("unknown router");
  if (!same(e.approvalAddress, LIFI_DIAMOND)) bad("unknown approval address");
  if (t.chainId !== BASE_CHAIN_ID || a.fromChainId !== BASE_CHAIN_ID || a.toChainId !== BASE_CHAIN_ID) bad("wrong chain");
  if (!same(t.from, q.from)) bad("wrong sender");
  if (a.toAddress && !same(a.toAddress, q.from)) bad("wrong receiver");
  if (!same(a.fromToken.address, buy ? USDC : STOCKS[q.stock]) || !same(a.toToken.address, buy ? STOCKS[q.stock] : USDC)) bad("wrong token");
  if (BigInt(a.fromAmount) !== q.amount) bad("wrong amount");
  if (BigInt(t.value || "0") !== BigInt(0)) bad("it asks to send ETH");
  const out = BigInt(e.toAmount);
  const min = BigInt(e.toAmountMin);
  if (!(a.slippage <= MAX_SLIPPAGE)) bad("slippage over the cap");
  if (min <= BigInt(0) || min * BigInt(10_000) < out * BigInt(Math.round((1 - MAX_SLIPPAGE) * 10_000))) bad("minimum received is under the slippage cap");
  return quote;
}
