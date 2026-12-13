"use client";
/**
 * BRING YOUR CREW: start or join a crew with a short code, share your crew
 * card, see the crew board. Beside it, dare a friend with your best ride of
 * the week, and the always-on rivals: the board and the market car.
 */
import { useState } from "react";
import { STOCK_NAMES, type Stock } from "@/lib/base/config";
import { tickerOf } from "@/lib/usePools";
import { useCup } from "@/lib/cup/useCup";
import { CUP_SHARED, dismissInvite, enterCrew, exitCrew, startCrew, type CrewResult } from "@/lib/cup/store";
import { SIGN_CREW_LINE } from "@/lib/cup/shared";
import { WalletLink } from "./CupPost";
import { CODE_LEN, normCode, validCrewCode, validCrewName } from "@/lib/cup/crew";
import { buildChallengeUrl, postText } from "@/lib/game/challenge";
import { myCode } from "@/lib/game/referral";
import { shareLink } from "@/lib/share";

const input =
  "w-full border-2 border-steel bg-ink px-3 py-2 text-[13px] text-bone placeholder:text-flat-dim focus:border-[#4d8bff] focus:outline-none";
const btnPrimary =
  "gp-btn display shrink-0 border-2 border-[#0052FF] bg-[#0052FF] px-3.5 py-2 text-[11.5px] font-black uppercase tracking-wide text-white hover:bg-[#0052FF]/85 disabled:opacity-40";
const btnGhost =
  "gp-btn display shrink-0 border-2 border-steel px-3.5 py-2 text-[11.5px] font-bold uppercase tracking-wide text-flat hover:border-[#4d8bff] hover:text-bone disabled:opacity-40";

export function CrewPanel({ onRide }: { onRide: () => void }) {
  return (
    <section className="mt-6 grid w-full grid-cols-1 border-2 border-steel bg-ink-soft min-[900px]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" aria-label="Crews and dares" data-testid="crew-panel">
      <Crew />
      <Dare onRide={onRide} />
    </section>
  );
}

