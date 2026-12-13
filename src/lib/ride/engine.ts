/**
 * Ride engine: turns the side of the road the rider holds into a spot
 * position. Two meanings only:
 *
 *   HOLD (+1)  the right side: the ride holds one buy of the stock
 *   CASH  (0)  the left side: the ride holds no stock (spot has no short)
 *
 * The player (or Passenger) only sets a TARGET. The engine moves toward it one
 * swap at a time: moving into HOLD buys one buy-size, staying keeps holding,
 * moving to CASH sells everything this ride holds. One buy per entry, so the
 * entry price, the take-profit and the stop always belong to one clear trade.
 *
 * Real sells happen for five reasons only: the rider's choice of side
 * ("player" / "passenger"), take profit ("take"), the stop ("stop"), max loss
 * ("loss-limit"), and the rider's Sell after the ride ("end", sellHeld).
 * The timer and Exit end the ride WITHOUT selling: a ride that still holds
 * stock ends with heldAtEnd, and the rider chooses Keep holding or Sell.
 * Nothing else trades. A crash in the game is counted (crash()) and costs Cup
 * points, never a trade.
 *
 * Live, the ride account sends each swap with no popup inside the ride's
 * budget. A buy that fails leaves the ride in cash and says why; a sell that
 * fails keeps holding, says why, and is not retried by the rails until the
 * rider acts again. The ride's end sends whatever is left home to the rider.
 *
 * Executors are swappable: PaperExecutor fills at the live price for the
 * localhost QA ride, BaseExecutor swaps on Base.
 */
import { whyNot, type WhyCode } from "./why";

export type Band = -1 | 0 | 1;

export type FillReason = "player" | "passenger" | "stop" | "take" | "end" | "loss-limit";

export interface Fill {
  at: number;
  action: "open-long" | "open-short" | "close";
  px: number;
  size: number;
  /** USDC spent (buy) or received (sell), in dollars */
  notional: number;
  fee: number;
  /** realised P&L of a close, before fees */
  pnl?: number;
  reason?: FillReason;
  txid?: string;
  block?: number;
}

export interface ExecResult {
  ok: boolean;
  px?: number;
  size?: number;
  fee?: number;
  /** USDC actually spent or received, when the venue reports it */
  usd?: number;
  /** venue-reported net P&L of a close (price P&L − fees). When present it
   *  replaces the engine's own price arithmetic for that close. */
  netPnl?: number;
  txid?: string;
  block?: number;
  error?: string;
}

export interface Executor {
  readonly kind: "paper" | "base";
  open(side: 1 | -1, usd: number, mid: number): Promise<ExecResult>;
  close(mid: number): Promise<ExecResult>;
  /** dollars the ride can still spend on buys (budget left plus cash a sell
   *  brought back), or null when unknown */
  cash?(): number | null;
}

export interface Rails {
  clipUsd: number;
  stopPct: number;
  /** close a position once it has moved this far in your favour · 0 = off */
  takePct: number;
  lossLimitUsd: number;
  durationSec: number;
  throttleMs: number;
}

export const DEFAULT_RAILS: Rails = {
  clipUsd: 2,
  stopPct: 2,
  takePct: 0,
  lossLimitUsd: 2,
  durationSec: 180,
  throttleMs: 4000,
};

/** Hard ceilings the UI cannot exceed, whatever the sliders say. */
export const RAIL_LIMITS = { clipUsdMax: 50, lossLimitMax: 25, durationMax: 900 };

/** A trade the ride wanted and did not get, in plain words. */
export interface Block {
  code: WhyCode;
  title: string;
  line: string;
  /** the contract's own reason, shown small */
  raw?: string;
  /** the transaction, when the trade went on chain and reverted */
  tx?: string;
  side: "buy" | "sell";
  at: number;
}

