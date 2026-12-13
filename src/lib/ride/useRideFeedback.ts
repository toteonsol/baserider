"use client";
/**
 * useRideFeedback · everything the road says about the money, from the
 * engine's state (the words come from feedback.ts, tested in verify:engine).
 *
 *   view     the position card ("Holding $2.00 TSLA since $350.10")
 *   msg      the one message on screen, by priority: a swap in flight, a
 *            refused trade (why, in plain words), a landed trade (with its
 *            BaseScan link), then game moments (a crash, a streak)
 *   moment   a take profit (fanfare and confetti) or a stop (calm, the loss
 *            it capped), held a few seconds
 *   coach    the first ride's three tips, each at its moment, skippable
 *   mood     how the held stock is doing, for the road's glow and tint
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { RideState } from "./engine";
import { coachNext, freshCoach, money, positionView, rideEvents, rideMood, tradeLine, type CoachMem, type Mood, type PositionView } from "./feedback";
import { sfx } from "@/lib/game/sfx";

export type MsgKind = "pending" | "blocked" | "trade" | "game";
export interface RideMsg {
  id: number;
  kind: MsgKind;
  tone: "pending" | "good" | "bad" | "warn" | "info";
  title: string;
  line?: string;
  /** a contract's own revert reason, shown small under the line */
  raw?: string;
  tx?: string;
  until: number;
}
export interface RideMoment {
  kind: "take" | "stop" | "loss-limit";
  title: string;
  line: string;
  tx?: string;
  until: number;
}

const PRIORITY: Record<MsgKind, number> = { pending: 3, blocked: 2, trade: 1, game: 0 };
const HOLD_MS: Record<MsgKind, number> = { pending: 60_000, blocked: 8000, trade: 5000, game: 2600 };
export const COACH_KEY = "br-coach-v2";

export function useRideFeedback(o: {
  state: RideState | null;
  mid: number;
  ticker: string;
  clipUsd: number;
  cashLeft: number | null;
  takePct: number;
  stopPct: number;
  /** passenger and QA rides skip the coach */
  coach: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [msgs, setMsgs] = useState<RideMsg[]>([]);
  const [moment, setMoment] = useState<RideMoment | null>(null);
  const [coachOn, setCoachOn] = useState(false);
  const coachMem = useRef<CoachMem>(freshCoach());
  const prev = useRef<RideState | null>(null);
  const seq = useRef(0);
  const tickerRef = useRef(o.ticker);
  tickerRef.current = o.ticker;

  useEffect(() => {
    try {
      setCoachOn(o.coach && !localStorage.getItem(COACH_KEY));
    } catch {
      setCoachOn(false);
    }
  }, [o.coach]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  const push = useCallback((m: Omit<RideMsg, "id" | "until"> & { holdMs?: number }) => {
    const id = ++seq.current;
    const until = Date.now() + (m.holdMs ?? HOLD_MS[m.kind]);
    setMsgs((cur) => {
      // one message per kind: the newest replaces the last of its kind
      const keep = cur.filter((x) => x.kind !== m.kind && x.until > Date.now());
      return [...keep, { ...m, id, until }];
    });
  }, []);

  /** A game moment (crash, streak): shown only when nothing about money is on screen. */
  const game = useCallback((title: string, line?: string, tone: RideMsg["tone"] = "info") => push({ kind: "game", tone, title, line }), [push]);

  // every engine change becomes at most a few clear messages
  useEffect(() => {
    const s = o.state;
    if (!s) return;
    const t = tickerRef.current;
    for (const e of rideEvents(prev.current, s)) {
      if (e.kind === "pending") push({ kind: "pending", tone: "pending", title: tradeLine(e, t), line: "Sending on Base, no popup" });
      else if (e.kind === "bought") {
        sfx.fill();
        setMsgs((cur) => cur.filter((x) => x.kind !== "pending"));
        push({ kind: "trade", tone: "good", title: tradeLine(e, t), line: `at $${e.px.toFixed(2)}`, tx: e.tx });
      } else if (e.kind === "sold") {
        sfx.fill();
        setMsgs((cur) => cur.filter((x) => x.kind !== "pending"));
        push({ kind: "trade", tone: e.pnl >= 0 ? "good" : "bad", title: tradeLine(e, t), tx: e.tx });
        if (e.reason === "take") {
          sfx.coin();
          sfx.draft();
          setMoment({ kind: "take", title: "Take profit", line: `Sold for ${money(e.usd)}, ${money(e.pnl, true)} on this trade. To buy again, move left, then right.`, tx: e.tx, until: Date.now() + 4200 });
        } else if (e.reason === "stop") {
          setMoment({ kind: "stop", title: "Stopped out", line: `Loss capped at ${money(Math.abs(Math.min(0, e.pnl)))}. Sold for ${money(e.usd)}. To buy again, move left, then right.`, tx: e.tx, until: Date.now() + 4200 });
        } else if (e.reason === "loss-limit") {
          setMoment({ kind: "loss-limit", title: "Max loss reached", line: `Sold for ${money(e.usd)}. The ride ends here, as you set it.`, tx: e.tx, until: Date.now() + 4200 });
        }
      } else if (e.kind === "blocked") {
        setMsgs((cur) => cur.filter((x) => x.kind !== "pending"));
        const b = e.block;
        const retry =
          b.code === "budget" || b.code === "approval-ended" || b.code === "region" || b.code === "session"
            ? ""
            : b.side === "buy"
              ? " To try again, move left, then right."
              : " Still holding. Tap Sell now to try again; at the end you choose Keep holding or Sell.";
        push({ kind: "blocked", tone: "warn", title: b.side === "buy" ? `No buy: ${b.title}` : `No sell: ${b.title}`, line: `${b.line}${retry}`, raw: b.raw, tx: b.tx });
      }
    }
    // the pending message clears the moment nothing is in flight
    if (!s.pending && prev.current?.pending) setMsgs((cur) => cur.filter((x) => x.kind !== "pending"));
    prev.current = s;
  }, [o.state, push]);

  // the coach follows the ride
  const [coachTip, setCoachTip] = useState<{ text: string; dir: "left" | "right" } | null>(null);
  useEffect(() => {
    if (!coachOn) return setCoachTip(null);
    const out = coachNext(coachMem.current, o.state, now, o.ticker);
    coachMem.current = out.mem;
    setCoachTip(out.tip);
    if (out.mem.step >= 3) {
      try {
        localStorage.setItem(COACH_KEY, "1");
      } catch {}
      setCoachOn(false);
    }
  }, [coachOn, o.state, now, o.ticker]);
  const skipCoach = useCallback(() => {
    try {
      localStorage.setItem(COACH_KEY, "1");
    } catch {}
    setCoachOn(false);
    setCoachTip(null);
  }, []);

  const live = msgs.filter((m) => m.until > now);
  const msg = live.sort((a, b) => PRIORITY[b.kind] - PRIORITY[a.kind] || b.id - a.id)[0] ?? null;
  const view: PositionView = positionView(o.state, o.mid, { ticker: o.ticker, clipUsd: o.clipUsd, cashLeft: o.cashLeft, now });
  const mood: Mood = rideMood(o.state, o.mid, o.takePct, o.stopPct);

  return {
    view,
    msg,
    moment: moment && moment.until > now ? moment : null,
    coach: coachTip,
    coachStep: coachMem.current.step,
    skipCoach,
    mood,
    game,
    dismiss: (id: number) => setMsgs((cur) => cur.filter((x) => x.id !== id)),
  };
}

export type RideFeedbackView = ReturnType<typeof useRideFeedback>;