function Crew() {
  const cup = useCup();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const flash = (m: string, ms = 2400) => {
    setNote(m);
    setTimeout(() => setNote(null), ms);
  };
  /** one crew change; on the shared board it asks the wallet for one signature */
  const act = async (fn: () => Promise<CrewResult>, ok?: () => void) => {
    setBusy(true);
    if (CUP_SHARED) setNote("Check your wallet: " + SIGN_CREW_LINE);
    const r = await fn();
    setBusy(false);
    if (r.ok) {
      setNote(null);
      ok?.();
    } else flash(r.error, 5000);
  };
  const needWallet = CUP_SHARED && !cup.me.wallet;
  const c = cup.crew;
  const inv = cup.invite;
  const cleanName = name.trim().replace(/\s+/g, " ");
  const cleanCode = normCode(code);

  return (
    <div className="border-b-2 border-steel p-4 min-[900px]:border-b-0 min-[900px]:border-r-2" data-testid="crew">
      <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-[#4d8bff]">Bring your crew</div>
      {!c ? (
        <>
          <h3 className="display mt-1 text-[19px] font-black uppercase leading-tight text-bone">Ride as a crew</h3>
          <p className="mt-1 text-[12.5px] leading-snug text-flat">Crew points are the sum of every member&apos;s Cup points this week. Start one and share the code, or join with a friend&apos;s.</p>
          {CUP_SHARED && (
            <p className="mt-1 text-[11.5px] leading-snug text-flat-dim" data-testid="crew-sign-note">
              {needWallet ? "Connect your wallet first: your crew follows your wallet. " : ""}
              Starting, joining or leaving asks your wallet for one signature. No gas, no money moves. Once you score with a crew, you ride with it until Monday.
            </p>
          )}
          {inv && (
            <div className="mt-3 border-2 border-[#0052FF] bg-[#0052FF]/10 p-3" data-testid="crew-invite">
              <p className="text-[13px] font-bold leading-snug text-bone">
                {inv.member.name} shared {inv.name}: {inv.total.toLocaleString("en-US")} Cup points this week, as of their card.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button className={btnPrimary} disabled={busy || needWallet} onClick={() => void act(() => enterCrew(inv.code))}>
                  Join {inv.name}
                </button>
                <button className={btnGhost} onClick={dismissInvite}>
                  Not now
                </button>
              </div>
            </div>
          )}
          <form
            className="mt-3"
            onSubmit={(e) => {
              e.preventDefault();
              void act(() => startCrew(cleanName), () => setName(""));
            }}
          >
            <label className="display text-[10.5px] font-bold uppercase tracking-[0.12em] text-flat" htmlFor="crew-name">
              Start a crew
            </label>
            <div className="mt-1 flex gap-2">
              <input id="crew-name" className={input} placeholder="Crew name" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} />
              <button className={btnPrimary} disabled={busy || needWallet || !validCrewName(cleanName)}>
                Start
              </button>
            </div>
          </form>
          <form
            className="mt-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!validCrewCode(cleanCode)) return flash(`A crew code is ${CODE_LEN} letters and numbers.`);
              void act(() => enterCrew(cleanCode), () => setCode(""));
            }}
          >
            <label className="display text-[10.5px] font-bold uppercase tracking-[0.12em] text-flat" htmlFor="crew-code">
              Join with a code
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="crew-code"
                className={`${input} font-telemetry uppercase tracking-[0.2em]`}
                placeholder="K7M2QX"
                maxLength={CODE_LEN + 2}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoCapitalize="characters"
              />
              <button className={btnGhost} disabled={busy || needWallet || !validCrewCode(cleanCode)}>
                Join
              </button>
            </div>
          </form>
        </>
      ) : (
        <>
          <div className="mt-2 border-2 border-[#0052FF] bg-ink p-3.5" data-testid="crew-card">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="display break-words text-[19px] font-black uppercase leading-tight text-bone">{c.crew.name}</div>
                <div className="mt-0.5 text-[11.5px] text-flat">
                  Code <span className="font-telemetry font-bold tracking-[0.18em] text-bone">{c.crew.code}</span>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-telemetry text-[22px] font-bold leading-none tabular-nums text-bone">{c.total.toLocaleString("en-US")}</div>
                <div className="display mt-1 text-[9.5px] font-bold uppercase tracking-[0.14em] text-flat">crew points</div>
              </div>
            </div>
            <ul className="mt-3 divide-y divide-hairline border-t border-hairline">
              {c.members.map((m) => (
                <li key={m.id} className="flex items-center justify-between py-1.5 text-[12.5px]">
                  <span className={m.you ? "font-bold text-bone" : "text-flat"}>
                    {m.name}
                    {m.you && <span className="ml-1.5 text-[11px] uppercase text-[#4d8bff]">you</span>}
                    {m.wallet && <WalletLink wallet={m.wallet} className="ml-1.5" />}
                  </span>
                  <span className="font-telemetry tabular-nums text-bone">{m.pts.toLocaleString("en-US")}</span>
                </li>
              ))}
            </ul>
            {c.members.length === 1 && (
              <p className="mt-2 text-[11.5px] leading-snug text-flat">
                {cup.shared ? "Share the code. Crewmates show up here as soon as they join." : "Share your crew card. Crewmates show up here when they share theirs back."}
              </p>
            )}
            {cup.shared && cup.crewLock === c.crew.code && (
              <p className="mt-2 text-[11.5px] leading-snug text-flat-dim">You have Cup points with this crew this week, so you ride with it until Monday 00:00 UTC.</p>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className={btnPrimary}
              onClick={async () => {
                const url = cup.crewCardUrl();
                if (!url) return;
                const r = await shareLink(url, `Ride with ${c.crew.name} on Base Rider. Crew code ${c.crew.code}.`);
                flash(r === "copied" ? "Crew card link copied" : r === "shared" ? "Shared" : "Could not share. Copy the code instead.");
              }}
            >
              Share crew card
            </button>
            <button
              className={btnGhost}
              onClick={() => {
                void navigator.clipboard?.writeText(c.crew.code).then(() => flash("Code copied"), () => flash("Could not copy"));
              }}
            >
              Copy code
            </button>
            <button
              className={`${btnGhost} ${leaving ? "!border-blood !text-blood" : ""}`}
              disabled={busy}
              onClick={() => {
                if (leaving) {
                  setLeaving(false);
                  void act(exitCrew);
                } else {
                  setLeaving(true);
                  setTimeout(() => setLeaving(false), 3500);
                }
              }}
            >
              {leaving ? "Tap again to leave" : "Leave crew"}
            </button>
          </div>
        </>
      )}
      {note && (
        <p className="mt-2 text-[12px] text-bone" role="status">
          {note}
        </p>
      )}
      {cup.crewBoard.length > 0 && (
        <div className="mt-4" data-testid="crew-board">
          <div className="display text-[10.5px] font-bold uppercase tracking-[0.14em] text-flat">Crew board this week</div>
          <ol className="mt-1 divide-y divide-hairline border-y border-hairline">
            {cup.crewBoard.map((x, i) => (
              <li key={x.code} className="flex items-center gap-3 py-1.5 text-[12.5px]">
                <span className="display w-7 text-[12px] font-black text-[#4d8bff]">{x.total > 0 ? `#${i + 1}` : ""}</span>
                <span className={`min-w-0 flex-1 truncate ${x.mine ? "font-bold text-bone" : "text-flat"}`}>
                  {x.name}
                  {x.mine && <span className="ml-1.5 text-[11px] uppercase text-[#4d8bff]">your crew</span>}
                  {x.asOfCard && <span className="ml-1.5 text-[11px] text-flat-dim">as of their card</span>}
                  {x.members != null && <span className="ml-1.5 text-[11px] text-flat-dim">{x.members} {x.members === 1 ? "rider" : "riders"}</span>}
                </span>
                <span className="font-telemetry tabular-nums text-bone">{x.total.toLocaleString("en-US")}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

function Dare({ onRide }: { onRide: () => void }) {
  const cup = useCup();
  const [note, setNote] = useState<string | null>(null);
  const best = (Object.entries(cup.week.best) as [Stock, number][]).sort((a, b) => b[1] - a[1])[0] ?? null;
  const send = async () => {
    if (!best) return;
    const code = myCode();
    const url = buildChallengeUrl(location.origin, { name: cup.me.name, pts: best[1], stock: best[0] }, code);
    if (!url) return;
    const r = await shareLink(url, postText(best[1], best[0]));
    setNote(r === "copied" ? "Dare link copied" : r === "shared" ? "Sent" : "Could not share");
    setTimeout(() => setNote(null), 2400);
  };
  const bests = STOCK_NAMES.filter((s) => (cup.bests[s] ?? 0) > 0);
  return (
    <div className="p-4" data-testid="dare">
      <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-[#4d8bff]">Dare a friend</div>
      <h3 className="display mt-1 text-[19px] font-black uppercase leading-tight text-bone">Same stock. Right now.</h3>
      {best ? (
        <>
          <p className="mt-1 text-[12.5px] leading-snug text-flat">
            Your best ride this week: <b className="text-bone">{best[1].toLocaleString("en-US")}</b> Cup points on {tickerOf(best[0])}. Send it. Your friend
            rides {tickerOf(best[0])} live and tries to beat it.
          </p>
          <button className={`${btnPrimary} mt-3`} onClick={() => void send()}>
            {note ?? `Dare a friend on ${tickerOf(best[0])}`}
          </button>
        </>
      ) : (
        <>
          <p className="mt-1 text-[12.5px] leading-snug text-flat">Ride once, then send your Cup points as a dare. Your friend rides the same stock live and tries to beat it.</p>
          <button className={`${btnGhost} mt-3`} onClick={onRide}>
            Ride a stock first
          </button>
        </>
      )}
      <div className="mt-4 border-t border-hairline pt-3">
        <div className="display text-[10.5px] font-bold uppercase tracking-[0.14em] text-flat">Nobody to dare?</div>
        <p className="mt-1 text-[12.5px] leading-snug text-flat">
          You always race the board. And every ride has a market car: a ghost that follows the stock&apos;s real price during your ride. Stay ahead of it.
        </p>
        {bests.length > 0 && (
          <div className="mt-2 grid grid-cols-2 gap-1.5 min-[480px]:grid-cols-4" data-testid="personal-bests">
            {bests.map((s) => (
              <div key={s} className="border border-steel bg-ink px-2.5 py-1.5">
                <div className="display text-[10px] font-bold uppercase text-flat">Best {tickerOf(s)}</div>
                <div className="font-telemetry text-[14px] font-bold tabular-nums text-bone">{(cup.bests[s] ?? 0).toLocaleString("en-US")}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
