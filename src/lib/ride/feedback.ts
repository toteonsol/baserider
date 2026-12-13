/**
 * RIDE FEEDBACK · what the screen says about the ride, from the engine's
 * state. Pure, so every line is tested (verify:engine).
 *
 *   positionView  the position card: holding, in cash, buying, selling
 *   rideEvents    what just happened between two states: a swap started,
 *                 landed, or was refused (each becomes a toast)
 *   rideMood      how the held stock is doing, for the road's glow and tint
 *   coachNext     the first ride's three tips, each at its moment
 *   timeline      the result's plain-order list of buys and sells
 */
import type { Block, Fill, RideState } from "./engine";

/** $ with two decimals, three for amounts under ten cents ("+$0.004"). */
export function money(v: number, signed = false): string {
  const a = Math.abs(v);
  const dp = a > 0 && a < 0.1 ? 3 : 2;
  const body = `$${a.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
  if (!signed) return v < 0 ? `-${body}` : body;
  const zero = Number(a.toFixed(dp)) === 0;
  return zero ? body : `${v > 0 ? "+" : "-"}${body}`;
}

/** "$350.10" */
export const price = (p: number) => `$${p.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: p < 1 ? 4 : 2 })}`;

const pct = (v: number) => `${v > 0 ? "+" : v < 0 ? "-" : ""}${Math.abs(v).toFixed(Math.abs(v) < 1 ? 2 : 1)}%`;

/* ── THE POSITION CARD ─────────────────────────────────────────────────── */
export type PositionKind = "holding" | "cash" | "buying" | "selling" | "will-buy" | "will-sell";

export interface PositionView {
  kind: PositionKind;
  /** the big line */
  head: string;
  /** the line under it */
  sub: string | null;
  /** open P/L, while holding */
  pnlUsd: number | null;
  pnlPct: number | null;
}

export function positionView(s: RideState | null, mid: number, o: { ticker: string; clipUsd: number; cashLeft: number | null; now?: number }): PositionView {
  const t = o.ticker;
  const budget = o.cashLeft != null ? `${money(o.cashLeft)} budget left` : null;
  if (!s || s.status === "idle") return { kind: "cash", head: "In cash", sub: budget, pnlUsd: null, pnlPct: null };
  if (s.pending === "buy") return { kind: "buying", head: `Buying ${money(o.clipUsd)} ${t}...`, sub: "Sending on Base, no popup", pnlUsd: null, pnlPct: null };
  const holding = s.size > 0 && s.entryPx > 0;
  const pnlUsd = holding && mid > 0 ? s.size * (mid - s.entryPx) : null;
  const pnlPct = holding && mid > 0 ? ((mid - s.entryPx) / s.entryPx) * 100 : null;
  if (s.pending === "sell") return { kind: "selling", head: `Selling your ${t}...`, sub: "Sending on Base, no popup", pnlUsd, pnlPct };
  const now = o.now ?? Date.now();
  const wait = Math.max(0, Math.ceil((s.nextOrderAt - now) / 1000));
  if (holding) {
    const head = `Holding ${money(s.cost)} ${t} since ${price(s.entryPx)}`;
    const move = mid > 0 && pnlUsd != null && pnlPct != null ? `now ${price(mid)} · ${money(pnlUsd, true)} (${pct(pnlPct)})` : null;
    if (s.status === "riding" && s.target === 0 && !s.lastBlock)
      return { kind: "will-sell", head, sub: wait > 0 ? `Selling in ${wait}s (one trade every few seconds)` : "Selling now", pnlUsd, pnlPct };
    return { kind: "holding", head, sub: move, pnlUsd, pnlPct };
  }
  if (s.status === "riding" && s.target === 1 && !s.lastBlock)
    return { kind: "will-buy", head: "In cash", sub: wait > 0 ? `Buying in ${wait}s (one trade every few seconds)` : "Buying now", pnlUsd: null, pnlPct: null };
  return { kind: "cash", head: "In cash", sub: budget, pnlUsd: null, pnlPct: null };
}

/** A sell's P/L after costs: its price P/L less its own fee and the fee of the buy it closed. */
export function sellNet(fills: Fill[], i: number): number {
  const f = fills[i];
  let buyFee = 0;
  for (let k = i - 1; k >= 0; k--)
    if (fills[k].action !== "close") {
      buyFee = fills[k].fee;
      break;
    }
  return (f.pnl ?? 0) - f.fee - buyFee;
}

/* ── WHAT JUST HAPPENED ────────────────────────────────────────────────── */
export type RideEvent =
  | { kind: "pending"; side: "buy" | "sell" }
  | { kind: "bought"; usd: number; px: number; tx?: string }
  | { kind: "sold"; usd: number; pnl: number; reason?: Fill["reason"]; tx?: string }
  | { kind: "blocked"; block: Block; holding: boolean };

/** The events between two snapshots of the same ride, in the order they happened. */
export function rideEvents(prev: RideState | null, next: RideState): RideEvent[] {
  const out: RideEvent[] = [];
  const seen = prev?.fills.length ?? 0;
  next.fills.forEach((f, i) => {
    if (i < seen) return;
    if (f.action === "close") out.push({ kind: "sold", usd: f.notional, pnl: sellNet(next.fills, i), reason: f.reason, tx: f.txid });
    else out.push({ kind: "bought", usd: f.notional, px: f.px, tx: f.txid });
  });
  if (next.pending && next.pending !== prev?.pending) out.push({ kind: "pending", side: next.pending });
  if (next.lastBlock && next.lastBlock.at !== prev?.lastBlock?.at) out.push({ kind: "blocked", block: next.lastBlock, holding: next.size > 0 });
  return out;
}

/** The toast line for a landed trade. */
export function tradeLine(e: RideEvent, ticker: string): string {
  if (e.kind === "bought") return `Bought ${money(e.usd)} ${ticker}`;
  if (e.kind === "sold") {
    const lead = e.reason === "take" ? "Take profit: sold" : e.reason === "stop" ? "Stopped out: sold" : e.reason === "loss-limit" ? "Max loss: sold" : "Sold";
    const zero = Math.abs(e.pnl) < 0.0005;
    return `${lead} for ${money(e.usd)} (${zero ? "even" : money(e.pnl, true)})`;
  }
  if (e.kind === "pending") return e.side === "buy" ? `Buying ${ticker}...` : `Selling ${ticker}...`;
  return e.block.title;
}

/* ── THE ROAD'S MOOD ───────────────────────────────────────────────────── */
export interface Mood {
  /** how the held stock is doing since the buy */
  tone: "up" | "down" | "flat";
  /** 0..1 · how far toward take profit (up) or the stop (down) */
  strength: number;
  /** 0..1 · how close the stop is (1 = at the stop) */
  stopNear: number;
}

export function rideMood(s: RideState | null, mid: number, takePct: number, stopPct: number): Mood {
  if (!s || !(s.size > 0) || !(s.entryPx > 0) || !(mid > 0)) return { tone: "flat", strength: 0, stopNear: 0 };
  const move = ((mid - s.entryPx) / s.entryPx) * 100;
  const upScale = takePct > 0 ? takePct : Math.max(stopPct, 1);
  if (Math.abs(move) < 0.02) return { tone: "flat", strength: 0, stopNear: 0 };
  if (move > 0) return { tone: "up", strength: Math.min(1, move / upScale), stopNear: 0 };
  const near = Math.min(1, -move / stopPct);
  return { tone: "down", strength: near, stopNear: near };
}

/* ── THE FIRST RIDE'S COACH ────────────────────────────────────────────── */
export const COACH_TIPS = [
  { text: "Move right to buy", dir: "right" as const },
  { text: "Stay right to keep holding", dir: "right" as const },
  { text: "Move left to sell", dir: "left" as const },
];

export interface CoachMem {
  /** the tip on screen or next: 0, 1, 2; 3 = done */
  step: number;
  /** when the current position was first seen held (ms) */
  heldSince: number;
}
export const freshCoach = (): CoachMem => ({ step: 0, heldSince: 0 });

/** Which tip to show now. Each tip waits for its moment and clears when the rider does it. */
export function coachNext(mem: CoachMem, s: RideState | null, now: number, ticker: string): { tip: { text: string; dir: "left" | "right" } | null; mem: CoachMem } {
  const m = { ...mem };
  if (!s || s.status !== "riding" || m.step >= 3) return { tip: null, mem: m };
  const holding = s.size > 0;
  if (holding && !m.heldSince) m.heldSince = now;
  if (!holding) m.heldSince = 0;
  // step 0: in cash, waiting for the first move right
  if (m.step === 0) {
    if (s.target === 1 || holding) m.step = 1;
    else return { tip: { text: `${COACH_TIPS[0].text} ${ticker}`, dir: "right" }, mem: m };
  }
  // step 1: once the first buy lands, hold a few seconds
  if (m.step === 1) {
    if (!holding) return { tip: null, mem: m };
    if (now - m.heldSince < 5000) return { tip: { text: COACH_TIPS[1].text, dir: "right" }, mem: m };
    m.step = 2;
  }
  // step 2: show how to get out; done once the rider moves left or the ride sells
  if (m.step === 2) {
    if (!holding || s.target === 0) {
      m.step = 3;
      return { tip: null, mem: m };
    }
    return { tip: { text: COACH_TIPS[2].text, dir: "left" }, mem: m };
  }
  return { tip: null, mem: m };
}

/* ── THE RESULT'S TIMELINE ─────────────────────────────────────────────── */
export interface TimelineRow {
  /** "0:42" into the ride */
  at: string;
  side: "buy" | "sell";
  /** "Bought $2.00 TSLA at $350.10" */
  text: string;
  /** "Take profit", "You moved to cash" */
  why: string;
  pnl: number | null;
  tx?: string;
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function fillWhy(f: Fill): string {
  if (f.action !== "close") return f.reason === "passenger" ? "Passenger moved to hold" : "You moved to hold";
  switch (f.reason) {
    case "take":
      return "Take profit";
    case "stop":
      return "Stop";
    case "loss-limit":
      return "Max loss";
    case "end":
      return "You chose Sell after the ride";
    case "passenger":
      return "Passenger moved to cash";
    default:
      return "You moved to cash";
  }
}

export function timeline(fills: Fill[], startedAt: number, ticker: string): TimelineRow[] {
  return fills.map((f, i) => {
    const sell = f.action === "close";
    return {
      at: clock(f.at - startedAt),
      side: sell ? "sell" : "buy",
      text: sell ? `Sold ${ticker} for ${money(f.notional)} at ${price(f.px)}` : `Bought ${money(f.notional)} ${ticker} at ${price(f.px)}`,
      why: fillWhy(f),
      pnl: sell ? sellNet(fills, i) : null,
      tx: f.txid,
    };
  });
}

/** Why the ride ended, in words. */
export function endLine(reason: string, lastFill?: Fill): string {
  if (lastFill?.action === "close" && lastFill.reason === "take" && reason === "rider") return "You ended the ride after a take profit";
  switch (reason) {
    case "rider":
      return "You ended the ride";
    case "end":
      return "The ride timer ran out";
    case "loss-limit":
      return "Max loss reached, so the ride ended";
    case "left":
      return "You left the ride screen";
    default:
      return "The ride ended";
  }
}
