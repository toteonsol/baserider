"use client";
/**
 * THE RESULT · what this ride did, in the order a rider cares:
 * Cup points earned, where that puts you this week (and your crew), your
 * trades (entry, exit, why each closed, P/L, BaseScan), the market car, the
 * dare. Then ride again.
 */
import type { RideRecord } from "@/lib/game/rideLog";
import type { RideState } from "@/lib/ride/engine";
import type { Challenge } from "@/lib/game/challenge";
import { compareChallenge } from "@/lib/game/challenge";
import { cupPointsFor, LIVE_MULTIPLIER, TRADE_BONUS, TRADE_BONUS_MAX, DARE_WIN_BONUS } from "@/lib/cup/points";
import { roundTrips, fmtPx, closeReason } from "@/lib/cup/rails";
import type { GhostVerdict } from "@/lib/cup/ghost";
import { useCup } from "@/lib/cup/useCup";
import { isStock } from "@/lib/base/config";
import { tickerOf } from "@/lib/usePools";
import { signedUsd, usd } from "@/lib/fmt";
import { shareCard } from "@/lib/share";
import { TxLink } from "../TxLink";
import { ChallengeCard } from "../ChallengeCard";
import { CupPostBlock, useCupPost } from "./CupPost";
import type { RideClose } from "@/lib/ride/rideAccount";
import { STOCK_DECIMALS } from "@/lib/base/config";

const END: Record<string, string> = {
  rider: "You ended the ride",
  end: "The ride timer ended it",
  "loss-limit": "Max loss ended it",
  left: "You left the screen",
};

