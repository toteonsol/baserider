"use client";
/**
 * useCup · the Weekly Stock Cup as one hook: the week and its countdown, your
 * Cup points (overall and per stock), the board, your rank, your crew and the
 * crew board. Every screen that shows a Cup number reads it from here, so no
 * two screens can disagree.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Stock } from "@/lib/base/config";
import { personalBests, rankOf, rankRows, gapToNext, weekTotals, type BoardRow, type WeekTotals } from "./board";
import { crewSum, buildCrewCardUrl, type Member } from "./crew";
import { msToReset, weekId } from "./week";
import { CUP_EVENT, CUP_SHARED, me, readCupData, type CupData, type MyCrew, type SeenCrew } from "./store";

export type BoardKey = "all" | Stock;

export interface CrewView {
  crew: MyCrew;
  total: number;
  /** you first, then crewmates by points */
  members: (Member & { you?: boolean })[];
}

export interface Cup {
  ready: boolean;
  shared: boolean;
  wk: string;
  me: { id: string; name: string };
  week: WeekTotals;
  bests: Partial<Record<Stock, number>>;
  board: (key: BoardKey) => BoardRow[];
  rank: (key: BoardKey) => number | null;
  gap: (key: BoardKey) => { name: string; pts: number } | null;
  crew: CrewView | null;
  crewBoard: { code: string; name: string; total: number; mine: boolean; asOfCard: boolean }[];
  invite: CupData["invite"];
  crewCardUrl: () => string | null;
}

/** Re-reads on any Cup change, ride save, focus or a minute tick. */
export function useCup(): Cup {
  const [data, setData] = useState<CupData | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const read = () => {
      setData(readCupData());
      setNow(Date.now());
    };
    read();
    const t = setInterval(read, 60_000);
    window.addEventListener(CUP_EVENT, read);
    window.addEventListener("focus", read);
    window.addEventListener("rtn-ride-saved", read);
    return () => {
      clearInterval(t);
      window.removeEventListener(CUP_EVENT, read);
      window.removeEventListener("focus", read);
      window.removeEventListener("rtn-ride-saved", read);
    };
  }, []);

  const view = useMemo(() => {
    const d = data ?? { rides: [], bonuses: [], crew: null, seen: [] as SeenCrew[], invite: null };
    const wk = weekId(now);
    const self = data ? me() : { id: "", name: "" };
    const week = weekTotals(d.rides, d.bonuses, now);
    const bests = personalBests(d.rides);
    const selfMember: Member = { id: self.id, name: self.name, pts: week.total, perStock: week.perStock, wk, at: now };
    const mates = (d.crew?.members ?? []).filter((m) => m.id !== self.id && m.wk === wk);
    const crew: CrewView | null = d.crew
      ? {
          crew: d.crew,
          total: crewSum([selfMember, ...mates], wk),
          members: [{ ...selfMember, you: true }, ...[...mates].sort((a, b) => b.pts - a.pts)],
        }
      : null;
    const rowsFor = (key: BoardKey): BoardRow[] =>
      rankRows([
        { id: self.id, name: self.name, pts: key === "all" ? week.total : week.perStock[key] ?? 0, you: true, source: "you" as const },
        ...mates.map((m) => ({ id: m.id, name: m.name, pts: key === "all" ? m.pts : m.perStock[key] ?? 0, source: "card" as const })),
      ]);
    const crewBoard = [
      ...(crew ? [{ code: crew.crew.code, name: crew.crew.name, total: crew.total, mine: true, asOfCard: false }] : []),
      ...d.seen.filter((s) => s.wk === wk && s.code !== crew?.crew.code).map((s) => ({ code: s.code, name: s.name, total: s.total, mine: false, asOfCard: true })),
    ].sort((a, b) => b.total - a.total);
    return { wk, self, week, bests, crew, rowsFor, crewBoard, selfMember, d };
  }, [data, now]);

  const crewCardUrl = useCallback(() => {
    const c = view.crew;
    if (!c || typeof location === "undefined") return null;
    return buildCrewCardUrl(location.origin, { code: c.crew.code, name: c.crew.name, total: c.total, member: view.selfMember });
  }, [view]);

  return {
    ready: !!data,
    shared: CUP_SHARED,
    wk: view.wk,
    me: view.self,
    week: view.week,
    bests: view.bests,
    board: view.rowsFor,
    rank: (k) => rankOf(view.rowsFor(k), view.self.id),
    gap: (k) => gapToNext(view.rowsFor(k), view.self.id),
    crew: view.crew,
    crewBoard: view.crewBoard,
    invite: view.d.invite,
    crewCardUrl,
  };
}

/** The live countdown to Monday 00:00 UTC, ticking each second. */
export function useResetCountdown(): number | null {
  const [ms, setMs] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setMs(msToReset(Date.now()));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  return ms;
}

