/**
 * THE RAILS, SURFACED · take profit and stop as levels you can see.
 *
 * The engine (src/lib/ride/engine.ts) owns the rail logic and is not changed:
 * a held position sells once it moves takePct in your favour or stopPct
 * against you, measured from the entry price. This file only turns those
 * numbers into what the ride shows: the two levels in dollars, how far the
 * price is from each, where each gate stands on the road, the plain-words
 * labels, and one short learning line at a time. Pure functions only.
 */

export interface RailLevels {
  entry: number;
  /** null when take profit is off (takePct 0) */
  take: number | null;
  stop: number;
}

export function railLevels(entry: number, takePct: number, stopPct: number): RailLevels | null {
  if (!(entry > 0)) return null;
  return {
    entry,
    take: takePct > 0 ? entry * (1 + takePct / 100) : null,
    stop: entry * (1 - stopPct / 100),
  };
}

/** % the price must still rise to reach take profit (0 once reached). */
export const pctToTake = (mid: number, take: number | null): number | null =>
  take == null || !(mid > 0) ? null : Math.max(0, ((take - mid) / mid) * 100);

/** % the price must still fall to reach the stop (0 once reached). */
export const pctToStop = (mid: number, stop: number): number | null => (!(mid > 0) ? null : Math.max(0, ((mid - stop) / mid) * 100));

/** P/L of the open position: $ (size × move) and % from entry. */
export function openPnl(entry: number, mid: number, size: number): { usd: number; pct: number } | null {
  if (!(entry > 0) || !(mid > 0) || !size) return null;
  return { usd: size * (mid - entry), pct: ((mid - entry) / entry) * 100 };
}

/* ── GATES ON THE ROAD ──────────────────────────────────────────────────────
   Each gate stands ahead of the car at a distance proportional to how far the
   price still is from its level. Both gates share one scale (the wider of the
   two rails), so at entry the nearer level is the nearer gate. A level that is
   reached puts its gate right at the car's nose. */
export const GATE_NEAR = 10; // world units ahead when the level is reached
export const GATE_SPAN = 80; // world units across the wider rail (close enough to read the sign)

export function gateZ(pctAway: number, takePct: number, stopPct: number): number {
  const scale = Math.max(takePct, stopPct, 0.1);
  const frac = Math.min(1.4, Math.max(0, pctAway / scale));
  return -(GATE_NEAR + frac * GATE_SPAN);
}

/** "$412.30" · two decimals, more under a dollar. */
export const fmtPx = (p: number): string => `$${p.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: p < 1 ? 4 : 2 })}`;

const pct = (x: number) => `${Number(x.toFixed(2))}%`;

export const takeLabel = (take: number) => `Take profit ${fmtPx(take)}`;
export const stopLabel = (stop: number) => `Stop ${fmtPx(stop)}`;

/** The setup sentence, said before the ride. */
export function setupLine(ticker: string, takePct: number, stopPct: number): string {
  if (takePct > 0) return `Sell automatically if ${ticker} rises ${pct(takePct)} or falls ${pct(stopPct)} from your buy price.`;
  return `Sell automatically if ${ticker} falls ${pct(stopPct)} from your buy price. Take profit is off.`;
}

/* ── LEARNING MOMENTS ───────────────────────────────────────────────────────
   One short line at a time, tied to the real numbers of this ride. Facts
   only: never advice, never a prediction. */
export interface LearnSnap {
  ticker: string;
  /** the open position's entry, 0 when flat */
  entry: number;
  size: number;
  mid: number;
  takePct: number;
  stopPct: number;
  /** pool flow in [-1, 1] · buys vs sells over 5 min */
  flow: number;
  /** count of confirmed fills so far */
  fills: number;
  /** the newest fill, for "bought at" and "sold by the stop" lines */
  lastFill: { action: "buy" | "sell"; px: number; reason?: string } | null;
}

export interface LearnMem {
  fills: number;
  /** highest share of the take-profit distance already said, in quarters */
  upSaid: number;
  stopSaid: boolean;
  /** the position moved off entry far enough to make "back to entry" worth saying */
  away: boolean;
  entry: number;
}

export const freshLearn = (): LearnMem => ({ fills: 0, upSaid: 0, stopSaid: false, away: false, entry: 0 });

export const PAST_MOVE_NOTE = "A past move says nothing about the next one.";

