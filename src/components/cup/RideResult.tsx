"use client";
/**
 * THE RESULT · what this ride did, in plain order:
 *
 *   1  every buy and sell: when, at what price, why, its BaseScan link
 *   2  total P/L, and why the ride ended
 *   3  the budget left, and where the money went (home to the Base Account)
 *   4  Cup points, and where they put you this week
 *   5  Post to Cup, Dare a friend, Ride again
 */
import type { RideRecord } from "@/lib/game/rideLog";
import type { RideState } from "@/lib/ride/engine";
import type { Challenge } from "@/lib/game/challenge";
import { compareChallenge } from "@/lib/game/challenge";
import { cupPointsFor, LIVE_MULTIPLIER, TRADE_BONUS, TRADE_BONUS_MAX, DARE_WIN_BONUS } from "@/lib/cup/points";
import type { GhostVerdict } from "@/lib/cup/ghost";
import { useCup } from "@/lib/cup/useCup";
import { isStock } from "@/lib/base/config";
import { tickerOf } from "@/lib/usePools";
import { endLine, money, timeline } from "@/lib/ride/feedback";
import { TxLink } from "../TxLink";
import { ChallengeCard } from "../ChallengeCard";
import { CupPostBlock, useCupPost } from "./CupPost";
import type { RideClose } from "@/lib/ride/rideAccount";
import { STOCK_DECIMALS } from "@/lib/base/config";

