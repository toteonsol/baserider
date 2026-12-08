/**
 * The live ride's onchain trail: every swap the engine sends during a ride.
 */
let txids: string[] = [];

export function pushRideTx(hash?: string) {
  if (hash && !txids.includes(hash)) txids.push(hash);
}

export function peekRideTxids(): readonly string[] {
  return txids;
}

/** Hand the trail to the ride submit and start a fresh one. */
export function takeRideTxids(): string[] {
  const out = txids;
  txids = [];
  return out;
}

let address: string | null = null;
/** The wallet the live ride trades from (the board's identity). */
export function setRideAddress(a: string | null) {
  address = a;
}
export function getRideAddress(): string | null {
  return address;
}