export interface RideState {
  status: "idle" | "riding" | "ended";
  /** what the rider asked for: 1 HOLD, 0 CASH */
  target: Band;
  /** what the ride really holds: 1 HOLD, 0 CASH */
  band: Band;
  busy: boolean;
  /** the swap in flight */
  pending: "buy" | "sell" | null;
  entryPx: number;
  /** when the open position was bought (ms) */
  entryAt: number;
  /** USDC the open position cost */
  cost: number;
  size: number; // signed base size
  realized: number;
  fees: number;
  volume: number;
  fills: Fill[];
  /** stops hit */
  wipeouts: number;
  takes: number;
  /** red cars hit: they cost Cup points and combo, never a trade */
  crashes: number;
  peak: number;
  maxDrawdown: number;
  startedAt: number;
  endedAt: number;
  endReason: string;
  /** the earliest time the next swap may go (swaps are spaced by the throttle) */
  nextOrderAt: number;
  /** dollars the ride can still spend on buys, when the executor knows */
  cashLeft: number | null;
  lastError: string;
  lastBlock: Block | null;
  /** the ride ended still holding stock: the rider chooses Keep holding or Sell (nothing sells by itself, except max loss) */
  heldAtEnd: boolean;
}

export const freshState = (): RideState => ({
  status: "idle",
  target: 0,
  band: 0,
  busy: false,
  pending: null,
  entryPx: 0,
  entryAt: 0,
  cost: 0,
  size: 0,
  realized: 0,
  fees: 0,
  volume: 0,
  fills: [],
  wipeouts: 0,
  takes: 0,
  crashes: 0,
  peak: 0,
  maxDrawdown: 0,
  startedAt: 0,
  endedAt: 0,
  endReason: "",
  nextOrderAt: 0,
  cashLeft: null,
  lastError: "",
  lastBlock: null,
  heldAtEnd: false,
});

export const unrealized = (s: RideState, mid: number) => (s.size && mid ? s.size * (mid - s.entryPx) : 0);
export const netPnl = (s: RideState, mid: number) => s.realized + unrealized(s, mid) - s.fees;

export class RideEngine {
  state: RideState = freshState();
  private lastOrderAt = 0;
  private ending: Promise<void> | null = null;
  /** when a swap was last declined or refused, so the autopilot can back off */
  declinedAt = 0;
  /** a declined sell silences the rails' prompts until the rider acts */
  private sellDeclined = false;
  private listeners = new Set<(s: RideState) => void>();

  constructor(
    readonly exec: Executor,
    public rails: Rails,
  ) {
    this.rails = clampRails(rails);
  }

  /** Retune the rails mid-ride (stop, take-profit, max loss); still clamped. */
  setRails(r: Partial<Rails>) {
    this.rails = clampRails({ ...this.rails, ...r });
    this.emit();
  }

