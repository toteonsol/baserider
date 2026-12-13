/**
 * WHY A TRADE DID NOT HAPPEN · every refused or failed swap, in plain words.
 *
 * The executors and the swap path throw sentences written for a log. The
 * rider is driving, so each one is sorted into a short reason they can read
 * at a glance (title) and one line on what it means (line). Pure.
 */

export type WhyCode =
  | "budget"
  | "approval-ended"
  | "eth"
  | "gas"
  | "price"
  | "quote"
  | "would-fail"
  | "reverted"
  | "busy"
  | "region"
  | "slow"
  | "session"
  | "other";

export interface Why {
  code: WhyCode;
  /** big, read while driving */
  title: string;
  /** what it means and what to do */
  line: string;
  /** the contract's own reason, shown small ("IG", "ExceededSpendPermission …") */
  raw?: string;
  /** the transaction, when one went on chain */
  tx?: string;
}

const RULES: [RegExp, WhyCode][] = [
  [/region/i, "region"],
  [/ran short of gas/i, "gas"],
  [/budget used up|under the \$\d+ floor|over what the ride's budget approval still allows/i, "budget"],
  [/permission has ended|approval has ended|permission.*(expired|ended)|budget approval was not usable/i, "approval-ended"],
  [/eth for (network )?fees|insufficient funds|not enough eth|gas required exceeds|for gas/i, "eth"],
  [/would fail on chain/i, "would-fail"],
  [/worse than the pool price|price moved|price move/i, "price"],
  [/no quote|no route|quote failed|no live pool price|bad request/i, "quote"],
  [/reverted/i, "reverted"],
  [/still confirming|already holds stock/i, "busy"],
  [/did not confirm in time|no answer from your ride account|timed? ?out/i, "slow"],
  [/sign in with base again|lost your base account session|session/i, "session"],
];

const TEXT: Record<Exclude<WhyCode, "other">, Omit<Why, "code">> = {
  budget: { title: "Budget used up", line: "This ride has spent its budget. Sell to free cash, or end the ride." },
  "approval-ended": { title: "Your ride approval ended", line: "No more trades can start. End the ride and approve a new one." },
  gas: { title: "Trade ran short of gas", line: "A pool on the route holds gas in reserve. No money moved; only the network fee was spent." },
  eth: { title: "Not enough ETH for fees", line: "Your ride account needs a little ETH on Base for network fees. Add some in Money." },
  price: { title: "Price moved too much since the quote", line: "Nothing was sent. Try again in a moment." },
  quote: { title: "Quote unavailable", line: "No fair price from the market right now. Nothing was sent." },
  "would-fail": { title: "This trade would fail right now", line: "The check before sending caught it, so nothing was sent." },
  reverted: { title: "Trade failed on chain", line: "Base refused it after sending. Only the network fee was spent." },
  busy: { title: "Still confirming the last trade", line: "One trade at a time. Your next move goes as soon as it lands." },
  region: { title: "Not available in your region", line: "Live trading is closed where you are." },
  slow: { title: "Base was slow to confirm", line: "Check your ride account on BaseScan before trying again." },
  session: { title: "Sign in again", line: "This page lost your Base Account session. Sign in with Base again." },
};

/** The contract's reason and the transaction, when the error sentence carries them (src/lib/base/revert.ts revertMessage). */
export function revertBits(error: string): { raw?: string; tx?: string } {
  const raw = /\(on-chain reason: ([^)]*)\)/i.exec(error)?.[1]?.trim();
  const tx = /\b(0x[0-9a-fA-F]{64})\b/.exec(error)?.[1];
  return { ...(raw ? { raw } : {}), ...(tx ? { tx } : {}) };
}

/** Sort an error sentence into a reason the rider can read while driving. */
export function whyNot(error: string | null | undefined): Why {
  const e = String(error ?? "").trim();
  const bits = revertBits(e);
  // a decoded on-chain reason (src/lib/base/revert.ts): its plain line is already written for the rider
  const m = /(Reverted on chain|[A-Z][A-Za-z ]*? would fail on chain right now): (.*?)\s*\(on-chain reason:/i.exec(e);
  if (m) {
    const sent = /^reverted/i.test(m[1]);
    const hit = RULES.find(([re, c]) => (c === "gas" || c === "budget" || c === "approval-ended" || c === "price") && re.test(m[2]));
    const code: Exclude<WhyCode, "other"> = (hit?.[1] as Exclude<WhyCode, "other"> | undefined) ?? (sent ? "reverted" : "would-fail");
    return { code, title: TEXT[code].title, line: m[2], ...bits };
  }
  for (const [re, code] of RULES) if (re.test(e)) return { code, ...TEXT[code as Exclude<WhyCode, "other">], ...bits };
  // keep the executor's own words, without its "Buy did not go through:" lead or the raw bits shown apart
  const line =
    e
      .replace(/^(buy|sell) did not go through:\s*/i, "")
      .replace(/\s*\(on-chain reason: [^)]*\)/i, "")
      .replace(/\s*tx 0x[0-9a-fA-F]{64}/, "")
      .slice(0, 160) || "Nothing was sent.";
  return { code: "other", title: "Trade did not go through", line, ...bits };
}
