/**
 * AMOUNTS · exact token amounts for Money, as bigints, never floats.
 *
 * Balances show truncated (never rounded up), so the number on screen is
 * always something the wallet really has. MAX is the raw balance itself
 * (minus a gas reserve for ETH), so sending MAX never fails on "amount is
 * above your balance". Every amount is checked before a wallet is asked, and
 * a refusal is one plain sentence. Pure.
 */

/** "10.348123" from 10348123n with 6 decimals: truncated to `dp` places, never rounded up. */
export function fmtUnitsDown(units: bigint, decimals: number, dp = decimals): string {
  const neg = units < BigInt(0);
  const u = neg ? -units : units;
  const base = BigInt(10) ** BigInt(decimals);
  const whole = u / base;
  const frac = (u % base).toString().padStart(decimals, "0").slice(0, Math.max(0, Math.min(dp, decimals)));
  const s = dp > 0 ? `${whole.toString()}.${frac.padEnd(dp, "0")}` : whole.toString();
  return neg ? `-${s}` : s;
}

/** USDC to 6 decimals, truncated. */
export const fmtUsdcDown = (units: bigint) => fmtUnitsDown(units, 6, 6);
/** ETH to 6 decimals, truncated. */
export const fmtEthDown = (wei: bigint) => fmtUnitsDown(wei, 18, 6);

/** The exact amount typed, in smallest units; null when it is not a plain positive number. */
export function parseAmount(text: string, decimals: number): bigint | null {
  const t = text.trim();
  if (!/^\d*\.?\d*$/.test(t) || t === "" || t === ".") return null;
  const [w, f = ""] = t.split(".");
  if (f.length > decimals) return null;
  const units = BigInt(w || "0") * BigInt(10) ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
  return units;
}

/** What MAX sends: the whole balance, less a reserve (gas for an ETH send). Never below zero. */
export const maxSendable = (balance: bigint, reserve: bigint = BigInt(0)) => (balance > reserve ? balance - reserve : BigInt(0));

export type SendCheck = { ok: true; units: bigint } | { ok: false; error: string };

/**
 * Check an amount before any wallet is asked. `reserve` is held back from
 * the balance (ETH for the network fee of the send itself).
 */
export function checkSend(o: { text: string; balance: bigint | null; decimals: number; symbol: string; reserve?: bigint; min?: bigint }): SendCheck {
  const units = parseAmount(o.text, o.decimals);
  const show = (u: bigint) => `${fmtUnitsDown(u, o.decimals, 6)} ${o.symbol}`;
  if (units === null) return { ok: false, error: `Type an amount like 5 or 0.25${o.decimals < 18 ? `, up to ${o.decimals} decimals` : ""}.` };
  if (units <= BigInt(0)) return { ok: false, error: "Type an amount above zero." };
  if (o.balance === null) return { ok: false, error: "Still reading the balance. Try again in a moment." };
  const reserve = o.reserve ?? BigInt(0);
  if (units > o.balance) return { ok: false, error: `The amount is above your balance of ${show(o.balance)}.` };
  if (reserve > BigInt(0) && units > maxSendable(o.balance, reserve))
    return { ok: false, error: `Leave a little for the network fee: the most you can send is ${show(maxSendable(o.balance, reserve))}.` };
  if (o.min != null && units < o.min) return { ok: false, error: `The smallest amount is ${show(o.min)}.` };
  return { ok: true, units };
}

/** A wallet's refusal, in words, with the wallet's name ("Rabby says this would fail: ..."). */
export function walletSays(wallet: string, raw: string, ctx: { balance: bigint | null; decimals: number; symbol: string }): string {
  const m = raw.split("\n")[0];
  if (/reject|denied|declin|cancel|closed/i.test(m)) return `You closed ${wallet} before it sent. Nothing moved.`;
  const bal = ctx.balance != null ? ` of ${fmtUnitsDown(ctx.balance, ctx.decimals, 6)} ${ctx.symbol}` : "";
  if (/exceeds balance|transfer amount exceeds|insufficient balance/i.test(m)) return `${wallet} says this would fail: the amount is above your balance${bal}.`;
  if (/insufficient funds|gas/i.test(m)) return `${wallet} says this would fail: not enough ETH on Base to pay the network fee.`;
  if (/chain|network/i.test(m)) return `${wallet} is on another network. Switch it to Base and try again.`;
  return `${wallet} says this would fail: ${m.slice(0, 140)}`;
}
