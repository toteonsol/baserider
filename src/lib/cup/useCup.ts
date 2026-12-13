"use client";
/**
 * useCup · the Weekly Stock Cup as one hook: the week and its countdown, your
 * Cup points (overall and per stock), the board, your rank, your crew and the
 * crew board. Every screen that shows a Cup number reads it from here, so no
 * two screens can disagree.
 *
 * With a shared board (store.ts CUP_SHARED) the numbers are the game server's:
 * every rider's verified trades this week. If the server cannot be reached the
 * hook falls back to this device's board and says so (`mode: "local"`).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Stock } from "@/lib/base/config";
import { personalBests, rankOf, rankRows, gapToNext, weekTotals, type BoardRow, type WeekTotals } from "./board";
import { crewSum, buildCrewCardUrl, type Member } from "./crew";
import { msToReset, weekId } from "./week";
import { CUP_EVENT, CUP_SHARED, me, ownerWallet, readCupData, refreshShared, type CupData, type MyCrew, type SeenCrew, type SharedStatus } from "./store";
import { sharedGap, sharedRows, type BoardKeyServer, type PendingRide } from "./shared";

export type BoardKey = "all" | Stock;

export interface CrewView {
  crew: MyCrew;
  total: number;
  /** you first, then crewmates by points */
  members: (Member & { you?: boolean; wallet?: string })[];
}

export interface CrewBoardRow {
  code: string;
  name: string;
  total: number;
  mine: boolean;
  asOfCard: boolean;
  members?: number;
}

/** shared: the game server's board · loading: reading it for the first time · local: this device's board */
export type CupMode = "shared" | "loading" | "local";

export interface Cup {
  ready: boolean;
  /** the numbers on screen are the shared board's */
  shared: boolean;
  mode: CupMode;
  /** the shared board is set up but did not answer: the screens show this device's board */
  unreachable: boolean;
  wk: string;
  me: { id: string; name: string; wallet: string | null };
  week: WeekTotals;
  bests: Partial<Record<Stock, number>>;
  board: (key: BoardKey) => BoardRow[];
  rank: (key: BoardKey) => number | null;
  gap: (key: BoardKey) => { name: string; pts: number } | null;
  crew: CrewView | null;
  /** on the shared board: you have Cup points with this crew this week, so it is yours until Monday */
  crewLock: string | null;
  crewBoard: CrewBoardRow[];
  invite: CupData["invite"];
  crewCardUrl: () => string | null;
  /** this week's live rides not on the shared board yet (they need your signature) */
  pending: PendingRide[];
  refresh: () => void;
}

const serverKey = (k: BoardKey): BoardKeyServer => (k === "all" ? "ALL" : k);

