/**
 * BOARD MATH · weekly totals from the ride log, ranks, and the gap to the
 * rider ahead. Pure functions only.
 */
import { STOCK_NAMES, isStock, type Stock } from "@/lib/base/config";
import { cupPointsFor } from "./points";
import { inWeek } from "./week";

export interface LoggedRide {
  ts: number;
  live: boolean;
  points: number;
  asset?: string | null;
  real: { fills: number };
}

export interface CupBonus {
  ts: number;
  stock: Stock;
  pts: number;
}

export interface WeekTotals {
  total: number;
  perStock: Partial<Record<Stock, number>>;
  rides: number;
  /** the best single ride this week, per stock */
  best: Partial<Record<Stock, number>>;
}

export function weekTotals(rides: LoggedRide[], bonuses: CupBonus[], now: number): WeekTotals {
  const out: WeekTotals = { total: 0, perStock: {}, rides: 0, best: {} };
  for (const r of rides) {
    if (!inWeek(r.ts, now)) continue;
    const pts = cupPointsFor({ live: r.live, points: r.points, fills: r.real.fills });
    if (pts <= 0) continue;
    out.rides += 1;
    out.total += pts;
    const s = r.asset && isStock(r.asset) ? r.asset : null;
    if (s) {
      out.perStock[s] = (out.perStock[s] ?? 0) + pts;
      out.best[s] = Math.max(out.best[s] ?? 0, pts);
    }
  }
  for (const b of bonuses) {
    if (!inWeek(b.ts, now)) continue;
    out.total += b.pts;
    out.perStock[b.stock] = (out.perStock[b.stock] ?? 0) + b.pts;
  }
  return out;
}

/** Best Cup points in one ride, per stock, over all time. */
export function personalBests(rides: LoggedRide[]): Partial<Record<Stock, number>> {
  const out: Partial<Record<Stock, number>> = {};
  for (const r of rides) {
    const s = r.asset && isStock(r.asset) ? r.asset : null;
    if (!s) continue;
    const pts = cupPointsFor({ live: r.live, points: r.points, fills: r.real.fills });
    if (pts > (out[s] ?? 0)) out[s] = pts;
  }
  return out;
}

export interface BoardRow {
  id: string;
  name: string;
  pts: number;
  you?: boolean;
  /** where the number came from, for the honest label: the shared board, your device, or a crew card */
  source: "you" | "card" | "board";
  /** the rider's wallet, on the shared board (links to BaseScan) */
  wallet?: string;
  /** verified trades this week, on the shared board */
  trades?: number;
}

/** Highest first; ties keep the rider who got there first (stable), you last among equals. */
export function rankRows(rows: BoardRow[]): BoardRow[] {
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => b.r.pts - a.r.pts || Number(!!a.r.you) - Number(!!b.r.you) || a.i - b.i)
    .map((x) => x.r);
}

/** 1-based rank of `id` in ranked rows, or null. */
export function rankOf(ranked: BoardRow[], id: string): number | null {
  const i = ranked.findIndex((r) => r.id === id);
  return i < 0 ? null : i + 1;
}

/** Your rank if your points became `pts` (the in-ride "if you finish now"). */
export function rankWith(rows: BoardRow[], id: string, pts: number): number | null {
  return rankOf(rankRows(rows.map((r) => (r.id === id ? { ...r, pts } : r))), id);
}

/** Points to pass the rider directly ahead, or null when you lead or are absent. */
export function gapToNext(ranked: BoardRow[], id: string): { name: string; pts: number } | null {
  const i = ranked.findIndex((r) => r.id === id);
  if (i <= 0) return null;
  const ahead = ranked[i - 1];
  return { name: ahead.name, pts: ahead.pts - ranked[i].pts + 1 };
}

export const STOCKS_ORDER = STOCK_NAMES;
