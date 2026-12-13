/**
 * Ride engine: turns the lane the rider holds into a spot position.
 *
 *   RIGHT (+1) = BUY   hold a capped amount of the stock
 *   CENTRE (0) = FLAT  hold no stock from this ride
 *   LEFT  (-1) = SELL  same position as flat; spot has no short
 *
 * The player (or Passenger) only sets a TARGET. The engine moves toward it one
 * swap at a time behind the rails: size cap, a minimum gap between swaps, a
 * stop, a take-profit, a max loss and a timer. Live, the ride account sends
 * each swap with no popup inside the ride's budget. A buy that fails leaves
 * the car flat; a sell that fails is not retried by the rails until the rider
 * acts again, and the ride's end sends whatever is left home to the rider.
 *
 * Executors are swappable: PaperExecutor fills at the live price for practice,
 * BaseExecutor swaps on Base.
 */

export type Band = -1 | 0 | 1;

export interface Fill {
  at: number;
  action: "open-long" | "open-short" | "close";
  px: number;
  size: number;
  notional: number;
  fee: number;
  /** realised P&L of a close, before fees */
  pnl?: number;
  reason?: "player" | "passenger" | "stop" | "take" | "end" | "loss-limit";
  txid?: string;
  block?: number;
}

export interface ExecResult {
  ok: boolean;
  px?: number;
  size?: number;
  fee?: number;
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

export interface RideState {
  status: "idle" | "riding" | "ended";
  target: Band;
  band: Band;
  busy: boolean;
  entryPx: number;
  size: number; // signed base size
  realized: number;
  fees: number;
  volume: number;
  fills: Fill[];
  wipeouts: number;
  takes: number;
  peak: number;
  maxDrawdown: number;
  startedAt: number;
  endedAt: number;
  endReason: string;
  lastError: string;
}

export const freshState = (): RideState => ({
  status: "idle",
  target: 0,
  band: 0,
  busy: false,
  entryPx: 0,
  size: 0,
  realized: 0,
  fees: 0,
  volume: 0,
  fills: [],
  wipeouts: 0,
  takes: 0,
  peak: 0,
  maxDrawdown: 0,
  startedAt: 0,
  endedAt: 0,
  endReason: "",
  lastError: "",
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
    this.state = { ...freshState(), status: "riding", startedAt: Date.now() };
    this.lastOrderAt = 0;
    this.ending = null;
    this.sellDeclined = false;
    this.declinedAt = 0;
    this.emit();
  }

  setTarget(b: Band) {
    if (this.state.status !== "riding" || this.ending) return;
    // spot: left means sell, which is the same as holding nothing
    this.sellDeclined = false;
    this.state.target = b > 0 ? 1 : 0;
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

    // the stop: a position that moved stopPct against entry is a wipeout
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
    else await this.openNow(s.target as 1 | -1, mid, who);
  }

  private async openNow(side: 1 | -1, mid: number, reason: Fill["reason"]) {
    const s = this.state;
    s.busy = true;
    this.lastOrderAt = Date.now();
    this.emit();
    const r = await this.exec.open(side, this.rails.clipUsd, mid).catch((e) => ({ ok: false, error: String(e) }) as ExecResult);
    s.busy = false;
    if (r.ok && r.size) {
      const px = r.px || mid;
      s.size = side * r.size;
      s.entryPx = px;
      s.band = side;
      s.fees += r.fee ?? 0;
      s.volume += r.size * px;
      s.fills.push({
        at: Date.now(),
        action: side > 0 ? "open-long" : "open-short",
        px,
        size: r.size,
        notional: r.size * px,
        fee: r.fee ?? 0,
        reason,
        txid: r.txid,
        block: r.block,
      });
      s.lastError = "";
    } else {
      // a refused open drops the target back to flat so we don't hammer the venue
      s.target = 0;
      s.lastError = r.error ?? "order refused";
      this.declinedAt = Date.now();
    }
    this.emit();
  }

  private async closeNow(mid: number, reason: Fill["reason"]) {
    const s = this.state;
    if (!s.size) {
      s.band = 0;
      return;
    }
    s.busy = true;
    this.lastOrderAt = Date.now();
    this.emit();
    const r = await this.exec.close(mid).catch((e) => ({ ok: false, error: String(e) }) as ExecResult);
    s.busy = false;
    if (r.ok) {
      const px = r.px || mid;
      const size = Math.abs(s.size);
      const pnl = r.netPnl ?? s.size * (px - s.entryPx);
      s.realized += pnl;
      s.fees += r.fee ?? 0;
      s.volume += size * px;
      s.fills.push({
        at: Date.now(),
        action: "close",
        px,
        size,
        notional: size * px,
        fee: r.fee ?? 0,
        pnl,
        reason,
        txid: r.txid,
        block: r.block,
      });
      s.size = 0;
      s.entryPx = 0;
      s.band = 0;
      s.lastError = "";
    } else {
      s.lastError = r.error ?? "sell refused";
      this.sellDeclined = true;
      this.declinedAt = Date.now();
      s.target = s.band;
    }
    this.emit();
  }

  /** End the ride and ask to sell. Safe to call more than once; asks once. */
  end(mid: number, reason = "end"): Promise<void> {
    if (this.state.status === "ended") return Promise.resolve();
    return (this.ending ??= this.finish(mid, reason));
  }

  private async finish(mid: number, reason: string) {
    const s = this.state;
    s.target = 0;
    s.endReason = reason;
    // wait out an in-flight swap, then sell
    await Promise.resolve();
    while (s.busy) await new Promise((r) => setTimeout(r, 250));
    if (s.size) await this.closeNow(mid, reason === "loss-limit" ? "loss-limit" : "end");
    s.status = "ended";
    s.endedAt = Date.now();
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

/** Practice executor: fills at the live pool price with an assumed swap cost; no money moves. */
export class PaperExecutor implements Executor {
  readonly kind = "paper" as const;
  private pos = 0;
  constructor(private takerBps = 30) {}
  async open(side: 1 | -1, usd: number, mid: number): Promise<ExecResult> {
    const size = usd / mid;
    this.pos = side * size;
    return { ok: true, px: mid, size, fee: (usd * this.takerBps) / 1e4 };
  }
  async close(mid: number): Promise<ExecResult> {
    const size = Math.abs(this.pos);
    this.pos = 0;
    return { ok: true, px: mid, size, fee: (size * mid * this.takerBps) / 1e4 };
  }
}