/** Re-reads on any Cup change, ride save, focus or a tick; the shared board refreshes on the same beats. */
export function useCup(): Cup {
  const [data, setData] = useState<CupData | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const read = () => {
      const d = readCupData();
      setData(d);
      setNow(Date.now());
      // a wallet connected or switched: read the board for it now
      if (CUP_SHARED && d.shared.owner !== ownerWallet()) void refreshShared();
    };
    const pull = () => {
      read();
      void refreshShared();
    };
    pull();
    const t = setInterval(pull, 30_000);
    window.addEventListener(CUP_EVENT, read);
    window.addEventListener("focus", pull);
    window.addEventListener("rtn-ride-saved", pull);
    return () => {
      clearInterval(t);
      window.removeEventListener(CUP_EVENT, read);
      window.removeEventListener("focus", pull);
      window.removeEventListener("rtn-ride-saved", pull);
    };
  }, []);

  const view = useMemo(() => {
    const d: CupData = data ?? {
      rides: [],
      bonuses: [],
      crew: null,
      seen: [] as SeenCrew[],
      invite: null,
      shared: { status: (CUP_SHARED ? "loading" : "off") as SharedStatus, boards: null, owner: null, at: 0 },
      pending: [],
    };
    const wk = weekId(now);
    const owner = data ? ownerWallet() : null;
    const local = weekTotals(d.rides, d.bonuses, now);
    const bests = personalBests(d.rides);
    const boards = d.shared.status === "on" && d.shared.owner === owner ? d.shared.boards : null;
    const mode: CupMode = boards ? "shared" : CUP_SHARED && (d.shared.status === "loading" || d.shared.status === "on") ? "loading" : "local";

    if (mode === "shared" && boards) {
      const mine = boards.ALL.me;
      const self = { id: owner ?? me().id, name: me().name, wallet: owner };
      // the shared week: the server's totals; your best ride per stock still comes from your own rides
      const week: WeekTotals = { total: mine?.total ?? 0, perStock: mine?.perStock ?? {}, rides: mine?.rides ?? 0, best: local.best };
      const sc = mine?.crew ?? null;
      const crew: CrewView | null = sc
        ? {
            crew: { code: sc.code, name: sc.name, members: [], joinedAt: 0 },
            total: sc.points,
            members: [...sc.memberList]
              .map((m) => ({ id: m.wallet, name: m.name, pts: m.points, perStock: {}, wk, at: now, wallet: m.wallet, you: m.wallet === owner || undefined }))
              .sort((a, b) => Number(!!b.you) - Number(!!a.you) || b.pts - a.pts),
          }
        : null;
      const crewBoard: CrewBoardRow[] = boards.ALL.crews.map((c) => ({ code: c.code, name: c.name, total: c.points, mine: c.code === sc?.code, asOfCard: false, members: c.members }));
      if (sc && !crewBoard.some((c) => c.mine)) crewBoard.push({ code: sc.code, name: sc.name, total: sc.points, mine: true, asOfCard: false, members: sc.members });
      const rowsFor = (k: BoardKey) => sharedRows(boards[serverKey(k)], owner);
      return {
        mode,
        wk,
        self,
        week,
        bests,
        crew,
        crewLock: mine?.crewLock ?? null,
        crewBoard,
        rowsFor,
        rank: (k: BoardKey) => boards[serverKey(k)].me?.rank ?? null,
        gap: (k: BoardKey) => sharedGap(rowsFor(k)),
        selfMember: { id: me().id, name: self.name, pts: week.total, perStock: week.perStock, wk, at: now } as Member,
        d,
      };
    }

    // this device's board: you, plus crewmates whose crew card you opened
    const base = data ? me() : { id: "", name: "" };
    const self = { ...base, wallet: owner };
    const selfMember: Member = { id: self.id, name: self.name, pts: local.total, perStock: local.perStock, wk, at: now };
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
        { id: self.id, name: self.name, pts: key === "all" ? local.total : local.perStock[key] ?? 0, you: true, source: "you" as const },
        ...mates.map((m) => ({ id: m.id, name: m.name, pts: key === "all" ? m.pts : m.perStock[key] ?? 0, source: "card" as const })),
      ]);
    const crewBoard: CrewBoardRow[] = [
      ...(crew ? [{ code: crew.crew.code, name: crew.crew.name, total: crew.total, mine: true, asOfCard: false }] : []),
      ...d.seen.filter((s) => s.wk === wk && s.code !== crew?.crew.code).map((s) => ({ code: s.code, name: s.name, total: s.total, mine: false, asOfCard: true })),
    ].sort((a, b) => b.total - a.total);
    return {
      mode,
      wk,
      self,
      week: local,
      bests,
      crew,
      crewLock: null,
      crewBoard,
      rowsFor,
      rank: (k: BoardKey) => rankOf(rowsFor(k), self.id),
      gap: (k: BoardKey) => gapToNext(rowsFor(k), self.id),
      selfMember,
      d,
    };
  }, [data, now]);

  const crewCardUrl = useCallback(() => {
    const c = view.crew;
    if (!c || typeof location === "undefined") return null;
    return buildCrewCardUrl(location.origin, { code: c.crew.code, name: c.crew.name, total: c.total, member: view.selfMember });
  }, [view]);

  return {
    ready: !!data,
    shared: view.mode === "shared",
    mode: view.mode,
    unreachable: CUP_SHARED && view.d.shared.status === "unreachable",
    wk: view.wk,
    me: view.self,
    week: view.week,
    bests: view.bests,
    board: view.rowsFor,
    rank: view.rank,
    gap: view.gap,
    crew: view.crew,
    crewLock: view.crewLock,
    crewBoard: view.crewBoard,
    invite: view.d.invite,
    crewCardUrl,
    pending: view.d.pending,
    refresh: () => void refreshShared(true),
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