export function RideResult({
  rec,
  stock,
  state,
  ghost,
  challenge,
  dareBonus,
  qa,
  close,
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
  onRideAgain: () => void;
  onDone: () => void;
}) {
  const cup = useCup();
  const t = tickerOf(stock);
  const pts = cupPointsFor({ live: rec.live, points: rec.points, fills: rec.real.fills });
  const trips = state ? roundTrips(state.fills, state.endReason) : [];
  const fills = state?.fills ?? [];
  const net = state ? state.realized - state.fees : rec.real.pnl - rec.real.fees;
  const holding = !!state && state.size !== 0;
  const rank = cup.rank("all");
  const earned = pts > 0 ? pts + (dareBonus ? DARE_WIN_BONUS : 0) : 0;
  const vs = challenge && isStock(stock) && challenge.stock === stock && pts > 0 ? compareChallenge(challenge, pts) : null;
  const endLine = state?.endReason ? END[state.endReason] ?? "Ride over" : "Ride over";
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
      <div className="my-auto w-full max-w-[520px] border-2 border-steel bg-ink-soft">
        <div className="h-[3px] w-full bg-[#0052FF]" aria-hidden />
        <div className="px-5 pt-4">
          <div className="flex items-center justify-between gap-2">
            <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-[#4d8bff]">{t} ride over</div>
            <div className="text-[11.5px] text-flat">{endLine}</div>
          </div>
          {qa && <div className="mt-1 text-[11px] font-bold uppercase text-flat-dim">QA ride on localhost: paper fills, no wallet</div>}

          {/* 1 · Cup points */}
          <div className="mt-3 flex items-end gap-3">
            <div className="display text-[44px] font-black leading-none tabular-nums text-bone" data-testid="result-points">
              {earned > 0 ? `+${earned.toLocaleString("en-US")}` : "0"}
            </div>
            <div className="pb-1 text-[12px] font-bold uppercase tracking-[0.12em] text-flat">Cup points</div>
          </div>
          {pts > 0 ? (
            <p className="mt-1 text-[12px] leading-snug text-flat">
              {rec.points.toLocaleString("en-US")} ride points x{LIVE_MULTIPLIER} live bonus + {Math.min(TRADE_BONUS_MAX, rec.real.fills)} trades x{TRADE_BONUS}
              {dareBonus ? ` + ${DARE_WIN_BONUS} dare win` : ""}.
            </p>
          ) : (
            <p className="mt-1 text-[12.5px] leading-snug text-bone">
              No swap confirmed this ride, so it scores 0. Move to the right lane to buy {t}; a ride counts once a swap lands on Base.
            </p>
          )}

          <CupPostBlock post={post} />

          {/* 2 · the week, the crew */}
          <div className="mt-3 grid grid-cols-2 border-2 border-steel" data-testid="result-week">
            <div className="border-r-2 border-steel px-3 py-2.5">
              <div className="display text-[10px] font-bold uppercase tracking-[0.14em] text-flat">This week</div>
              <div className="font-telemetry text-[18px] font-bold tabular-nums text-bone">{cup.week.total.toLocaleString("en-US")}</div>
              <div className="text-[11.5px] text-flat">{cup.week.total > 0 && rank ? `#${rank} ${cup.shared ? "this week" : "on your board"}` : "not on the board yet"}</div>
            </div>
            <div className="px-3 py-2.5">
              <div className="display text-[10px] font-bold uppercase tracking-[0.14em] text-flat">Crew</div>
              {cup.crew ? (
                <>
                  <div className="font-telemetry text-[18px] font-bold tabular-nums text-bone">{cup.crew.total.toLocaleString("en-US")}</div>
                  <div className="truncate text-[11.5px] text-flat">
                    {earned > 0 ? `+${earned.toLocaleString("en-US")} to ${cup.crew.crew.name}` : cup.crew.crew.name}
                  </div>
                </>
              ) : (
                <div className="mt-1 text-[11.5px] leading-snug text-flat">No crew yet. Start or join one on the home screen.</div>
              )}
            </div>
          </div>
          {cup.gap("all") && pts > 0 && (
            <p className="mt-1.5 text-[11.5px] text-flat">
              {cup.gap("all")!.pts.toLocaleString("en-US")} more Cup points passes {cup.gap("all")!.name}.
            </p>
          )}

          {/* 3 · the trades */}
          <div className="mt-4" data-testid="result-trades">
            <div className="display text-[10.5px] font-bold uppercase tracking-[0.14em] text-flat">Your trades</div>
            {trips.length === 0 ? (
              <p className="mt-1 text-[12px] text-flat">No buy this ride.</p>
            ) : (
              <ul className="mt-1 divide-y divide-hairline border-y border-hairline">
                {trips.map((x, i) => (
                  <li key={i} className="py-2 text-[12px]">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-telemetry text-bone">
                        {fmtPx(x.entry)} <span className="text-flat">to</span> {x.exit != null ? fmtPx(x.exit) : holding ? "still held" : "not sold"}
                      </span>
                      {x.pnl != null && (
                        <span className={`font-telemetry font-bold ${tone(x.pnl)}`}>
                          {signedUsd(x.pnl)}
                          {x.pct != null ? ` (${x.pct >= 0 ? "+" : ""}${x.pct.toFixed(2)}%)` : ""}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-flat">
                      <span>Closed by: <b className="text-bone">{x.exit != null ? x.reason : holding ? "Sell did not go through, sent home" : closeReason(undefined)}</b></span>
                      {x.buyTx && (
                        <span>
                          buy <TxLink hash={x.buyTx} label="BaseScan" />
                        </span>
                      )}
                      {x.sellTx && (
                        <span>
                          sell <TxLink hash={x.sellTx} label="BaseScan" />
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {fills.length > 0 && (
              <div className="font-telemetry mt-1.5 text-[11.5px] text-flat">
                Traded {usd(state?.volume ?? rec.real.volume, 0)} · gas about {usd(state?.fees ?? rec.real.fees)} · net{" "}
                <span className={tone(net)}>{signedUsd(net)}</span>
              </div>
            )}
          </div>

          {close && <RideAccountBlock c={close} />}

          {/* 4 · the market car */}
          {ghost && (
            <div className="mt-4 border-l-2 border-[#0052FF] pl-3" data-testid="result-ghost">
              <div className="display text-[10.5px] font-bold uppercase tracking-[0.14em] text-flat">Race the market</div>
              <p className="mt-0.5 text-[13px] font-bold text-bone">{ghost.line}.</p>
              <p className="text-[11.5px] text-flat">
                {ghost.movePct != null ? `${t} moved ${ghost.movePct >= 0 ? "+" : ""}${ghost.movePct.toFixed(2)}% during your ride. ` : ""}
                Best ride on {t}: {(cup.bests[stock as keyof typeof cup.bests] ?? 0).toLocaleString("en-US")} Cup points.
              </p>
            </div>
          )}

          {/* 5 · the dare */}
          {vs && dareBonus && (
            <p className="mt-4 text-[12.5px] font-bold text-bone" data-testid="result-dare">
              Dare won: +{DARE_WIN_BONUS} Cup points.
            </p>
          )}
          {pts > 0 && <ChallengeCard points={pts} stock={stock} challenge={challenge} />}
        </div>

        <div className="mt-4 flex gap-2 border-t-2 border-steel p-4">
          <button onClick={onRideAgain} className="gp-btn gp-btn-primary display flex-1 border-2 border-[#0052FF] bg-[#0052FF] py-3 text-[12.5px] font-black uppercase tracking-wide text-white" data-testid="result-again">
            Ride {t} again
          </button>
          <button
            onClick={() =>
              void shareCard({
                headline: `${pts.toLocaleString("en-US")}`,
                headlineLabel: "Cup points",
                lines: [
                  ["stock", t],
                  ["trades", String(rec.real.fills)],
                  ["traded", `$${Math.round(rec.real.volume).toLocaleString("en-US")}`],
                  ...(ghost ? ([["market car", ghost.won ? `ahead ${ghost.metres} m` : `behind ${-ghost.metres} m`]] as [string, string][]) : []),
                ],
                mode: `Weekly Stock Cup · ${t} on Base`,
                live: rec.live,
              })
            }
            className="gp-btn display border-2 border-steel px-4 text-[11.5px] font-bold uppercase text-flat hover:text-bone"
          >
            Share
          </button>
          <button onClick={onDone} className="gp-btn display border-2 border-steel px-4 text-[11.5px] font-bold uppercase text-flat hover:text-bone" data-testid="result-done">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

/** green up, red down, plain at zero (a cent either way rounds to zero) */
const tone = (v: number) => (v >= 0.005 ? "text-chart" : v <= -0.005 ? "text-blood" : "text-bone");

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Where the ride's money went after the ride, and what happened to the spend permission. */
function RideAccountBlock({ c }: { c: RideClose }) {
  return (
    <div className="mt-4 border-l-2 border-[#0052FF] pl-3" data-testid="result-account">
      <div className="display text-[10.5px] font-bold uppercase tracking-[0.14em] text-flat">Your ride account</div>
      {c.status === "closing" ? (
        <p className="mt-0.5 text-[12.5px] text-bone">Sending what is left home to your Base Account, no popup…</p>
      ) : c.status === "failed" ? (
        <p className="mt-0.5 text-[12.5px] leading-snug text-bone">
          What is left could not be sent home yet ({c.error}). It is still yours, in your ride account: move it home in Money. The ride&apos;s spend permission ends by itself at{" "}
          {hhmm(c.endsAt)}.
        </p>
      ) : (
        <>
          <p className="mt-0.5 text-[12.5px] leading-snug text-bone">
            {c.usdc > 0 ? `${usd(c.usdc)} USDC went home to your Base Account` : "Nothing was left in the ride account"}
            {c.stocks.length > 0 &&
              `, plus ${c.stocks.map((x) => `${(Number(x.units) / 10 ** STOCK_DECIMALS).toLocaleString("en-US", { maximumFractionDigits: 6 })} ${x.stock}`).join(", ")} (the last sell did not go through: sell it in Money)`}
            . {c.tx && <TxLink hash={c.tx} label="BaseScan" />}
          </p>
          <p className="mt-0.5 text-[11.5px] leading-snug text-flat">
            {c.revoked
              ? "The ride's spend permission is revoked: this ride cannot take anything more from your Base Account."
              : `The ride's spend permission ends by itself at ${hhmm(c.endsAt)}. After that this ride cannot take anything more from your Base Account.`}
          </p>
        </>
      )}
    </div>
  );
}
