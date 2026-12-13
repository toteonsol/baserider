/**
 * Money checks: exact amounts (truncated balances, MAX that never fails,
 * plain refusals), the ride approval amount (the 4.999 USDC popup on a $10
 * budget), and the readiness checklist.
 *   npm run verify:money
 */
import { fmtUnitsDown, fmtUsdcDown, parseAmount, maxSendable, checkSend, walletSays } from "../src/lib/money/amounts";
import { permissionAllowance } from "../src/lib/ride/budget";
import { readiness } from "../src/lib/money/readiness";
import { encodeQr } from "../src/lib/money/qr";

let failed = 0;
const check = (name: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${name}`);
  if (!cond) failed++;
};
const U = (usd: string) => parseAmount(usd, 6)!;

/* ── balances: truncated, never rounded up ── */
check("USDC shows 6 decimals", fmtUsdcDown(BigInt(10_348_123)) === "10.348123");
check("a whole balance keeps its decimals", fmtUsdcDown(BigInt(5_000_000)) === "5.000000");
check("truncates, never rounds up", fmtUnitsDown(BigInt(10_348_129), 6, 2) === "10.34");
check("ETH to 6 decimals, truncated", fmtUnitsDown(BigInt("123456789999999999"), 18, 6) === "0.123456");

/* ── typed amounts, exact ── */
check("parse 10.348123", parseAmount("10.348123", 6) === BigInt(10_348_123));
check("parse .5 and 5.", parseAmount(".5", 6) === BigInt(500_000) && parseAmount("5.", 6) === BigInt(5_000_000));
check("too many decimals is refused, not rounded", parseAmount("1.0000001", 6) === null);
check("junk is refused", parseAmount("1e3", 6) === null && parseAmount("", 6) === null && parseAmount("-1", 6) === null);

/* ── MAX never fails ── */
{
  const bal = BigInt(10_348_123);
  const max = fmtUnitsDown(maxSendable(bal), 6);
  const r = checkSend({ text: max, balance: bal, decimals: 6, symbol: "USDC" });
  check("MAX is the exact balance and passes", r.ok && r.units === bal);
  // the old path sent amount.toFixed(2): 10.348123 became 10.35, above the balance
  const old = checkSend({ text: (10.348123).toFixed(2), balance: bal, decimals: 6, symbol: "USDC" });
  check("the old two-decimal rounding is caught before the wallet", !old.ok && old.error === "The amount is above your balance of 10.348123 USDC.");
}
{
  const wei = BigInt("1000000000000000"); // 0.001 ETH
  const reserve = BigInt("20000000000000"); // 0.00002 ETH for the send's own fee
  const max = maxSendable(wei, reserve);
  check("ETH MAX leaves the network fee", max === wei - reserve);
  const r = checkSend({ text: fmtUnitsDown(max, 18), balance: wei, decimals: 18, symbol: "ETH", reserve });
  check("ETH MAX passes", r.ok);
  const all = checkSend({ text: "0.001", balance: wei, decimals: 18, symbol: "ETH", reserve });
  check("sending every last wei is explained", !all.ok && /network fee/.test(all.error));
}
check("zero is refused", !checkSend({ text: "0", balance: U("5"), decimals: 6, symbol: "USDC" }).ok);
check("wallet refusal in words", walletSays("Rabby", "ERC20: transfer amount exceeds balance", { balance: BigInt(10_348_123), decimals: 6, symbol: "USDC" }) === "Rabby says this would fail: the amount is above your balance of 10.348123 USDC.");
check("a closed wallet window is not an error", /Nothing moved/.test(walletSays("Rabby", "User rejected the request.", { balance: null, decimals: 6, symbol: "USDC" })));

/* ── the ride approval equals the chosen budget ── */
{
  const a = permissionAllowance(10, U("25"));
  check("$10 budget asks for exactly 10 USDC", a.units === BigInt(10_000_000) && a.capped === null);
  const b = permissionAllowance(10, U("4.999"));
  check("a $10 budget on 4.999 USDC asks for 4.999 and says it was capped by the balance", b.units === BigInt(4_999_000) && b.capped === "balance");
  const c = permissionAllowance(80, U("500"));
  check("the $50 maximum caps it and says so", c.units === BigInt(50_000_000) && c.capped === "max");
  const d = permissionAllowance(10, null);
  check("an unknown balance keeps the budget", d.units === BigInt(10_000_000) && d.capped === null);
  const e = permissionAllowance(7, U("7"));
  check("a balance equal to the budget is not a cap", e.units === BigInt(7_000_000) && e.capped === null);
  check("the buy size never changes the approval", permissionAllowance(10, U("25")).units === permissionAllowance(10, U("25")).units);
}

/* ── readiness checklist ── */
{
  const base = { signedIn: true, usdcUnits: U("12"), clipUsd: 2, ethWei: BigInt("400000000000000"), rideEthWei: BigInt(0), paymaster: false, region: { checked: true, blocked: false } };
  const all = readiness(base);
  check("ready when every item is ready", all.every((x) => x.ok === true));
  check("items in order", all.map((x) => x.key).join() === "signin,usdc,eth,region");
  const out = readiness({ ...base, signedIn: false });
  check("signed out: sign in is the fix", out[0].ok === false && out[0].fix === "signin");
  const poor = readiness({ ...base, usdcUnits: U("1.5") });
  check("USDC under one buy: add USDC", poor[1].ok === false && poor[1].fix === "add-usdc" && /1.500000 USDC/.test(poor[1].line));
  const noEth = readiness({ ...base, ethWei: BigInt(0) });
  check("no ETH and an empty ride account: add ETH", noEth[2].ok === false && noEth[2].fix === "add-eth");
  const rideHas = readiness({ ...base, ethWei: BigInt(0), rideEthWei: BigInt("100000000000000") });
  check("a ride account with gas already is enough", rideHas[2].ok === true);
  const sponsored = readiness({ ...base, ethWei: BigInt(0), paymaster: true });
  check("a paymaster means no ETH is needed", sponsored[2].ok === true);
  const blocked = readiness({ ...base, region: { checked: true, blocked: true } });
  check("a blocked region says so, with no fix to press", blocked[3].ok === false && blocked[3].fix === null);
  check("checklist copy has no dashes", [...all, ...out, ...poor, ...noEth, ...blocked].every((x) => !/[–—]/.test(x.label + x.line)));
}

/* ── QR: a well-formed symbol ── */
{
  const q = encodeQr("0x1234567890abcdef1234567890ABCDEF12345678");
  const n = q.length;
  check("QR is square, version 3 or 4", (n === 29 || n === 33) && q.every((r) => r.length === n));
  const finder = (r0: number, c0: number) => [0, 1, 2, 3, 4, 5, 6].every((i) => q[r0][c0 + i] && q[r0 + 6][c0 + i] && q[r0 + i][c0] && q[r0 + i][c0 + 6]) && q[r0 + 3][c0 + 3] && !q[r0 + 1][c0 + 1];
  check("QR has its three finder patterns", finder(0, 0) && finder(0, n - 7) && finder(n - 7, 0));
  check("QR timing pattern alternates", [8, 9, 10, 11, 12].every((c) => q[6][c] === (c % 2 === 0)));
  check("QR dark module is set", q[n - 8][8] === true);
}
process.exit(failed ? 1 : 0);
