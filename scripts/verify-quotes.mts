/**
 * Real LI.FI quotes for every stock, both directions, run through the app's own
 * checks. Read-only GETs: nothing is signed or sent.
 *   npm run verify:quotes
 */
import { STOCK_NAMES } from "../src/lib/base/config";
import { checkQuote, quoteUrl, type QuoteReq } from "../src/lib/base/quote";

const from = "0x000000000000000000000000000000000000dEaD";
let failed = 0;

async function run(q: QuoteReq) {
  const body = await (await fetch(quoteUrl(q))).json();
  try {
    const ok = checkQuote(body, q);
    console.log(`ok   ${q.side} ${q.stock}: ${q.amount} in, ${ok.estimate.toAmount} out (min ${ok.estimate.toAmountMin}) via ${ok.tool}`);
    return BigInt(ok.estimate.toAmount);
  } catch (e) {
    failed++;
    console.log(`FAIL ${q.side} ${q.stock}: ${(e as Error).message} ${body?.message ?? ""}`);
    return BigInt(0);
  }
}

for (const stock of STOCK_NAMES) {
  const got = await run({ side: "buy", stock, amount: BigInt(5_000_000), from });
  if (got) await run({ side: "sell", stock, amount: got, from });
}

// the checks must refuse a tampered quote
const q: QuoteReq = { side: "buy", stock: "TSLAc", amount: BigInt(5_000_000), from };
const good = await (await fetch(quoteUrl(q))).json();
const bad: [string, (x: any) => void, Partial<QuoteReq>?][] = [
  ["other router", (x) => (x.transactionRequest.to = from)],
  ["other approval address", (x) => (x.estimate.approvalAddress = from)],
  ["ETH value", (x) => (x.transactionRequest.value = "0x1")],
  ["loose minimum", (x) => (x.estimate.toAmountMin = "1")],
  ["over the cap", () => {}, { amount: BigInt(51_000_000) }],
];
for (const [name, tamper, over] of bad) {
  const copy = structuredClone(good);
  tamper(copy);
  try {
    checkQuote(copy, { ...q, ...over });
    failed++;
    console.log(`FAIL accepted: ${name}`);
  } catch {
    console.log(`ok   refused: ${name}`);
  }
}
process.exit(failed ? 1 : 0);