export function nextLearnLine(mem: LearnMem, s: LearnSnap): { line: string | null; mem: LearnMem } {
  const m = { ...mem };
  // a new fill always speaks first
  if (s.fills > m.fills && s.lastFill) {
    m.fills = s.fills;
    const f = s.lastFill;
    if (f.action === "buy") {
      const lv = railLevels(f.px, s.takePct, s.stopPct);
      Object.assign(m, { upSaid: 0, stopSaid: false, away: false, entry: f.px });
      return {
        line: lv
          ? `You bought ${s.ticker} at ${fmtPx(f.px)}. ${lv.take != null ? `Take profit ${fmtPx(lv.take)}, stop ${fmtPx(lv.stop)}.` : `Stop ${fmtPx(lv.stop)}.`}`
          : `You bought ${s.ticker} at ${fmtPx(f.px)}.`,
        mem: m,
      };
    }
    m.entry = 0;
    if (f.reason === "take") return { line: `Take profit sold at ${fmtPx(f.px)}. ${PAST_MOVE_NOTE}`, mem: m };
    if (f.reason === "stop") return { line: `Your stop sold at ${fmtPx(f.px)}. ${PAST_MOVE_NOTE}`, mem: m };
    return { line: `You sold ${s.ticker} at ${fmtPx(f.px)}.`, mem: m };
  }
  if (!(s.entry > 0) || !s.size || !(s.mid > 0)) return { line: null, mem: m };
  const move = ((s.mid - s.entry) / s.entry) * 100;
  // up: say it at each quarter of the way to take profit, from half way
  if (s.takePct > 0 && move > 0) {
    const q = Math.floor((move / s.takePct) * 4);
    if (q >= 2 && q > m.upSaid && move < s.takePct) {
      m.upSaid = q;
      m.away = true;
      return { line: `You're up ${pct(move)}. Your take profit is at ${pct(s.takePct)}.`, mem: m };
    }
  }
  // near the stop, said once per position
  const toStop = s.stopPct + move; // % still to fall
  if (!m.stopSaid && move < 0 && toStop <= Math.max(0.5, s.stopPct * 0.35)) {
    m.stopSaid = true;
    m.away = true;
    const who = s.flow <= -0.3 ? `${s.ticker} sellers lead the pool. ` : s.flow >= 0.3 ? `${s.ticker} buyers lead the pool. ` : "";
    return { line: `${who}Your stop is ${pct(Math.max(0, toStop))} away.`, mem: m };
  }
  if (Math.abs(move) >= Math.max(0.15, s.stopPct * 0.2)) m.away = true;
  else if (m.away && Math.abs(move) < 0.03) {
    m.away = false;
    m.upSaid = 0;
    return { line: "Price came back to your entry.", mem: m };
  }
  return { line: null, mem: m };
}

/* ── WHY IT CLOSED ──────────────────────────────────────────────────────────
   The fill reasons and end reasons of the engine, in plain words. */
export function closeReason(fillReason: string | undefined, endReason?: string): string {
  if (fillReason === "take") return "Take profit";
  if (fillReason === "stop") return "Stop";
  if (fillReason === "loss-limit" || endReason === "loss-limit") return "Max loss";
  if (fillReason === "end") return endReason === "rider" ? "You ended the ride" : endReason === "left" ? "You left the ride" : "Timer";
  if (fillReason === "player" || fillReason === "passenger") return fillReason === "passenger" ? "Passenger" : "You";
  return "Open";
}

export interface RoundTrip {
  entry: number;
  exit: number | null;
  reason: string;
  /** price result of the close, before gas */
  pnl: number | null;
  pct: number | null;
  buyTx?: string;
  sellTx?: string;
}

/** Pair each buy with the sell that closed it. */
export function roundTrips(
  fills: { action: "open-long" | "open-short" | "close"; px: number; pnl?: number; reason?: string; txid?: string }[],
  endReason?: string,
): RoundTrip[] {
  const out: RoundTrip[] = [];
  let open: RoundTrip | null = null;
  for (const f of fills) {
    if (f.action !== "close") {
      open = { entry: f.px, exit: null, reason: "Open", pnl: null, pct: null, buyTx: f.txid };
      out.push(open);
    } else if (open) {
      open.exit = f.px;
      open.pnl = f.pnl ?? null;
      open.pct = open.entry > 0 ? ((f.px - open.entry) / open.entry) * 100 : null;
      open.reason = closeReason(f.reason, endReason);
      open.sellTx = f.txid;
      open = null;
    }
  }
  return out;
}