export function RideResult({
  rec,
  stock,
  state,
  ghost,
  challenge,
  dareBonus,
  qa,
  close,
  budget,
  hold,
  onRideAgain,
  onDone,
}: {
  rec: RideRecord;
  stock: string;
  state: RideState | null;
  ghost: GhostVerdict | null;
  challenge: Challenge | null;
  dareBonus: boolean;
  qa: boolean;
  /** the ride account sending everything home and revoking the permission */
  close?: RideClose | null;
  /** the ride's budget and what it had left at the end */
  budget?: { budget: number; left: number } | null;
  /** the ride ended holding stock: Keep holding or Sell */
  hold?: { busy: boolean; error: string | null; keep: () => void; sell: () => void } | null;
  onRideAgain: () => void;
  onDone: () => void;
}) {
  const cup = useCup();
  const t = tickerOf(stock);
  const pts = cupPointsFor({ live: rec.live, points: rec.points, fills: rec.real.fills });
  const fills = state?.fills ?? [];
  const rows = timeline(fills, state?.startedAt || fills[0]?.at || 0, t);
  // realised P/L of every sell, after the network and pool costs the ride recorded
  const net = state ? state.realized - state.fees : rec.real.pnl - rec.real.fees;
  const holding = !!state && state.size !== 0;
  const rank = cup.rank("all");
  const earned = pts > 0 ? pts + (dareBonus ? DARE_WIN_BONUS : 0) : 0;
  const vs = challenge && isStock(stock) && challenge.stock === stock && pts > 0 ? compareChallenge(challenge, pts) : null;
  const why = state?.endReason ? endLine(state.endReason, fills.at(-1)) : "The ride ended";
  const buys = fills.filter((f) => f.action !== "close").length;
  const sells = fills.length - buys;
  // the shared board: this ride's Base tx hashes and one signature
  const post = useCupPost({
    live: rec.live,
    qa,
    stock,
    txHashes: [...new Set(fills.map((f) => f.txid).filter((h): h is string => !!h && /^0x[0-9a-fA-F]{64}$/.test(h)))],
    clientPoints: rec.points,
    dare: vs?.won && challenge ? { key: `${challenge.name}|${challenge.pts}`, pts: challenge.pts } : undefined,
  });

  return (
    <div className="absolute inset-0 z-30 flex items-start justify-center overflow-y-auto bg-ink/90 p-4 py-[max(20px,env(safe-area-inset-top))] backdrop-blur-sm sm:items-center" data-testid="ride-result">
      <div className="my-auto w-full max-w-[560px] border-2 border-steel bg-ink-soft">
        <div className="h-[3px] w-full bg-[#0052FF]" aria-hidden />
        <div className="px-5 pt-4">
          <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-[#4d8bff]">{t} ride over</div>
          {qa && <div className="mt-0.5 text-[11px] font-bold uppercase text-flat-dim">QA ride on localhost: paper fills, no wallet</div>}

          {/* 1 · every trade, in order */}
          <div className="mt-3" data-testid="result-trades">
            <div className="display text-[11px] font-bold uppercase tracking-[0.14em] text-flat">Your trades, in order</div>
            {rows.length === 0 ? (
              <p className="mt-1 text-[13px] leading-snug text-bone">No trade this ride. Moving into the right lane (HOLD {t}) buys; moving left sells.</p>
            ) : (
              <ol className="mt-1 divide-y divide-hairline border-y border-hairline">
                {rows.map((r, i) => (
                  <li key={i} className="grid grid-cols-[42px_1fr_auto] items-baseline gap-x-2 py-2" data-testid="result-row">
                    <span className="font-telemetry text-[12px] text-flat">{r.at}</span>
                    <span className="min-w-0">
                      <span className={`text-[13.5px] font-bold ${r.side === "buy" ? "text-bone" : "text-bone"}`}>{r.text}</span>
                      <span className="block text-[11.5px] text-flat">
                        {r.why}
                        {r.tx && (
                          <>
                            {" · "}
                            <TxLink hash={r.tx} label="BaseScan" />
                          </>
                        )}
                      </span>
                    </span>
                    <span className={`font-telemetry text-right text-[13px] font-bold ${r.pnl == null ? "text-flat" : tone(r.pnl)}`}>{r.pnl == null ? "" : money(r.pnl, true)}</span>
                  </li>
                ))}
                {holding && !hold && (
                  <li className="py-2 text-[12.5px] leading-snug text-bone">You kept holding. The stock goes home to your Base Account as it is; sell it any time in Money.</li>
                )}
              </ol>
            )}
          </div>

          {hold && state && state.size !== 0 && (
            <div className="mt-3 border-2 border-[#4d8bff] bg-[#0052FF]/10 px-3 py-2.5" data-testid="result-hold">
              <div className="display text-[12px] font-black uppercase text-bone">You still hold {t}</div>
              <p className="mt-0.5 text-[12.5px] leading-snug text-bone">
                {Math.abs(state.size).toLocaleString("en-US", { maximumFractionDigits: 6 })} {t}, bought at ${state.entryPx.toFixed(2)}. Nothing was sold by itself. Keep holding sends it home to your Base Account; Sell sells it now, with no popup.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button disabled={hold.busy} onClick={hold.keep} className="display border-2 border-[#0052FF] bg-[#0052FF] px-4 py-2 text-[12px] font-black uppercase text-white disabled:opacity-50" data-testid="result-keep">
                  Keep holding
                </button>
                <button disabled={hold.busy} onClick={hold.sell} className="display border-2 border-blood px-4 py-2 text-[12px] font-black uppercase text-bone hover:bg-blood/15 disabled:opacity-50" data-testid="result-sell">
                  {hold.busy ? "Selling on Base" : "Sell"}
                </button>
              </div>
              {hold.error && <p className="mt-1.5 text-[12px] text-blood">{hold.error}</p>}
            </div>
          )}

          {/* 2 · total P/L and why it ended */}
          <div className="mt-3 grid grid-cols-2 border-2 border-steel">
            <div className="border-r-2 border-steel px-3 py-2.5" data-testid="result-pnl">
              <div className="display text-[10.5px] font-bold uppercase tracking-[0.14em] text-flat">Total P/L</div>
              <div className={`font-telemetry text-[24px] font-bold tabular-nums leading-tight ${tone(net)}`}>{fills.length ? money(net, true) : "$0.00"}</div>
              <div className="text-[11.5px] text-flat">
                {buys} {buys === 1 ? "buy" : "buys"}, {sells} {sells === 1 ? "sell" : "sells"}
                {state && state.fees > 0 ? `, costs ${money(state.fees)}` : ""}
              </div>
            </div>
            <div className="px-3 py-2.5" data-testid="result-why">
              <div className="display text-[10.5px] font-bold uppercase tracking-[0.14em] text-flat">Why it ended</div>
              <div className="mt-0.5 text-[14px] font-bold leading-snug text-bone">{why}</div>
            </div>
          </div>

          {/* 3 · the budget and where the money went */}
          {budget && (
            <p className="mt-2 text-[12.5px] leading-snug text-bone" data-testid="result-budget">
              Budget left: <b>{money(Math.max(0, budget.left))}</b> of {money(budget.budget)}.
            </p>
          )}
          {close && <RideAccountBlock c={close} />}

          {/* 4 · Cup points */}
          <div className="mt-4 flex items-end justify-between gap-3 border-t-2 border-steel pt-3">
            <div>
              <div className="flex items-end gap-2">
                <div className="display text-[36px] font-black leading-none tabular-nums text-bone" data-testid="result-points">
                  {earned > 0 ? `+${earned.toLocaleString("en-US")}` : "0"}
                </div>
                <div className="pb-1 text-[11.5px] font-bold uppercase tracking-[0.12em] text-flat">Cup points</div>
              </div>
              {pts > 0 ? (
                <p className="mt-1 text-[11.5px] leading-snug text-flat">
                  {rec.points.toLocaleString("en-US")} ride points x{LIVE_MULTIPLIER} live + {Math.min(TRADE_BONUS_MAX, rec.real.fills)} trades x{TRADE_BONUS}
                  {dareBonus ? ` + ${DARE_WIN_BONUS} dare win` : ""}. Dodges add to ride points; red car hits take some away.
                </p>
              ) : (
                <p className="mt-1 text-[12px] leading-snug text-flat">A ride scores once a trade lands on Base.</p>
              )}
            </div>
            <div className="shrink-0 text-right" data-testid="result-week">
              <div className="display text-[10px] font-bold uppercase tracking-[0.14em] text-flat">This week</div>
              <div className="font-telemetry text-[16px] font-bold tabular-nums text-bone">{cup.week.total.toLocaleString("en-US")}</div>
              <div className="text-[11px] text-flat">{cup.week.total > 0 && rank ? `#${rank}` : "not ranked yet"}</div>
            </div>
          </div>
          {ghost && (
            <p className="mt-2 text-[12px] leading-snug text-flat" data-testid="result-ghost">
              <span className="font-bold text-bone">{ghost.line}.</span>
              {ghost.movePct != null ? ` ${t} moved ${ghost.movePct >= 0 ? "+" : ""}${ghost.movePct.toFixed(2)}% during your ride.` : ""}
            </p>
          )}
          {vs && dareBonus && (
            <p className="mt-2 text-[12.5px] font-bold text-bone" data-testid="result-dare">
              Dare won: +{DARE_WIN_BONUS} Cup points.
            </p>
          )}

          {/* 5 · Post to Cup, Dare a friend */}
          <CupPostBlock post={post} />
          {pts > 0 && <ChallengeCard points={pts} stock={stock} challenge={challenge} />}
        </div>

        <div className="mt-4 flex gap-2 border-t-2 border-steel p-4">
          <button onClick={onRideAgain} className="gp-btn gp-btn-primary display flex-1 border-2 border-[#0052FF] bg-[#0052FF] py-3 text-[12.5px] font-black uppercase tracking-wide text-white" data-testid="result-again">
            Ride {t} again
          </button>
          <button onClick={onDone} className="gp-btn display border-2 border-steel px-5 text-[11.5px] font-bold uppercase text-flat hover:text-bone" data-testid="result-done">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

/** green up, red down, plain at zero */
const tone = (v: number) => (v >= 0.0005 ? "text-chart" : v <= -0.0005 ? "text-blood" : "text-bone");

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Where the ride's money went after the ride, and what happened to the spend permission. */
function RideAccountBlock({ c }: { c: RideClose }) {
  return (
    <div className="mt-2 border-l-2 border-[#0052FF] pl-3" data-testid="result-account">
      {c.status === "closing" ? (
        <p className="text-[12.5px] text-bone">Sending what is left home to your Base Account, no popup...</p>
      ) : c.status === "failed" ? (
        <p className="text-[12.5px] leading-snug text-bone">
          What is left could not be sent home yet ({c.error}). It is still yours, in your ride account: move it home in Money. The ride&apos;s approval ends by itself at {hhmm(c.endsAt)}.
        </p>
      ) : (
        <>
          <p className="text-[12.5px] leading-snug text-bone">
            {c.usdc > 0 ? `${money(c.usdc)} USDC went home to your Base Account` : "Nothing was left in the ride account"}
            {c.stocks.length > 0 &&
              `, plus ${c.stocks.map((x) => `${(Number(x.units) / 10 ** STOCK_DECIMALS).toLocaleString("en-US", { maximumFractionDigits: 6 })} ${x.stock}`).join(", ")} (sell it in Money)`}
            . {c.tx && <TxLink hash={c.tx} label="BaseScan" />}
          </p>
          <p className="mt-0.5 text-[11.5px] leading-snug text-flat">
            {c.revoked
              ? "The ride's approval is revoked: it cannot take anything more from your Base Account."
              : `The ride's approval ends by itself at ${hhmm(c.endsAt)}. After that it cannot take anything more from your Base Account.`}
          </p>
        </>
      )}
    </div>
  );
}
