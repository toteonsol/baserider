/**
 * WHY A RIDE ACCOUNT BATCH FAILED ON CHAIN · pure, tested in verify:revert.
 *
 * The ride account is a smart account (ERC-4337). Its batch goes on chain
 * inside a bundler's handleOps transaction, and that transaction succeeds
 * even when the batch inside it reverts. So "the transaction confirmed" says
 * nothing about the trade. What does:
 *
 *   UserOperationEvent        success true or false, for our sender
 *   UserOperationRevertReason the revert bytes when success is false
 *
 * userOpOutcome reads both from a receipt's logs, decodeRevert turns the
 * bytes into text (Error(string), Panic, or a known custom error), and
 * explainRevert maps that text to one plain sentence for the rider. The raw
 * reason always travels with it, shown small.
 *
 * The case that started this file (tx 0xfb23…44ce, Base): a $2 TSLAc buy
 * reverted with "IG". That is Aerodrome Slipstream's DynamicSwapFeeHook
 * (0xc0ed888a…e434), afterSwap: `require(gasleft() > recordCallGasLimit, 'IG')`
 * with recordCallGasLimit = 250,000. The hook needs 250k gas left in reserve
 * at that depth; the bundler sized the batch on gas used (945,080 for ~623k
 * used) and the hook saw 249,617. Re-run at the block before: 945,080 fails
 * with "IG", 954,611 passes. See gas.ts for the fix.
 */
import { decodeErrorResult, parseAbi, parseEventLogs, type Hex, type Log } from "viem";

export const ENTRY_POINT_V06 = "0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789" as const;
export const ENTRY_POINT_V07 = "0x0000000071727De22E5E9d8BAf0edAc6f37da032" as const;

const ENTRY_POINT_EVENTS = parseAbi([
  "event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)",
  "event UserOperationRevertReason(bytes32 indexed userOpHash, address indexed sender, uint256 nonce, bytes revertReason)",
]);

/** Custom errors this app's batches can hit: Coinbase SpendPermissionManager, the LI.FI diamond, OpenZeppelin ERC-20, the Coinbase smart wallet. */
const KNOWN_ERRORS = parseAbi([
  // SpendPermissionManager 0xf85210B2…67Ad (verified on Sourcify)
  "error AfterSpendPermissionEnd(uint48 currentTimestamp, uint48 end)",
  "error BeforeSpendPermissionStart(uint48 currentTimestamp, uint48 start)",
  "error ExceededSpendPermission(uint256 value, uint256 allowance)",
  "error InvalidSender(address sender, address expected)",
  "error InvalidSignature()",
  "error InvalidStartEnd(uint48 start, uint48 end)",
  "error MismatchedAccounts(address firstAccount, address secondAccount)",
  "error SafeERC20FailedOperation(address token)",
  "error UnauthorizedSpendPermission()",
  "error ZeroAllowance()",
  "error ZeroPeriod()",
  "error ZeroSpender()",
  "error ZeroToken()",
  "error ZeroValue()",
  // LI.FI diamond facets
  "error CumulativeSlippageTooHigh(uint256 minAmount, uint256 receivedAmount)",
  "error ContractCallNotAllowed()",
  "error InvalidReceiver()",
  "error NativeAssetTransferFailed()",
  // OpenZeppelin v5 ERC-20
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)",
  // Coinbase smart wallet
  "error Unauthorized()",
]);

export interface DecodedRevert {
  kind: "string" | "panic" | "custom" | "empty" | "unknown";
  /** "IG", "Panic 0x11", "ExceededSpendPermission(2000000, 1000000)", "0x1234abcd" */
  text: string;
  /** the bytes as they came */
  raw: Hex;
}

export function decodeRevert(data: Hex | null | undefined): DecodedRevert {
  const raw = (data && /^0x[0-9a-fA-F]*$/.test(data) ? data : "0x") as Hex;
  if (raw === "0x") return { kind: "empty", text: "no reason given", raw };
  try {
    // viem adds Error(string) and Panic(uint256) to any abi it decodes with
    const d = decodeErrorResult({ abi: KNOWN_ERRORS, data: raw }) as unknown as { errorName: string; args?: readonly unknown[] };
    if (d.errorName === "Error") return { kind: "string", text: String(d.args?.[0] ?? ""), raw };
    if (d.errorName === "Panic") return { kind: "panic", text: `Panic 0x${Number(d.args?.[0] ?? 0).toString(16)}`, raw };
    const args = (d.args ?? []).map((a) => String(a)).join(", ");
    return { kind: "custom", text: `${d.errorName}(${args})`, raw };
  } catch {
    return { kind: "unknown", text: raw.length > 10 ? raw.slice(0, 10) : raw, raw };
  }
}

export interface UserOpOutcome {
  userOpHash: Hex;
  success: boolean;
  /** wei the account paid for the operation */
  actualGasCost: bigint;
  /** set when success is false */
  reason: DecodedRevert | null;
}

/**
 * The outcome of `sender`'s user operation in a bundle transaction's logs.
 * Null when the receipt holds no operation from `sender` (a plain transaction).
 * With several from the same sender, `userOpHash` picks one; else the last.
 */
