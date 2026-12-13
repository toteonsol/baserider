/**
 * Revert checks: a ride account batch that reverts on chain is read from the
 * EntryPoint's own logs, decoded, and said plainly; never "the swap
 * confirmed but its amounts could not be read". Plus the gas plan that fixes
 * the real failure.
 *
 * Fixture: tx 0xfb23360b…44ce on Base (block 69715477), a $2 TSLAc buy from
 * the ride account 0x40344e7a…1828 that reverted with "IG": Aerodrome
 * Slipstream's DynamicSwapFeeHook needs gasleft() > 250,000 after the swap.
 *   npm run verify:revert
 */
import { encodeErrorResult, encodeAbiParameters, parseAbi, type Hex } from "viem";
import { decodeRevert, explainRevert, revertMessage, userOpOutcome, NOTHING_MOVED } from "../src/lib/base/revert";
import { batchGasPlan, intrinsicGas, parseGas, prefundWei, sumGas, POOL_RESERVE_GAS } from "../src/lib/base/gas";
import { whyNot, revertBits } from "../src/lib/ride/why";

let failed = 0;
const check = (name: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${name}`);
  if (!cond) failed++;
};

const SUB = "0x40344e7a39bcd1f434e18ab3206cfb5aedbd1828";
const TX = "0xfb23360b77c514346b5f86b9d9cb59b7e251b0c3c38e07ba5794d87207d344ce";
const OP_HASH = "0xd60b1ee3d089c84da213464bb24af487a26bda0aaa3d31e64e4066a2ea3bcd13";
const EP = "0x5ff137d4b0fdcd49dca30c7cf57e578a026d2789";
const pad = (a: string) => `0x000000000000000000000000${a.slice(2)}` as Hex;

/* the receipt's four EntryPoint logs, exactly as Base returned them */
const LOGS = [
  { address: EP, topics: ["0x2da466a7b24304f47e87fa2e1e5a81b9831ce54fec19055ce277ca2f39ba42c4", pad(SUB)], data: "0x00000000000000000000000000000000000000000000000000000a0021e2c720" }, // Deposited
  { address: EP, topics: ["0xbb47ee3e183a558b1a2ff0874b079f3fc5478b7454eacf2bfc5af2ff5878f972"], data: "0x" }, // BeforeExecution
  {
    address: EP,
    topics: ["0x1c4fada7374c0a9ee8841fc38afe82932dc0f8e69012e927f061a8bae611a201", OP_HASH, pad(SUB)], // UserOperationRevertReason
    data: "0x000000000000000000000000000000000000000000000000000000000000000b0000000000000000000000000000000000000000000000000000000000000040000000000000000000000000000000000000000000000000000000000000006408c379a000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000002494700000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
  },
  {
    address: EP,
    topics: ["0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f", OP_HASH, pad(SUB), pad("0x0000000000000000000000000000000000000000")], // UserOperationEvent
    data: "0x000000000000000000000000000000000000000000000000000000000000000b000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000508f774bc6000000000000000000000000000000000000000000000000000000000000cfef7",
  },
] as { address: Hex; topics: [Hex, ...Hex[]]; data: Hex }[];

/* ── reading the real failed batch ── */
{
  const out = userOpOutcome(LOGS, SUB);
  check("the real tx: our op is found by sender", !!out && out.userOpHash === OP_HASH);
  check("the real tx: success is false although the bundle tx succeeded", out?.success === false);
  check('the real tx: the reason decodes to Error("IG")', out?.reason?.kind === "string" && out.reason.text === "IG");
  check("the real tx: the fee it cost is read (5,536,069,500,000 wei)", out?.actualGasCost === BigInt("5536069500000"));
  check("sender match ignores case", userOpOutcome(LOGS, SUB.toUpperCase().replace("0X", "0x"))?.success === false);
  check("picked by userOpHash when given", userOpOutcome(LOGS, SUB, OP_HASH)?.userOpHash === OP_HASH);
  check("another sender's op is not ours", userOpOutcome(LOGS, "0x1111111111111111111111111111111111111111") === null);
  check("a plain receipt (no EntryPoint logs) is not an op", userOpOutcome([{ address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"], data: "0x" }], SUB) === null);
  // a successful op: same event with success = true and no RevertReason log
  const okData = (LOGS[3].data.slice(0, 2 + 64) + "0".repeat(63) + "1" + LOGS[3].data.slice(2 + 128)) as Hex;
  const ok = userOpOutcome([{ ...LOGS[3], data: okData }], SUB);
  check("a successful op reads as success with no reason", ok?.success === true && ok.reason === null);
  // a failed op with no RevertReason log (out of gas, or revert with no data)
  const bare = userOpOutcome([LOGS[3]], SUB);
  check("a failed op with no reason log decodes as empty", bare?.success === false && bare.reason?.kind === "empty");
}

/* ── decoding ── */
{
  const err = (abi: string, name: string, args: unknown[] = []) => encodeErrorResult({ abi: parseAbi([abi]), errorName: name, args } as never);
  check('Error("IG")', decodeRevert("0x08c379a0" + encodeAbiParameters([{ type: "string" }], ["IG"]).slice(2) as Hex).text === "IG");
  check("Panic 0x11", decodeRevert(("0x4e487b71" + encodeAbiParameters([{ type: "uint256" }], [BigInt(17)]).slice(2)) as Hex).text === "Panic 0x11");
  const ex = decodeRevert(err("error ExceededSpendPermission(uint256 value, uint256 allowance)", "ExceededSpendPermission", [BigInt(2_000_000), BigInt(1_000_000)]));
  check("SpendPermissionManager ExceededSpendPermission with its numbers", ex.kind === "custom" && ex.text === "ExceededSpendPermission(2000000, 1000000)");
  const end = decodeRevert(err("error AfterSpendPermissionEnd(uint48 currentTimestamp, uint48 end)", "AfterSpendPermissionEnd", [1765600000, 1765599000]));
  check("SpendPermissionManager AfterSpendPermissionEnd", end.text.startsWith("AfterSpendPermissionEnd("));
  const slip = decodeRevert(err("error CumulativeSlippageTooHigh(uint256 minAmount, uint256 receivedAmount)", "CumulativeSlippageTooHigh", [BigInt(100), BigInt(99)]));
  check("LI.FI CumulativeSlippageTooHigh", slip.text === "CumulativeSlippageTooHigh(100, 99)");
  check("an unknown selector keeps the selector", decodeRevert("0xdeadbeef00000000").text === "0xdeadbeef" && decodeRevert("0xdeadbeef").kind === "unknown");
  check("empty and junk are 'no reason given'", decodeRevert("0x").kind === "empty" && decodeRevert(null).kind === "empty" && decodeRevert("nope" as Hex).kind === "empty");

  /* ── plain words ── */
  const ig = explainRevert({ kind: "string", text: "IG", raw: "0x" });
  check('"IG" is the gas reserve, said plainly', ig.cause === "gas" && /ran short of gas/.test(ig.line) && ig.line.endsWith(NOTHING_MOVED));
  check("slippage is a price move", explainRevert(slip).cause === "price");
  check('"Too little received" is a price move', explainRevert({ kind: "string", text: "Too little received", raw: "0x" }).cause === "price");
  check("over the permission is the budget", explainRevert(ex).cause === "budget");
  check("an ended permission is the approval", explainRevert(end).cause === "approval");
  check("USDC's balance error is balance", explainRevert({ kind: "string", text: "ERC20: transfer amount exceeds balance", raw: "0x" }).cause === "balance");
  check("a blacklisted or paused token is the token's rules", explainRevert({ kind: "string", text: "Blacklistable: account is blacklisted", raw: "0x" }).cause === "token");
  check("an unknown reason still says nothing moved", explainRevert({ kind: "unknown", text: "0xdeadbeef", raw: "0xdeadbeef" }).line.endsWith(NOTHING_MOVED));
  check("no reason at all is not called a gas problem for sure", explainRevert({ kind: "empty", text: "no reason given", raw: "0x" }).cause === "other");
}

/* ── what the rider sees ── */
{
  const out = userOpOutcome(LOGS, SUB)!;
  const msg = revertMessage(out.reason!, explainRevert(out.reason!), TX);
  const executorLine = `Buy did not go through: ${msg}`.split("\n")[0].slice(0, 400); // baseExecutor's short()
  const w = whyNot(executorLine);
  check("the real failure reads 'Trade ran short of gas'", w.code === "gas" && w.title === "Trade ran short of gas");
  check("the line is the plain sentence, not the raw bytes", /ran short of gas/.test(w.line) && !/0x/.test(w.line) && !/on-chain reason/.test(w.line));
  check('the raw reason "IG" is carried, shown small', w.raw === "IG");
  check("the tx hash survives the executor's line and is carried", w.tx === TX);
  check("never 'amounts could not be read'", !/could not be read/.test(executorLine + w.line + w.title));
  check("revertBits reads both", revertBits(msg).raw === "IG" && revertBits(msg).tx === TX);

  // caught before sending: same reason, nothing sent, no fee
  const pre = revertMessage(out.reason!, { ...explainRevert(out.reason!), line: explainRevert(out.reason!).line.replace(NOTHING_MOVED, "Nothing was sent.") }, null, "This swap would fail on chain right now");
  const wp = whyNot(`Buy did not go through: ${pre}`);
  check("caught before sending: gas title, 'Nothing was sent', no fee claimed", wp.code === "gas" && /Nothing was sent\./.test(wp.line) && !/network fee/.test(wp.line) && wp.raw === "IG" && !wp.tx);

  const budget = revertMessage(decodeRevert(encodeErrorResult({ abi: parseAbi(["error ExceededSpendPermission(uint256 value, uint256 allowance)"]), errorName: "ExceededSpendPermission", args: [BigInt(2), BigInt(1)] })), explainRevert({ kind: "custom", text: "ExceededSpendPermission(2, 1)", raw: "0x" }), TX);
  const wb = whyNot(`Buy did not go through: ${budget}`);
  check("an on-chain budget refusal reads as the budget, raw kept with its numbers", wb.code === "budget" && wb.raw === "ExceededSpendPermission 2, 1");
  const wo = whyNot(`Sell did not go through: ${revertMessage({ kind: "unknown", text: "0xdeadbeef", raw: "0xdeadbeef" }, explainRevert({ kind: "unknown", text: "0xdeadbeef", raw: "0xdeadbeef" }), TX)}`);
  check("an unknown on-chain reason is 'Trade failed on chain' with the selector small", wo.code === "reverted" && wo.raw === "0xdeadbeef" && wo.tx === TX);
  check("old messages still sort as before", whyNot("Buy did not go through: Ride budget used up: $0.50 left, under the $1 floor.").code === "budget" && whyNot("Not enough ETH for network fees in your ride account. Nothing was sent.").code === "eth");
}

/* ── the gas plan that fixes it ── */
{
  // gas each call used when the real batch is simulated at block 69715476:
  // approveWithSignature, spend, approve, LI.FI swap
  const used = [BigInt(96_793), BigInt(126_773), BigInt(55_437), BigInt(535_003)];
  const plan = batchGasPlan(used, 3, null);
  const total = sumGas(plan);
  // eth_call as the EntryPoint at block 69715476: 945,080 -> "IG"; 954,611 and up pass
  check("the bundler's 945,080 would fail; the plan clears the measured 954,611 floor with room", total > BigInt(954_611) + BigInt(300_000));
  check("the swap call alone holds the pool reserve on top of its own use", plan[3] >= used[3] + POOL_RESERVE_GAS);
  check("every call gets at least its simulated use", plan.every((g, i) => g > used[i]));
  check("LI.FI's own gasLimit wins when larger (0x12f9fa = 1,243,642)", batchGasPlan(used, 3, parseGas("0x12f9fa"))[3] === BigInt(1_243_642));
  check("a silly router limit is capped", batchGasPlan(used, 3, BigInt(50_000_000))[3] === BigInt(2_500_000));
  check("parseGas reads hex and decimal, refuses junk", parseGas("1243642") === BigInt(1_243_642) && parseGas("junk") === null && parseGas(undefined) === null && parseGas("0") === null);
  check("a sell batch with no swap index still gets limits", batchGasPlan([BigInt(40_000)], -1)[0] === BigInt(82_000));
  // prefund at the failed op's max fee (9,196,000 wei/gas): about 0.000019 ETH, well under the 0.0002 ETH top-up
  const pf = prefundWei(total, BigInt(9_196_000));
  check("prefund at the real fee is under the gas top-up", pf > BigInt(0) && pf < BigInt("200000000000000"));
  check("intrinsic gas counts zero and non-zero bytes", intrinsicGas("0x00ff") === BigInt(21_000 + 4 + 16) && intrinsicGas("0x") === BigInt(21_000));
}

console.log(failed ? `\n${failed} check(s) failed` : "\nall revert checks pass");
process.exit(failed ? 1 : 0);
