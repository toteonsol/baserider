/**
 * Passenger: reads the same price the player sees and suggests holding or not
 * holding. Spot only, so it never goes short. Live, each swap still waits for
 * your wallet.
 *
 * Signal = 0.7 x trend (fast vs slow average of the sampled price) +
 * 0.3 x flow (the pool's five-minute buys against sells), both in [-1, 1].
 */
import type { Band } from "./engine";

export interface PassengerParams {
  enter: number;
  exit: number;
  minHoldMs: number;
}

export const DEFAULT_PASSENGER: PassengerParams = { enter: 0.45, exit: 0.12, minHoldMs: 20000 };

function ema(xs: number[], n: number): number {
  if (!xs.length) return 0;
  const k = 2 / (n + 1);
  let e = xs[0];
  for (let i = 1; i < xs.length; i++) e += (xs[i] - e) * k;
  return e;
}

export function readSignal(series: number[], flow = 0) {
  const tail = series.slice(-120);
  const mid = tail[tail.length - 1] || 0;
  let trend = 0;
  if (mid && tail.length >= 30) {
    const bps = ((ema(tail, 10) - ema(tail, 60)) / mid) * 1e4;
    trend = Math.tanh(bps / 4);
  }
  const signal = Math.max(-1, Math.min(1, 0.7 * trend + 0.3 * flow));
  return { trend, flow, signal };
}

export class Passenger {
  private heldSince = 0;
  private current: Band = 0;

  constructor(private p: PassengerParams = DEFAULT_PASSENGER) {}

  /** Decide the band for this tick. `band` is where the engine actually is. */
  decide(signal: number, band: Band, now = Date.now()): Band {
    if (band !== this.current) {
      this.current = band;
      this.heldSince = now;
    }
    const held = now - this.heldSince;
    if (band !== 1) return signal >= this.p.enter ? 1 : 0;
    if (held < this.p.minHoldMs) return band;
    return signal < this.p.exit ? 0 : band;
  }
}