export function userOpOutcome(logs: Pick<Log, "address" | "topics" | "data">[], sender: string, userOpHash?: string | null): UserOpOutcome | null {
  const eps = new Set([ENTRY_POINT_V06.toLowerCase(), ENTRY_POINT_V07.toLowerCase()]);
  const mine = logs.filter((l) => eps.has(l.address.toLowerCase())) as Log[];
  let parsed;
  try {
    parsed = parseEventLogs({ abi: ENTRY_POINT_EVENTS, logs: mine, strict: false });
  } catch {
    return null;
  }
  const s = sender.toLowerCase();
  const events = parsed.filter((e) => e.eventName === "UserOperationEvent" && String(e.args.sender ?? "").toLowerCase() === s);
  if (!events.length) return null;
  const want = userOpHash && /^0x[0-9a-fA-F]{64}$/.test(userOpHash) ? userOpHash.toLowerCase() : null;
  const ev = (want && events.find((e) => String(e.args.userOpHash).toLowerCase() === want)) || events[events.length - 1];
  if (ev.eventName !== "UserOperationEvent") return null;
  const hash = ev.args.userOpHash as Hex;
  const success = !!ev.args.success;
  let reason: DecodedRevert | null = null;
  if (!success) {
    const rr = parsed.find((e) => e.eventName === "UserOperationRevertReason" && String(e.args.userOpHash).toLowerCase() === String(hash).toLowerCase());
    // no RevertReason log: the call ran out of gas or reverted with no data
    reason = decodeRevert(rr && rr.eventName === "UserOperationRevertReason" ? (rr.args.revertReason as Hex) : "0x");
  }
  return { userOpHash: hash, success, actualGasCost: (ev.args.actualGasCost as bigint) ?? BigInt(0), reason };
}

export type RevertCause = "gas" | "price" | "budget" | "approval" | "balance" | "token" | "other";

export interface RevertExplained {
  cause: RevertCause;
  /** one plain sentence for the rider */
  line: string;
}

/** Every explained line ends with this when the batch went on chain; a pre-send refusal swaps it for "Nothing was sent." */
export const NOTHING_MOVED = "The trade undid itself: no money moved, only the network fee was spent.";

/** One plain sentence for a decoded revert. The raw reason is shown next to it, small. */
export function explainRevert(d: DecodedRevert): RevertExplained {
  const t = d.text;
  // Aerodrome Slipstream DynamicSwapFeeHook: require(gasleft() > recordCallGasLimit, 'IG')
  if ((d.kind === "string" && t === "IG") || /out of gas|insufficient gas/i.test(t))
    return { cause: "gas", line: `The trade ran short of gas: a pool on its route holds gas in reserve and the batch set too little aside. ${NOTHING_MOVED}` };
  if (/^CumulativeSlippageTooHigh|too little received|too much requested|price slippage|^SPL$|^AS$|^LOK$/i.test(t))
    return { cause: "price", line: `The price moved past the slippage limit before the trade landed. ${NOTHING_MOVED}` };
  if (/^ExceededSpendPermission|^ZeroAllowance/.test(t)) return { cause: "budget", line: `This buy was over what the ride's budget approval still allows. ${NOTHING_MOVED}` };
  if (/^(AfterSpendPermissionEnd|BeforeSpendPermissionStart|UnauthorizedSpendPermission|InvalidSignature|InvalidSender|MismatchedAccounts|InvalidStartEnd)/.test(t))
    return { cause: "approval", line: `The ride's budget approval was not usable for this trade (ended, revoked, or not yet valid). ${NOTHING_MOVED}` };
  if (/exceeds balance|ERC20InsufficientBalance|^STF$|^TF$|transfer amount exceeds|insufficient balance/i.test(t))
    return { cause: "balance", line: `The ride account did not hold enough of the token at that moment. ${NOTHING_MOVED}` };
  if (/exceeds allowance|ERC20InsufficientAllowance/i.test(t)) return { cause: "balance", line: `The token approval was smaller than the trade. ${NOTHING_MOVED}` };
  if (t === "Unauthorized()") return { cause: "other", line: `The ride account did not accept this browser's key. Sign in with Base again. ${NOTHING_MOVED}` };
  if (/blacklist|paused|restricted|not allowed|policy|sanction|compliance|unauthorized/i.test(t))
    return { cause: "token", line: `The token's own rules refused this transfer (paused, restricted, or a blocked address). ${NOTHING_MOVED}` };
  if (d.kind === "empty") return { cause: "other", line: `Base refused it inside the trade and gave no reason (often a batch that ran out of gas). ${NOTHING_MOVED}` };
  return { cause: "other", line: `Base refused it inside the trade. ${NOTHING_MOVED}` };
}

/** The error a ride account batch throws when it reverted on chain. */
export class OnchainRevert extends Error {
  constructor(
    readonly reason: DecodedRevert,
    readonly explained: RevertExplained,
    readonly tx: Hex | null,
  ) {
    super(revertMessage(reason, explained, tx));
    this.name = "OnchainRevert";
  }
}

/**
 * One line, in a fixed shape that why.ts reads back:
 *   "Reverted on chain: <plain line> (on-chain reason: IG) tx 0x…"
 */
export function revertMessage(d: DecodedRevert, e: RevertExplained, tx: string | null, lead = "Reverted on chain"): string {
  return `${lead}: ${e.line} (on-chain reason: ${d.text.replace(/[()\n]/g, " ").trim().slice(0, 80) || "none"})${tx ? ` tx ${tx}` : ""}`;
}