  subscribe(fn: (s: RideState) => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private emit() {
    // listeners get a copy; the engine keeps mutating its own object, which
    // in-flight orders hold a reference to
    const snap = { ...this.state, fills: [...this.state.fills] };
    for (const l of this.listeners) l(snap);
  }

  start() {
    this.state = { ...freshState(), status: "riding", startedAt: Date.now(), cashLeft: this.exec.cash?.() ?? null };
    this.lastOrderAt = 0;
    this.ending = null;
    this.sellDeclined = false;
    this.declinedAt = 0;
    this.emit();
  }

  /** The rider chose a side: anything above zero is HOLD, the rest is CASH. */
  setTarget(b: Band) {
    if (this.state.status !== "riding" || this.ending) return;
    const t: Band = b > 0 ? 1 : 0;
    this.sellDeclined = false;
    if (t !== this.state.target) {
      // a new choice: the last refusal is old news
      this.state.lastBlock = null;
      this.state.lastError = "";
    }
    this.state.target = t;
    this.emit();
  }

  /** A crash in the game. Counted for Cup points; it never trades. */
  crash() {
    if (this.state.status !== "riding") return;
    this.state.crashes += 1;
    this.emit();
  }

  /** Call on every price tick. Runs the rails, then moves one step toward target. */
  async tick(mid: number, who: "player" | "passenger" = "player") {
    const s = this.state;
    if (s.status !== "riding" || this.ending || !mid) return;

    // rails that end the ride
    const net = netPnl(s, mid);
    s.peak = Math.max(s.peak, net);
    s.maxDrawdown = Math.max(s.maxDrawdown, s.peak - net);
    if (net <= -this.rails.lossLimitUsd && !s.busy) return this.end(mid, "loss-limit");
    if (Date.now() - s.startedAt >= this.rails.durationSec * 1000) return this.end(mid, "end");

    if (s.busy) return;

    // the stop and take profit, measured from the entry price
    if (s.size && s.entryPx && !this.sellDeclined) {
      const move = ((mid - s.entryPx) / s.entryPx) * 100 * Math.sign(s.size);
      if (move <= -this.rails.stopPct) {
        s.wipeouts += 1;
        s.target = 0;
        await this.closeNow(mid, "stop");
        return;
      }
      if (this.rails.takePct > 0 && move >= this.rails.takePct) {
        s.takes += 1;
        s.target = 0;
        await this.closeNow(mid, "take");
        return;
      }
    }

    if (s.target === s.band) return;
    if (Date.now() - this.lastOrderAt < this.rails.throttleMs) return;

    if (s.band !== 0) await this.closeNow(mid, who);
    else await this.openNow(1, mid, who);
  }

  private block(side: "buy" | "sell", error: string) {
    const w = whyNot(error);
    this.state.lastError = error;
    this.state.lastBlock = { ...w, side, at: Date.now() };
  }

  private async openNow(side: 1 | -1, mid: number, reason: FillReason) {
    const s = this.state;
    s.busy = true;
    s.pending = "buy";
    this.lastOrderAt = Date.now();
    s.nextOrderAt = this.lastOrderAt + this.rails.throttleMs;
    s.lastBlock = null;
    this.emit();
    const r = await this.exec.open(side, this.rails.clipUsd, mid).catch((e) => ({ ok: false, error: String(e) }) as ExecResult);
    s.busy = false;
    s.pending = null;
    if (r.ok && r.size) {
      const px = r.px || mid;
      const notional = r.usd ?? r.size * px;
      s.size = side * r.size;
      s.entryPx = px;
      s.entryAt = Date.now();
      s.cost = notional;
      s.band = side;
      s.fees += r.fee ?? 0;
      s.volume += notional;
      s.fills.push({ at: Date.now(), action: side > 0 ? "open-long" : "open-short", px, size: r.size, notional, fee: r.fee ?? 0, reason, txid: r.txid, block: r.block });
      s.lastError = "";
      s.lastBlock = null;
    } else {
      // a refused buy leaves the ride in cash, honestly: the rider moves out
      // and back in to try again, so a failing venue is never hammered
      s.target = 0;
      this.block("buy", r.error ?? "order refused");
      this.declinedAt = Date.now();
    }
    s.cashLeft = this.exec.cash?.() ?? s.cashLeft;
    this.emit();
  }

  private async closeNow(mid: number, reason: FillReason) {
    const s = this.state;
    if (!s.size) {
      s.band = 0;
      return;
    }
    s.busy = true;
    s.pending = "sell";
    this.lastOrderAt = Date.now();
    s.nextOrderAt = this.lastOrderAt + this.rails.throttleMs;
    s.lastBlock = null;
    this.emit();
    const r = await this.exec.close(mid).catch((e) => ({ ok: false, error: String(e) }) as ExecResult);
    s.busy = false;
    s.pending = null;
    if (r.ok) {
      const px = r.px || mid;
      const size = Math.abs(s.size);
      const notional = r.usd ?? size * px;
      const pnl = r.netPnl ?? s.size * (px - s.entryPx);
      s.realized += pnl;
      s.fees += r.fee ?? 0;
      s.volume += notional;
      s.fills.push({ at: Date.now(), action: "close", px, size, notional, fee: r.fee ?? 0, pnl, reason, txid: r.txid, block: r.block });
      s.size = 0;
      s.entryPx = 0;
      s.entryAt = 0;
      s.cost = 0;
      s.band = 0;
      s.lastError = "";
      s.lastBlock = null;
    } else {
      this.block("sell", r.error ?? "sell refused");
      this.sellDeclined = true;
      this.declinedAt = Date.now();
      s.target = s.band;
    }
    s.cashLeft = this.exec.cash?.() ?? s.cashLeft;
    this.emit();
  }

  /** End the ride. Only max loss sells; otherwise a held position waits for the rider's choice. Safe to call more than once. */
  end(mid: number, reason = "end"): Promise<void> {
    if (this.state.status === "ended") return Promise.resolve();
    return (this.ending ??= this.finish(mid, reason));
  }

  private async finish(mid: number, reason: string) {
    const s = this.state;
    s.endReason = reason;
    // wait out an in-flight swap
    await Promise.resolve();
    while (s.busy) await new Promise((r) => setTimeout(r, 250));
    if (s.size && reason === "loss-limit") {
      s.target = 0;
      await this.closeNow(mid, "loss-limit");
    }
    s.target = s.band;
    s.heldAtEnd = s.size !== 0;
    s.status = "ended";
    s.endedAt = Date.now();
    this.emit();
  }

  /** After the ride: the rider chose Sell. Sells what the ride holds; false when nothing was sold. */
  async sellHeld(mid: number): Promise<boolean> {
    const s = this.state;
    if (s.status !== "ended" || !s.size || s.busy) return false;
    await this.closeNow(mid, "end");
    s.heldAtEnd = s.size !== 0;
    this.emit();
    return s.size === 0;
  }

  /** After the ride: the rider chose Keep holding. */
  keepHeld() {
    if (this.state.status !== "ended") return;
    this.state.heldAtEnd = false;
    this.emit();
  }
}

export function clampRails(r: Rails): Rails {
  return {
    clipUsd: Math.min(Math.max(r.clipUsd, 1), RAIL_LIMITS.clipUsdMax),
    stopPct: Math.min(Math.max(r.stopPct, 1), 10),
    takePct: Math.min(Math.max(r.takePct ?? 0, 0), 10),
    lossLimitUsd: Math.min(Math.max(r.lossLimitUsd, 0.5), RAIL_LIMITS.lossLimitMax),
    durationSec: Math.min(Math.max(r.durationSec, 30), RAIL_LIMITS.durationMax),
    throttleMs: Math.max(r.throttleMs, 800),
  };
}

/**
 * Paper executor for the localhost QA ride: fills at the live pool price with
 * an assumed swap cost; no money moves. With a budget it keeps the same books
 * as a live ride (a buy spends from what is left, a sell puts its USDC back),
 * so "budget used up" shows exactly as it would live.
 */
export class PaperExecutor implements Executor {
  readonly kind = "paper" as const;
  private pos = 0;
  private cashUsd: number | null;
  constructor(
    private takerBps = 30,
    budgetUsd: number | null = null,
    private floorUsd = 1,
  ) {
    this.cashUsd = budgetUsd;
  }
  cash() {
    return this.cashUsd;
  }
  async open(side: 1 | -1, usd: number, mid: number): Promise<ExecResult> {
    if (this.pos) return { ok: false, error: "This ride already holds stock." };
    let spend = usd;
    if (this.cashUsd != null) {
      spend = Math.min(usd, this.cashUsd);
      if (spend < this.floorUsd) return { ok: false, error: `Ride budget used up: $${this.cashUsd.toFixed(2)} left, under the $${this.floorUsd} floor.` };
      this.cashUsd -= spend;
    }
    // the fee comes out of what is bought, as on a real swap
    const fee = (spend * this.takerBps) / 1e4;
    const size = (spend - fee) / mid;
    this.pos = side * size;
    return { ok: true, px: mid, size, usd: spend, fee };
  }
  async close(mid: number): Promise<ExecResult> {
    const size = Math.abs(this.pos);
    this.pos = 0;
    const gross = size * mid;
    const fee = (gross * this.takerBps) / 1e4;
    const usd = gross - fee;
    if (this.cashUsd != null) this.cashUsd += usd;
    return { ok: true, px: mid, size, usd, fee };
  }
}
